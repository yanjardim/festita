import { describe, expect, it } from "vitest";
import {
  createConsoleMailer,
  createMailerFromEnv,
  createMemoryMailer,
  createResendMailer,
} from "../src/lib/mailer.js";
import { renderPasswordResetEmail, renderVerifyEmail, resolveMailLocale } from "../src/lib/mail-templates.js";

describe("mailer", () => {
  it("memory transport records messages for inspection", async () => {
    const mailer = createMemoryMailer();
    await mailer.sendMail({ to: "a@festita.com", subject: "Oi", text: "t", html: "<p>t</p>" });
    await mailer.sendMail({ to: "A@Festita.com", subject: "Again", text: "t2", html: "<p>t2</p>" });
    expect(mailer.outbox).toHaveLength(2);
    expect(mailer.latestTo("a@festita.com")?.subject).toBe("Again");
    mailer.clear();
    expect(mailer.outbox).toHaveLength(0);
  });

  it("console transport logs the recipient and the full text (links included)", async () => {
    const lines: string[] = [];
    const mailer = createConsoleMailer((line) => lines.push(line));
    await mailer.sendMail({ to: "b@festita.com", subject: "Link", text: "Abra https://festita.com/x?token=abc", html: "" });
    const out = lines.join("\n");
    expect(out).toContain("b@festita.com");
    expect(out).toContain("https://festita.com/x?token=abc");
  });

  it("resend transport posts JSON with the API key and throws on failure", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const okFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    }) as unknown as typeof fetch;
    const mailer = createResendMailer({ apiKey: "re_test", from: "Festita <oi@festita.com>", fetchImpl: okFetch });
    await mailer.sendMail({ to: "c@festita.com", subject: "S", text: "T", html: "<p>H</p>" });
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      from: "Festita <oi@festita.com>",
      to: ["c@festita.com"],
      subject: "S",
      text: "T",
      html: "<p>H</p>",
    });

    const failing = createResendMailer({
      apiKey: "re_test",
      from: "oi@festita.com",
      fetchImpl: (async () => new Response("{}", { status: 422 })) as unknown as typeof fetch,
    });
    await expect(failing.sendMail({ to: "c@festita.com", subject: "S", text: "T", html: "H" })).rejects.toThrow(/422/);
  });

  it("selects Resend only when both RESEND_API_KEY and MAIL_FROM are set", () => {
    expect(createMailerFromEnv({}).transport).toBe("console");
    expect(createMailerFromEnv({ NODE_ENV: "test" }).transport).toBe("memory");
    expect(createMailerFromEnv({ RESEND_API_KEY: "re_x" }).transport).toBe("console");
    expect(createMailerFromEnv({ RESEND_API_KEY: "re_x", MAIL_FROM: "oi@festita.com" }).transport).toBe("resend");
  });
});

describe("mailer in production without a provider", () => {
  it("never writes message bodies (single-use reset/verification links) to the logs", async () => {
    const lines: string[] = [];
    const warn = console.warn;
    console.warn = () => {};
    try {
      const mailer = createMailerFromEnv({ NODE_ENV: "production" }, (line) => lines.push(line));
      expect(mailer.transport).toBe("console");
      await mailer.sendMail({
        to: "ana@example.com",
        subject: "Redefinir senha",
        text: "Abra https://festita.com/redefinir-senha?token=SECRET123",
        html: "<a href=\"https://festita.com/redefinir-senha?token=SECRET123\">x</a>",
      });
    } finally {
      console.warn = warn;
    }
    const logged = lines.join("\n");
    expect(logged).toContain("ana@example.com");
    expect(logged).toContain("Redefinir senha");
    expect(logged).not.toContain("SECRET123");
  });

  it("still prints full messages in development so the flows can be followed locally", async () => {
    const lines: string[] = [];
    const mailer = createMailerFromEnv({}, (line) => lines.push(line));
    await mailer.sendMail({ to: "a@b.c", subject: "S", text: "link?token=DEVTOKEN", html: "" });
    expect(lines.join("\n")).toContain("DEVTOKEN");
  });
});

describe("mail templates", () => {
  it("defaults to pt-BR and honours an English preference", () => {
    expect(resolveMailLocale(null)).toBe("pt-BR");
    expect(resolveMailLocale("fr-FR,fr;q=0.9")).toBe("pt-BR");
    expect(resolveMailLocale("en-US,en;q=0.9")).toBe("en");
    expect(resolveMailLocale("pt-BR,en;q=0.5")).toBe("pt-BR");
  });

  it("escapes user-controlled names in HTML and includes the link in both parts", () => {
    const mail = renderPasswordResetEmail({
      locale: "pt-BR",
      name: "<script>x</script>",
      url: "http://localhost:3000/redefinir-senha?token=abc&x=1",
      expiresInMinutes: 30,
    });
    expect(mail.html).not.toContain("<script>x</script>");
    expect(mail.html).toContain("&lt;script&gt;");
    expect(mail.text).toContain("http://localhost:3000/redefinir-senha?token=abc&x=1");
    expect(mail.html).toContain("http://localhost:3000/redefinir-senha?token=abc&amp;x=1");
    expect(mail.text).toContain("30");

    const en = renderVerifyEmail({ locale: "en", name: "Ana", url: "http://x/verify" });
    expect(en.subject).toMatch(/email/i);
    expect(en.text).toContain("http://x/verify");
  });
});
