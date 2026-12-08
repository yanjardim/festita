import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureGeocoding, resetGeocoding, searchAddresses } from "../src/lib/geocoding.js";

// Fixtures trimmed from real Nominatim responses. Photon is simulated as unreachable,
// so ranking must hold up on Nominatim data alone. Search only uses Nominatim when it is
// self-hosted (the public instance forbids autocomplete), so these tests configure one.
const NOMINATIM_FIXTURES: Record<string, unknown[]> = {
  pinheiros: [
    {
      place_id: 1,
      name: "Pinheiros",
      class: "boundary",
      type: "administrative",
      addresstype: "municipality",
      lat: "-18.3720",
      lon: "-40.1836",
      importance: 0.41,
      address: { municipality: "Pinheiros", state: "Espírito Santo", country: "Brasil" },
    },
    {
      place_id: 2,
      name: "Pinheiros",
      class: "boundary",
      type: "administrative",
      addresstype: "suburb",
      lat: "-23.5663",
      lon: "-46.6905",
      importance: 0.3,
      address: { suburb: "Pinheiros", city: "São Paulo", state: "São Paulo", country: "Brasil" },
    },
  ],
  lisbon: [
    {
      place_id: 3,
      name: "Lisboa",
      class: "boundary",
      type: "administrative",
      addresstype: "city",
      lat: "38.7077",
      lon: "-9.1365",
      importance: 0.76,
      address: { city: "Lisboa", county: "Lisboa", country: "Portugal" },
    },
    {
      place_id: 4,
      name: "Lisboa",
      class: "boundary",
      type: "administrative",
      addresstype: "county",
      lat: "38.9952",
      lon: "-9.1435",
      importance: 0.56,
      address: { county: "Lisboa", country: "Portugal" },
    },
  ],
  rio: [
    {
      place_id: 5,
      name: "Rio de Janeiro",
      class: "boundary",
      type: "administrative",
      addresstype: "district",
      lat: "-22.9110",
      lon: "-43.2093",
      importance: 0.78,
      address: { district: "Rio de Janeiro", municipality: "Rio de Janeiro", state: "Rio de Janeiro", country: "Brasil" },
    },
    {
      place_id: 6,
      name: "Rio de Janeiro",
      class: "boundary",
      type: "administrative",
      addresstype: "municipality",
      lat: "-22.9381",
      lon: "-43.4638",
      importance: 0.78,
      address: { municipality: "Rio de Janeiro", state: "Rio de Janeiro", country: "Brasil" },
    },
  ],
};

const requestedUrls: string[] = [];

function stubNetwork() {
  requestedUrls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input));
      requestedUrls.push(url.toString());
      if (url.hostname === "photon.komoot.io") throw new TypeError("fetch failed");
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      return new Response(JSON.stringify(NOMINATIM_FIXTURES[q] ?? []), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

const SAO_PAULO = { lat: -23.562, lng: -46.671 };

describe("discovery geocoding ranking (Photon down, self-hosted Nominatim only)", () => {
  beforeEach(() => {
    resetGeocoding();
    configureGeocoding({ nominatimUrl: "https://nominatim.festita.test" });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetGeocoding();
  });

  it("ranks the nearby neighborhood above a far-away town with the same name", async () => {
    stubNetwork();
    const res = await searchAddresses({ q: "Pinheiros", ...SAO_PAULO, mode: "discovery", lang: "pt-BR" });
    expect(res[0]).toMatchObject({ title: "Pinheiros", placeType: "neighborhood", city: "São Paulo" });
    expect(res).toHaveLength(2);
  });

  it("never classifies a county as a country", async () => {
    stubNetwork();
    const res = await searchAddresses({ q: "Lisbon", ...SAO_PAULO, mode: "discovery", lang: "en" });
    expect(res[0]).toMatchObject({ title: "Lisboa", placeType: "city" });
    expect(res.some((p) => p.placeType === "country")).toBe(false);
  });

  it("treats Nominatim districts as places and merges same-name twins", async () => {
    stubNetwork();
    const res = await searchAddresses({ q: "Rio", ...SAO_PAULO, mode: "discovery", lang: "en-US" });
    expect(res).toHaveLength(1);
    expect(res[0]!.title).toBe("Rio de Janeiro");
    expect(res[0]!.placeType).not.toBe("venue");
  });

  it("forwards the UI locale to the geocoders", async () => {
    stubNetwork();
    await searchAddresses({ q: "Pinheiros", ...SAO_PAULO, mode: "discovery", lang: "en" });
    const nominatim = requestedUrls.find((u) => u.includes("nominatim"));
    const photon = requestedUrls.find((u) => u.includes("photon"));
    expect(new URL(nominatim!).searchParams.get("accept-language")).toBe("en");
    expect(new URL(photon!).searchParams.get("lang")).toBe("en");

    stubNetwork();
    await searchAddresses({ q: "Lisbon", ...SAO_PAULO, mode: "discovery", lang: "pt-BR" });
    const nominatimPt = requestedUrls.find((u) => u.includes("nominatim"));
    const photonPt = requestedUrls.find((u) => u.includes("photon"));
    expect(new URL(nominatimPt!).searchParams.get("accept-language")).toBe("pt-BR,pt,en");
    // Photon has no Portuguese; it must keep local names instead of switching to English.
    expect(new URL(photonPt!).searchParams.has("lang")).toBe(false);
  });
});
