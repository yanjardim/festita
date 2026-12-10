import { describe, expect, it } from "vitest";
import {
  ANALYTICS_EVENT_OWNER,
  analyticsPropsSchema,
  buildEventViewedProps,
  CALENDAR_ADD_CHANNELS,
  EVENT_SHARE_CHANNELS,
  parseAnalyticsSource,
} from "../src/index";

describe("parseAnalyticsSource", () => {
  it("keeps known sources", () => {
    expect(parseAnalyticsSource("rsvp_confirmation")).toBe("rsvp_confirmation");
    expect(parseAnalyticsSource(" header ")).toBe("header");
  });

  it("drops anything else, so a query string can't put free text into analytics", () => {
    expect(parseAnalyticsSource("ana@example.com")).toBeUndefined();
    expect(parseAnalyticsSource("")).toBeUndefined();
    expect(parseAnalyticsSource(undefined)).toBeUndefined();
    expect(parseAnalyticsSource(42)).toBeUndefined();
    expect(parseAnalyticsSource(["header"])).toBeUndefined();
  });
});

describe("buildEventViewedProps", () => {
  const event = { canManage: false, host: { id: "usr_host" }, cohosts: [{ id: "usr_co" }] };

  it("marks signed-out visitors as guests", () => {
    expect(buildEventViewedProps(event, null)).toEqual({ isHost: false, isGuest: true });
  });

  it("marks the host and co-hosts as hosts", () => {
    expect(buildEventViewedProps(event, "usr_host")).toEqual({ isHost: true, isGuest: false });
    expect(buildEventViewedProps(event, "usr_co")).toEqual({ isHost: true, isGuest: false });
    expect(buildEventViewedProps({ ...event, canManage: true }, "usr_admin")).toEqual({ isHost: true, isGuest: false });
  });

  it("marks other signed-in people as neither", () => {
    expect(buildEventViewedProps(event, "usr_friend")).toEqual({ isHost: false, isGuest: false });
  });
});

describe("share and calendar channels", () => {
  it("fit the props schema", () => {
    for (const channel of [...EVENT_SHARE_CHANNELS, ...CALENDAR_ADD_CHANNELS]) {
      expect(analyticsPropsSchema.safeParse({ channel }).success).toBe(true);
    }
  });

  it("belong to client-owned events", () => {
    expect(ANALYTICS_EVENT_OWNER.event_shared).toBe("client");
    expect(ANALYTICS_EVENT_OWNER.calendar_added).toBe("client");
    expect(ANALYTICS_EVENT_OWNER.event_viewed).toBe("client");
    expect(ANALYTICS_EVENT_OWNER.event_create_started).toBe("client");
  });
});
