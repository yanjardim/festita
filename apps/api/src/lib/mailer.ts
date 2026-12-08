/**
 * Transactional email.
 *
 * - `console` (default): prints the message, links included, so local dev can follow
 *   reset/verification flows without an email provider. In production it logs only the
 *   recipient and subject, since bodies carry single-use tokens.
 * - `memory`: keeps messages in an outbox that tests inspect.
 * - `resend`: Resend's HTTP API over plain fetch, enabled when RESEND_API_KEY and MAIL_FROM are set.
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  readonly transport: "console" | "memory" | "resend";
  sendMail(message: MailMessage): Promise<void>;
}

export interface MemoryMailer extends Mailer {
  readonly transport: "memory";
  readonly outbox: MailMessage[];
  /** Most recent message sent to `email` (case-insensitive). */
  latestTo(email: string): MailMessage | undefined;
  clear(): void;
}

export interface ConsoleMailerOptions {
  /** Log only the recipient and subject. Bodies carry single-use tokens, so production redacts them. */
  redactBody?: boolean;
}

export function createConsoleMailer(
  log: (line: string) => void = console.log,
  options: ConsoleMailerOptions = {},
): Mailer {
  return {
    transport: "console",
    async sendMail(message) {
      if (options.redactBody) {
        log(`[festita-mail] Not sent (no email provider configured): "${message.subject}" to ${message.to}`);
        return;
      }
      log(
        [
          "[festita-mail] ─────────────────────────────",
          `To: ${message.to}`,
          `Subject: ${message.subject}`,
          "",
          message.text,
          "[festita-mail] ─────────────────────────────",
        ].join("\n"),
      );
    },
  };
}

export function createMemoryMailer(): MemoryMailer {
  const outbox: MailMessage[] = [];
  return {
    transport: "memory",
    outbox,
    async sendMail(message) {
      outbox.push({ ...message });
    },
    latestTo(email) {
      const wanted = email.trim().toLowerCase();
      for (let i = outbox.length - 1; i >= 0; i -= 1) {
        if (outbox[i]!.to.trim().toLowerCase() === wanted) return outbox[i];
      }
      return undefined;
    },
    clear() {
      outbox.length = 0;
    },
  };
}

export interface ResendMailerOptions {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
}

export function createResendMailer(options: ResendMailerOptions): Mailer {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const endpoint = options.endpoint ?? "https://api.resend.com/emails";
  const timeoutMs = options.timeoutMs ?? 10_000;
  return {
    transport: "resend",
    async sendMail(message) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: options.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        // Never log the message body: it carries single-use tokens.
        const detail = await res.text().catch(() => "");
        throw new Error(`Resend rejected the email (HTTP ${res.status}) ${detail.slice(0, 200)}`.trim());
      }
    },
  };
}

export function createMailerFromEnv(
  env: Record<string, string | undefined> = process.env,
  log: (line: string) => void = console.log,
): Mailer {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.MAIL_FROM?.trim();
  if (apiKey && from) return createResendMailer({ apiKey, from });
  // Test runs keep mail in memory instead of flooding the output.
  if (env.NODE_ENV === "test") return createMemoryMailer();
  if (env.NODE_ENV === "production") {
    // Nobody receives reset/verification emails. Their single-use links must not land in the
    // logs either (anyone with log access could take over accounts), so only metadata is logged.
    console.warn(
      "[festita-mail] RESEND_API_KEY / MAIL_FROM not set: emails are NOT delivered (password reset and email verification won't work).",
    );
    return createConsoleMailer(log, { redactBody: true });
  }
  return createConsoleMailer(log);
}
