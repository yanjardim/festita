import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureGeocoding,
  createMinIntervalGate,
  resetGeocoding,
  reverseGeocodePoint,
  searchAddresses,
} from "../src/lib/geocoding.js";

interface Call {
  url: URL;
  at: number;
  userAgent: string | null;
}

const PHOTON_LISBOA = {
  features: [
    {
      geometry: { coordinates: [-9.1365, 38.7077] },
      properties: {
        osm_id: 1,
        osm_type: "R",
        osm_key: "place",
        osm_value: "city",
        type: "city",
        name: "Lisboa",
        country: "Portugal",
      },
    },
  ],
};

const NOMINATIM_REVERSE = {
  place_id: 9,
  name: "Rua Augusta",
  class: "highway",
  type: "residential",
  addresstype: "road",
  lat: "38.7100",
  lon: "-9.1370",
  address: { road: "Rua Augusta", city: "Lisboa", country: "Portugal" },
};

let calls: Call[] = [];

function stubNetwork(options: { photon: "ok" | "down" | "empty" }) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      calls.push({ url, at: Date.now(), userAgent: headers.get("user-agent") });
      if (url.hostname.includes("photon")) {
        if (options.photon === "down") throw new TypeError("fetch failed");
        const body = options.photon === "ok" ? PHOTON_LISBOA : { features: [] };
        return Response.json(body);
      }
      if (url.pathname.endsWith("/reverse")) return Response.json(NOMINATIM_REVERSE);
      return Response.json([]);
    }),
  );
}

const nominatimCalls = () => calls.filter((c) => c.url.hostname.includes("nominatim"));

