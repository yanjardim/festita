import { describe, expect, it } from "vitest";
import {
  createFestitaI18n,
  DEFAULT_LOCALE,
  en,
  formatDateRange,
  formatEventDistance,
  formatMonthYear,
  formatShortDate,
  getWeekdayHeaders,
  ptBR,
} from "../src/index";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(...flattenKeys(v as Record<string, unknown>, key));
    } else {
      out.push(key);
    }
  }
  return out.sort();
}

describe("@festita/i18n", () => {
  it("has 100% key parity between pt-BR and en locales", () => {
    const ptKeys = flattenKeys(ptBR as unknown as Record<string, unknown>);
    const enKeys = flattenKeys(en as unknown as Record<string, unknown>);
    expect(enKeys).toEqual(ptKeys);
  });

  it("defaults to pt-BR and switches cleanly to en with interpolation", async () => {
    const i18n = createFestitaI18n(DEFAULT_LOCALE);
    expect(i18n.language).toBe("pt-BR");
    expect(i18n.t("common.discover")).toBe("Explorar");
    expect(i18n.t("attendance.going")).toBe("Vou");
    expect(i18n.t("attendance.cantMakeIt")).toBe("Não vou");
    expect(i18n.t("common.goingCount", { count: 12 })).toBe("12 vão");

    await i18n.changeLanguage("en");
    expect(i18n.t("common.discover")).toBe("Discover");
    expect(i18n.t("attendance.going")).toBe("I'm going");
    expect(i18n.t("common.goingCount", { count: 12 })).toBe("12 going");
  });

  it("formats dates, months, and weekday headers per locale", () => {
    expect(getWeekdayHeaders("pt-BR")).toEqual(["Do", "Se", "Te", "Qa", "Qi", "Sx", "Sá"]);
    expect(getWeekdayHeaders("en")).toEqual(["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
    expect(formatMonthYear(2026, 11, "pt-BR").toLowerCase()).toContain("dezembro");
    expect(formatMonthYear(2026, 11, "en").toLowerCase()).toContain("december");
    expect(formatShortDate("2026-12-20T22:00:00.000Z", "pt-BR").length).toBeGreaterThan(3);
    expect(formatDateRange("2026-12-20T20:00:00.000Z", null, "pt-BR")).toContain("às");
    expect(formatDateRange("2026-12-20T20:00:00.000Z", null, "en")).toContain("at");
  });

  it("formats event distances in km/m and mi/ft across locales", () => {
    expect(formatEventDistance(null)).toBeNull();
    expect(formatEventDistance(-1)).toBeNull();

    // Metric (en & pt-BR)
    expect(formatEventDistance(0.42, { unit: "km", locale: "en" })).toBe("420 m away");
    expect(formatEventDistance(0.996, { unit: "km", locale: "en" })).toBe("1.0 km away");
    expect(formatEventDistance(3.456, { unit: "km", locale: "en" })).toBe("3.5 km away");
    expect(formatEventDistance(142.4, { unit: "km", locale: "en" })).toBe("142 km away");
    expect(formatEventDistance(0.42, { unit: "km", locale: "pt-BR" })).toBe("a 420 m");
    expect(formatEventDistance(3.456, { unit: "km", locale: "pt-BR" })).toBe("a 3,5 km");
    expect(formatEventDistance(3.456, { unit: "km", locale: "en", style: "compact" })).toBe("3.5 km");

    // Imperial (en & pt-BR)
    expect(formatEventDistance(0.08, { unit: "mi", locale: "en" })).toBe("250 ft away");
    expect(formatEventDistance(2.414, { unit: "mi", locale: "en" })).toBe("1.5 mi away");
    expect(formatEventDistance(200, { unit: "mi", locale: "en" })).toBe("124 mi away");
    expect(formatEventDistance(2.414, { unit: "mi", locale: "pt-BR" })).toBe("a 1,5 mi");
    expect(formatEventDistance(2.414, { unit: "mi", locale: "en", style: "compact" })).toBe("1.5 mi");
  });
});
