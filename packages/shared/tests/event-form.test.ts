import { describe, expect, it } from "vitest";
import {
  createEventFormSchema,
  formErrorMessage,
  toCreateEventRequest,
  type EventFormMessages,
  type EventFormValues,
} from "../src/event-form";

const messages: EventFormMessages = {
  titleRequired: "title required",
  titleShort: "title short",
  startsRequired: "starts required",
  startsPast: "starts past",
  endsBeforeStart: "ends before start",
  venueRequired: "venue required",
  neighborhoodRequired: "neighborhood required",
  tooLong: (max) => `too long ${max}`,
  capacityInvalid: "capacity invalid",
  priceInvalid: "price invalid",
};

const schema = createEventFormSchema(messages);

function valid(overrides: Partial<EventFormValues> = {}): EventFormValues {
  return {
    title: "Vinil no terraço",
    description: "",
    category: "music",
    coverPreset: "sunset-poster",
    coverUrl: null,
    startsAt: new Date(Date.now() + 86_400_000),
    endsAt: null,
    venueName: "Terraço Pinheiros",
    neighborhood: "Pinheiros",
    address: "",
    accessInstructions: "",
    revealAddressOnRsvp: false,
    discussionEnabled: true,
    latitude: -23.56,
    longitude: -46.69,
    visibility: "public",
    capacity: "",
    admission: "free",
    price: "40",
    refundPolicy: "until_48h",
    bringItems: [],
    ...overrides,
  };
}

function messagesFor(values: EventFormValues): string[] {
  const result = schema.safeParse(values);
  if (result.success) return [];
  return result.error.issues.map((issue) => issue.message);
}

describe("createEventFormSchema", () => {
  it("accepts a complete free event", () => {
    expect(messagesFor(valid())).toEqual([]);
  });

  it("asks for a name before a minimum length", () => {
    expect(messagesFor(valid({ title: "" }))).toContain("title required");
    expect(messagesFor(valid({ title: "ab" }))).toEqual(["title short"]);
  });

  it("requires venue and neighborhood, ignoring surrounding spaces", () => {
    expect(messagesFor(valid({ venueName: "   ", neighborhood: "" }))).toEqual(
      expect.arrayContaining(["venue required", "neighborhood required"]),
    );
  });

  it("rejects a missing or past start and an end before the start", () => {
    expect(messagesFor(valid({ startsAt: null }))).toContain("starts required");
    expect(messagesFor(valid({ startsAt: new Date(Date.now() - 3_600_000) }))).toContain("starts past");

    const startsAt = new Date(Date.now() + 86_400_000);
    const endsAt = new Date(startsAt.getTime() - 60_000);
    expect(messagesFor(valid({ startsAt, endsAt }))).toContain("ends before start");
  });

  it("validates capacity as a whole number of spots", () => {
    expect(messagesFor(valid({ capacity: "" }))).toEqual([]);
    expect(messagesFor(valid({ capacity: "12" }))).toEqual([]);
    expect(messagesFor(valid({ capacity: "0" }))).toContain("capacity invalid");
    expect(messagesFor(valid({ capacity: "2.5" }))).toContain("capacity invalid");
  });

  it("requires a valid price only when the event is paid", () => {
    expect(messagesFor(valid({ admission: "free", price: "" }))).toEqual([]);
    expect(messagesFor(valid({ admission: "paid", price: "4" }))).toContain("price invalid");
    expect(messagesFor(valid({ admission: "paid", price: "40" }))).toEqual([]);
  });

  it("maps field paths so errors land on the right field", () => {
    const result = schema.safeParse(valid({ venueName: "", capacity: "0" }));
    const paths = result.success ? [] : result.error.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["venueName", "capacity"]));
  });
});

describe("formErrorMessage", () => {
  it("reads messages from issue objects, strings, or nothing", () => {
    expect(formErrorMessage([{ message: "a" }])).toBe("a");
    expect(formErrorMessage(["b"])).toBe("b");
    expect(formErrorMessage([])).toBeNull();
    expect(formErrorMessage(undefined)).toBeNull();
  });
});

describe("toCreateEventRequest", () => {
  it("maps a paid form to ticketing with BRL and trims free text", () => {
    const body = toCreateEventRequest(
      valid({
        title: "  Festa boa  ",
        admission: "paid",
        price: "40,50",
        refundPolicy: "until_7d",
        capacity: " 30 ",
        accessInstructions: "  Portão verde  ",
        bringItems: [
          { label: " Gelo ", quantity: "" },
          { label: "  ", quantity: "3" },
        ],
      }),
      "America/Sao_Paulo",
    );
    expect(body.title).toBe("Festa boa");
    expect(body.timezone).toBe("America/Sao_Paulo");
    expect(body.capacity).toBe(30);
    expect(body.accessInstructions).toBe("Portão verde");
    expect(body.ticketing).toEqual({ priceCents: 4050, currency: "BRL", refundPolicy: "until_7d" });
    expect(body.initialBringItems).toEqual([{ label: "Gelo", quantity: "1" }]);
  });

  it("sends no ticketing for a free event", () => {
    const body = toCreateEventRequest(valid({ admission: "free" }), "UTC");
    expect(body.ticketing).toBeNull();
    expect(body.capacity).toBeNull();
    expect(body.accessInstructions).toBeNull();
  });
});
