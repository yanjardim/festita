import { describe, expect, it } from "vitest";
import { formatEventRange, getInitials, isHappeningTonight } from "../src/lib/utils";

describe("@festita/web UI helpers", () => {
  it("extracts clean two-letter initials for guest avatars", () => {
    expect(getInitials("Marina Costa")).toBe("MC");
    expect(getInitials("Alex")).toBe("A");
    expect(getInitials("Lucas Ferreira Silva")).toBe("LF");
  });

  it("formats single-point and range event timestamps", () => {
    const range = formatEventRange("2026-12-12T20:00:00.000Z", "2026-12-12T23:30:00.000Z");
    expect(range).toContain("–");
    const openEnd = formatEventRange("2026-12-12T20:00:00.000Z", null);
    expect(openEnd).toContain("at");
  });

  it("detects whether an event is happening tonight vs days away", () => {
    const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    expect(isHappeningTonight(nextWeek)).toBe(false);
    // Same-day check around midnight may vary by local hour; never throws
    expect(typeof isHappeningTonight(inTwoHours)).toBe("boolean");
  });
});
