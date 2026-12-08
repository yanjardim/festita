import { describe, expect, it } from "vitest";
import {
  buildCommunitySearchText,
  canAdminCommunity,
  canManageCommunityEvents,
  canModerateCommunity,
  canPostInCommunity,
  createCommunityPostSchema,
  createCommunitySchema,
  defaultEventVisibilityForCommunity,
  extractMentions,
  getCommunityMonogram,
  parseRichTextTokens,
  scoreCommunitySearchMatch,
} from "../src/community";

describe("@festita/shared communities helpers", () => {
  it("generates crisp 2-letter monograms skipping Portuguese stop words", () => {
    expect(getCommunityMonogram("Corre Minhocão")).toBe("CM");
    expect(getCommunityMonogram("Roda de Samba do Bixiga")).toBe("RS");
    expect(getCommunityMonogram("Vôlei")).toBe("VO");
  });

  it("extracts @handle mentions and skips email addresses", () => {
    expect(extractMentions("Oi @bia_nakamura e @lucas! Escreve pra ana@festita.com e @bia_nakamura")).toEqual([
      "bia_nakamura",
      "lucas",
    ]);
  });

  it("tokenizes links and mentions cleanly without swallowing trailing punctuation", () => {
    const tokens = parseRichTextTokens("Veja https://festita.com/c/corre, marque @marina!");
    expect(tokens).toEqual([
      { kind: "text", value: "Veja " },
      { kind: "link", value: "https://festita.com/c/corre", href: "https://festita.com/c/corre" },
      { kind: "text", value: ", marque " },
      { kind: "mention", value: "@marina", handle: "marina" },
      { kind: "text", value: "!" },
    ]);
  });

  it("enforces role permissions and default event visibility", () => {
    expect(canManageCommunityEvents("owner")).toBe(true);
    expect(canManageCommunityEvents("admin")).toBe(true);
    expect(canManageCommunityEvents("moderator")).toBe(false);
    expect(canManageCommunityEvents("member")).toBe(false);

    expect(canModerateCommunity("moderator")).toBe(true);
    expect(canAdminCommunity("moderator")).toBe(false);

    expect(canPostInCommunity("member", "all_members")).toBe(true);
    expect(canPostInCommunity("member", "staff_only")).toBe(false);
    expect(canPostInCommunity("moderator", "staff_only")).toBe(true);

    expect(defaultEventVisibilityForCommunity("public")).toBe("public");
    expect(defaultEventVisibilityForCommunity("approval")).toBe("public");
    expect(defaultEventVisibilityForCommunity("invite_only")).toBe("members_only");
  });

  it("validates community slug and poll post schemas", () => {
    expect(
      createCommunitySchema.safeParse({
        name: "Corre Minhocão",
        slug: "corre-minhocao",
        homeCity: "São Paulo",
        category: "sports",
        accent: "anil",
      }).success,
    ).toBe(true);

    expect(
      createCommunitySchema.safeParse({
        name: "Reserved",
        slug: "create",
        homeCity: "São Paulo",
      }).success,
    ).toBe(false);

    expect(
      createCommunityPostSchema.safeParse({
        type: "poll",
        title: "Qual distância?",
      }).success,
    ).toBe(false);

    expect(
      createCommunityPostSchema.safeParse({
        type: "poll",
        title: "Qual distância?",
        poll: { options: ["10 km", "15 km"], allowMultiple: false, hideResultsUntilVote: true },
      }).success,
    ).toBe(true);
  });

  it("indexes and scores accent-folded community search queries", () => {
    const text = buildCommunitySearchText({
      name: "Corre Minhocão",
      slug: "corre-minhocao",
      tagline: "Clube de corrida",
      homeCity: "São Paulo",
      category: "sports",
    });
    expect(text).toContain("minhocao");
    expect(text).toContain("sao paulo");
    expect(
      scoreCommunitySearchMatch("minhocao", {
        name: "Corre Minhocão",
        slug: "corre-minhocao",
        homeCity: "São Paulo",
        category: "sports",
      }),
    ).toBeGreaterThan(0);
  });
});
