import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PRIVACY_EMAIL,
  DEFAULT_SUPPORT_EMAIL,
  buildContactFaq,
  buildContactHead,
  getContactEmails,
} from "@/lib/contact";
import {
  ROBOTS_ALLOW_PATHS,
  ROBOTS_DISALLOW_PATHS,
  SITEMAP_STATIC_PATHS,
  buildRobotsTxt,
} from "@/lib/crawl-rules";

const ENV_KEYS = [
  "PUBLIC_WEB_URL",
  "VITE_PUBLIC_WEB_URL",
  "PUBLIC_SUPPORT_EMAIL",
  "VITE_PUBLIC_SUPPORT_EMAIL",
  "PUBLIC_PRIVACY_EMAIL",
  "VITE_PUBLIC_PRIVACY_EMAIL",
] as const;

const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  process.env.PUBLIC_WEB_URL = "https://festita.com";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

type HeadScript = { type: string; children: string };

function jsonLdOfType(scripts: HeadScript[], type: string): Record<string, unknown> | undefined {
  return scripts
    .filter((s) => s.type === "application/ld+json")
    .map((s) => JSON.parse(s.children) as Record<string, unknown>)
    .find((data) => data["@type"] === type);
}

describe("contact emails config", () => {
  it("defaults to suporte@ and privacidade@festita.com", () => {
    expect(getContactEmails()).toEqual({
      support: "suporte@festita.com",
      privacy: "privacidade@festita.com",
    });
    expect(DEFAULT_SUPPORT_EMAIL).toBe("suporte@festita.com");
    expect(DEFAULT_PRIVACY_EMAIL).toBe("privacidade@festita.com");
  });

  it("reads PUBLIC_SUPPORT_EMAIL and PUBLIC_PRIVACY_EMAIL on the server", () => {
    process.env.PUBLIC_SUPPORT_EMAIL = " ajuda@exemplo.com.br ";
    process.env.PUBLIC_PRIVACY_EMAIL = "dpo@exemplo.com.br";
    expect(getContactEmails()).toEqual({
      support: "ajuda@exemplo.com.br",
      privacy: "dpo@exemplo.com.br",
    });
  });

  it("falls back to the VITE_ build values when the runtime ones are unset", () => {
    process.env.VITE_PUBLIC_SUPPORT_EMAIL = "build-support@exemplo.com";
    process.env.VITE_PUBLIC_PRIVACY_EMAIL = "build-privacy@exemplo.com";
    expect(getContactEmails()).toEqual({
      support: "build-support@exemplo.com",
      privacy: "build-privacy@exemplo.com",
    });
  });

  it("ignores a value that is not an email address", () => {
    process.env.PUBLIC_SUPPORT_EMAIL = "not an email";
    expect(getContactEmails().support).toBe(DEFAULT_SUPPORT_EMAIL);
  });
});

describe("/contato head", () => {
  it("has a canonical URL on the public web origin", () => {
    const head = buildContactHead(getContactEmails());
    expect(head.links).toContainEqual({ rel: "canonical", href: "https://festita.com/contato" });
  });

  it("emits FAQPage JSON-LD covering every FAQ on the page", () => {
    const emails = getContactEmails();
    const head = buildContactHead(emails);
    const faq = jsonLdOfType(head.scripts, "FAQPage");
    expect(faq).toBeDefined();
    const questions = (faq!.mainEntity as Array<{ name: string; acceptedAnswer: { text: string } }>);
    expect(questions.map((q) => q.name)).toEqual(buildContactFaq(emails).map((item) => item.question));
    expect(questions.length).toBeGreaterThanOrEqual(6);
    for (const q of questions) {
      expect(q.acceptedAnswer.text.length).toBeGreaterThan(40);
    }
  });

  it("puts the configured emails in the FAQ answers", () => {
    process.env.PUBLIC_SUPPORT_EMAIL = "ajuda@exemplo.com.br";
    process.env.PUBLIC_PRIVACY_EMAIL = "dpo@exemplo.com.br";
    const head = buildContactHead(getContactEmails());
    const json = head.scripts.map((s) => s.children).join("\n");
    expect(json).toContain("ajuda@exemplo.com.br");
    expect(json).toContain("dpo@exemplo.com.br");
    expect(json).not.toContain("suporte@festita.com");
  });

  it("states the refund windows from the paid-events rules", () => {
    const refund = buildContactFaq(getContactEmails()).find((item) => /reembolso/i.test(item.question));
    expect(refund?.answer).toMatch(/7 dias/);
    expect(refund?.answer).toMatch(/48 horas/);
  });

  it("is indexable", () => {
    const head = buildContactHead(getContactEmails());
    expect(head.meta.find((m) => m.name === "robots")).toBeUndefined();
  });
});

describe("crawl rules", () => {
  it("lists /contato in the sitemap", () => {
    expect(SITEMAP_STATIC_PATHS).toContain("/contato");
  });

  it("keeps the existing public pages in the sitemap", () => {
    for (const path of ["/", "/discover", "/comunidades", "/sobre", "/privacidade", "/termos"]) {
      expect(SITEMAP_STATIC_PATHS).toContain(path);
    }
  });

  it("allows /contato in robots.txt for every agent block", () => {
    expect(ROBOTS_ALLOW_PATHS).toContain("/contato");
    expect(ROBOTS_DISALLOW_PATHS).not.toContain("/contato");
    const txt = buildRobotsTxt("https://festita.com");
    const userAgentBlocks = txt.split("User-agent:").length - 1;
    const contatoAllows = txt.split("\n").filter((line) => line === "Allow: /contato").length;
    expect(contatoAllows).toBe(userAgentBlocks);
    expect(txt).toContain("Sitemap: https://festita.com/sitemap.xml");
  });
});