describe("geocoding operations", () => {
  beforeEach(() => resetGeocoding());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    resetGeocoding();
  });

  describe("public Nominatim usage policy", () => {
    it("never sends as-you-type discovery searches to public Nominatim", async () => {
      stubNetwork({ photon: "ok" });
      const res = await searchAddresses({ q: "Lisb", mode: "discovery", lang: "pt-BR" });
      expect(res[0]?.title).toBe("Lisboa");
      expect(nominatimCalls()).toEqual([]);
    });

    it("does not fall back to public Nominatim for address autocomplete", async () => {
      stubNetwork({ photon: "empty" });
      await searchAddresses({ q: "Rua Augusta 12", mode: "address" });
      expect(nominatimCalls()).toEqual([]);
      expect(calls.length).toBeGreaterThan(0);
    });

    it("uses a self-hosted Nominatim for search when one is configured", async () => {
      configureGeocoding({ nominatimUrl: "https://nominatim.geo.internal" });
      stubNetwork({ photon: "empty" });
      await searchAddresses({ q: "Rua Augusta 12", mode: "address" });
      expect(nominatimCalls().map((c) => c.url.origin)).toEqual(["https://nominatim.geo.internal"]);
    });

    it("still falls back to public Nominatim for a one-off reverse lookup", async () => {
      stubNetwork({ photon: "down" });
      const place = await reverseGeocodePoint(38.71, -9.137);
      expect(place?.title).toBe("Rua Augusta");
      expect(nominatimCalls()).toHaveLength(1);
      expect(nominatimCalls()[0]!.url.origin).toBe("https://nominatim.openstreetmap.org");
    });

    it("spaces public Nominatim calls by the minimum interval", async () => {
      configureGeocoding({ nominatimMinIntervalMs: 80, nominatimMaxWaitMs: 1000 });
      stubNetwork({ photon: "down" });
      await Promise.all([
        reverseGeocodePoint(38.71, -9.1),
        reverseGeocodePoint(38.72, -9.2),
        reverseGeocodePoint(38.73, -9.3),
      ]);
      const times = nominatimCalls().map((c) => c.at);
      expect(times).toHaveLength(3);
      for (let i = 1; i < times.length; i++) {
        expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(75);
      }
    });

    it("skips public Nominatim instead of queueing past the max wait", async () => {
      configureGeocoding({ nominatimMinIntervalMs: 10_000, nominatimMaxWaitMs: 50 });
      stubNetwork({ photon: "down" });
      const [first, second] = await Promise.all([
        reverseGeocodePoint(38.71, -9.1),
        reverseGeocodePoint(38.72, -9.2),
      ]);
      expect(first?.title).toBe("Rua Augusta");
      expect(second).toBeNull();
      expect(nominatimCalls()).toHaveLength(1);
    });
  });

  describe("configuration", () => {
    it("sends requests to the configured Photon base URL", async () => {
      configureGeocoding({ photonUrl: "https://geo.example.com/photon/" });
      stubNetwork({ photon: "ok" });
      await searchAddresses({ q: "Lisboa", mode: "address" });
      expect(calls[0]!.url.toString()).toMatch(/^https:\/\/geo\.example\.com\/photon\/api\/\?/);
    });

    it("reads base URLs and the contact from the environment", async () => {
      vi.stubEnv("PHOTON_URL", "https://photon.self.example");
      vi.stubEnv("NOMINATIM_URL", "https://nominatim.self.example");
      vi.stubEnv("GEOCODING_CONTACT", "ops@example.com");
      resetGeocoding();
      vi.unstubAllEnvs();
      stubNetwork({ photon: "down" });
      await reverseGeocodePoint(38.71, -9.137);
      expect(calls.map((c) => c.url.origin)).toEqual([
        "https://photon.self.example",
        "https://nominatim.self.example",
      ]);
      expect(calls[0]!.userAgent).toBe("Festita/1.0 (ops@example.com)");
    });

    it("identifies itself with the default contact", async () => {
      stubNetwork({ photon: "ok" });
      await searchAddresses({ q: "Lisboa", mode: "address" });
      expect(calls[0]!.userAgent).toBe("Festita/1.0 (https://festita.com)");
    });
  });

  describe("response cache", () => {
    it("serves repeated searches from memory", async () => {
      stubNetwork({ photon: "ok" });
      await searchAddresses({ q: "Lisboa", mode: "address" });
      const upstream = calls.length;
      await searchAddresses({ q: "lisboa ", mode: "address" });
      expect(calls.length).toBe(upstream);
    });

    it("keeps empty results only briefly so an outage does not stick", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      stubNetwork({ photon: "down" });
      expect(await searchAddresses({ q: "Lisboa", mode: "address" })).toEqual([]);

      stubNetwork({ photon: "ok" });
      expect(await searchAddresses({ q: "Lisboa", mode: "address" })).toEqual([]);
      expect(calls).toHaveLength(0);

      vi.setSystemTime(Date.now() + 61_000);
      expect((await searchAddresses({ q: "Lisboa", mode: "address" }))[0]?.title).toBe("Lisboa");
    });

    it("evicts the least recently used entry when full", async () => {
      configureGeocoding({ cacheMaxEntries: 2 });
      stubNetwork({ photon: "ok" });
      await searchAddresses({ q: "aa", mode: "address" });
      await searchAddresses({ q: "bb", mode: "address" });
      await searchAddresses({ q: "aa", mode: "address" }); // refresh "aa"
      await searchAddresses({ q: "cc", mode: "address" }); // evicts "bb"
      calls = [];
      await searchAddresses({ q: "aa", mode: "address" });
      expect(calls).toHaveLength(0);
      await searchAddresses({ q: "bb", mode: "address" });
      expect(calls.length).toBeGreaterThan(0);
    });
  });
});

describe("createMinIntervalGate", () => {
  it("lets the first call through immediately and reserves later slots", () => {
    let now = 0;
    const gate = createMinIntervalGate({ intervalMs: 1000, maxWaitMs: 1500, now: () => now });
    expect(gate.reserve()).toBe(0);
    expect(gate.reserve()).toBe(1000);
    expect(gate.reserve()).toBeNull(); // would wait 2000ms
    now = 1500;
    expect(gate.reserve()).toBe(500);
  });
});
