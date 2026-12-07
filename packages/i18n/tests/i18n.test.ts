import { describe, expect, it } from "vitest";
import {
  createFestitaI18n,
  DEFAULT_LOCALE,
  en,
  chatDayKey,
  chatRelativeDay,
  formatChatTime,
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
    expect(i18n.t("common.goingCount", { count: 12 })).toBe("12 confirmados");

    await i18n.changeLanguage("en");
    expect(i18n.t("common.discover")).toBe("Discover");
    expect(i18n.t("attendance.going")).toBe("I'm going");
    expect(i18n.t("common.goingCount", { count: 12 })).toBe("12 going");
  });

  it("pluralizes going counts and event numbers properly in pt-BR and en for 0, 1, and 2+", async () => {
    const i18n = createFestitaI18n("pt-BR");

    // Going count (pt-BR distinguishes 0 "Ninguém confirmado", 1 "confirmado", and 2+ "confirmados")
    expect(i18n.t("common.goingCount", { count: 0 })).toBe("Ninguém confirmado");
    expect(i18n.t("common.goingCount", { count: 1 })).toBe("1 confirmado");
    expect(i18n.t("common.goingCount", { count: 2 })).toBe("2 confirmados");
    expect(i18n.t("common.goingCount", { count: 12 })).toBe("12 confirmados");

    // Going & maybe (nested pluralization)
    expect(i18n.t("common.goingAndMaybe", { going: 0, maybe: 0 })).toBe(
      "Ninguém confirmado, 0 talvez",
    );
    expect(i18n.t("common.goingAndMaybe", { going: 1, maybe: 2 })).toBe("1 confirmado, 2 talvez");
    expect(i18n.t("common.goingAndMaybe", { going: 3, maybe: 1 })).toBe("3 confirmados, 1 talvez");

    // Other pt-BR event counts (including 0 overriding CLDR pt-BR "one")
    expect(i18n.t("common.friendCount", { count: 0 })).toBe("0 amigos");
    expect(i18n.t("common.friendCount", { count: 1 })).toBe("1 amigo");
    expect(i18n.t("common.friendCount", { count: 2 })).toBe("2 amigos");
    expect(i18n.t("discover.summaryNearby", { city: "São Paulo", total: 1 })).toBe(
      "São Paulo, 1 próximo",
    );
    expect(i18n.t("discover.summaryNearby", { city: "São Paulo", total: 0 })).toBe(
      "São Paulo, 0 próximos",
    );
    expect(i18n.t("discover.summaryFriends", { friends: 1, plans: 1 })).toBe(
      "1 amigo, 1 rolê ativo",
    );
    expect(i18n.t("discover.summaryFriends", { friends: 0, plans: 2 })).toBe(
      "0 amigos, 2 rolês ativos",
    );
    expect(i18n.t("calendar.summary", { going: 1, promoted: 2, nearby: 3 })).toBe(
      "1 confirmado, 2 em destaque, 3 por perto",
    );
    expect(i18n.t("calendar.summary", { going: 0, promoted: 0, nearby: 0 })).toBe(
      "0 confirmados, 0 em destaque, 0 por perto",
    );
    expect(i18n.t("discover.eventsInArea", { count: 0 })).toBe("0 eventos nesta área");
    expect(i18n.t("discover.eventsInArea", { count: 1 })).toBe("1 evento nesta área");
    expect(i18n.t("eventDetail.votes", { count: 0 })).toBe("0 votos");
    expect(i18n.t("eventDetail.votes", { count: 1 })).toBe("1 voto");
    expect(i18n.t("eventDetail.invitedCountToast", { count: 1 })).toBe("1 pessoa convidada");
    expect(i18n.t("eventDetail.invitedCountToast", { count: 3 })).toBe("3 pessoas convidadas");
    expect(i18n.t("promote.daysLabel", { count: 1 })).toBe("1 dia");
    expect(i18n.t("promote.daysLabel", { count: 7 })).toBe("7 dias");

    // English parity
    await i18n.changeLanguage("en");
    expect(i18n.t("common.goingCount", { count: 0 })).toBe("No one going yet");
    expect(i18n.t("common.goingCount", { count: 1 })).toBe("1 going");
    expect(i18n.t("common.goingCount", { count: 2 })).toBe("2 going");
    expect(i18n.t("common.goingAndMaybe", { going: 0, maybe: 2 })).toBe("No one going yet, 2 maybe");
    expect(i18n.t("common.goingAndMaybe", { going: 1, maybe: 2 })).toBe("1 going, 2 maybe");
    expect(i18n.t("discover.summaryFriends", { friends: 1, plans: 1 })).toBe(
      "1 friend, 1 active plan",
    );
    expect(i18n.t("discover.summaryFriends", { friends: 2, plans: 3 })).toBe(
      "2 friends, 3 active plans",
    );
    expect(i18n.t("eventDetail.invitedCountToast", { count: 1 })).toBe("Invited 1 person");
    expect(i18n.t("eventDetail.invitedCountToast", { count: 3 })).toBe("Invited 3 people");
    expect(i18n.t("manage.plusOnesBadge", { count: 1 })).toBe("+1 guest");
    expect(i18n.t("manage.plusOnesBadge", { count: 2 })).toBe("+2 guests");
    expect(i18n.t("promote.daysLabel", { count: 1 })).toBe("1 day");
    expect(i18n.t("promote.daysLabel", { count: 7 })).toBe("7 days");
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

  it("formats compact chat timestamps and conversation counts", async () => {
    const now = new Date("2026-12-07T20:00:00.000Z");
    expect(formatChatTime("2026-12-07T19:59:40.000Z", "pt-BR", now)).toBe("agora");
    expect(formatChatTime("2026-12-07T19:59:40.000Z", "en", now)).toBe("now");
    expect(formatChatTime("2026-12-07T19:48:00.000Z", "en", now)).toBe("12 min");
    expect(formatChatTime("2026-12-07T17:00:00.000Z", "pt-BR", now)).toBe("3 h");
    expect(formatChatTime("2026-12-05T17:00:00.000Z", "pt-BR", now)).toContain(":");

    const i18n = createFestitaI18n("pt-BR");
    expect(i18n.t("eventDetail.conversationCount", { count: 0 })).toBe("Nenhuma mensagem");
    expect(i18n.t("eventDetail.conversationCount", { count: 1 })).toBe("1 mensagem");
    expect(i18n.t("eventDetail.conversationCount", { count: 5 })).toBe("5 mensagens");
    await i18n.changeLanguage("en");
    expect(i18n.t("eventDetail.conversationCount", { count: 3 })).toBe("3 messages");

    const evening = new Date(2026, 11, 7, 21, 0);
    expect(chatRelativeDay(new Date(2026, 11, 7, 0, 5), evening)).toBe("today");
    expect(chatRelativeDay(new Date(2026, 11, 6, 23, 59), evening)).toBe("yesterday");
    expect(chatRelativeDay(new Date(2026, 11, 5, 12, 0), evening)).toBeNull();
    expect(chatDayKey(new Date(2026, 0, 3, 9, 0))).toBe("2026-01-03");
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
