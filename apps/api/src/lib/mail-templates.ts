import type { MailMessage } from "./mailer.js";

/**
 * Bilingual transactional email copy. Festita is Brazilian-first: pt-BR unless the
 * person clearly prefers English (no locale is stored on the account yet, so the
 * request's Accept-Language is the only hint).
 */
export type MailLocale = "pt-BR" | "en";

export function resolveMailLocale(acceptLanguage: string | null | undefined): MailLocale {
  if (!acceptLanguage) return "pt-BR";
  const first = acceptLanguage.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("en") ? "en" : "pt-BR";
}

export function mailLocaleFromRequest(request?: Request | null): MailLocale {
  return resolveMailLocale(request?.headers.get("accept-language"));
}

type RenderedMail = Omit<MailMessage, "to">;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function firstName(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? "";
  return trimmed.split(/\s+/)[0] ?? "";
}

interface Layout {
  locale: MailLocale;
  preheader: string;
  greeting: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
  footnote: string;
}

// Brand tokens (docs/brand/BRAND_GUIDELINES.md): Stage #0B1F1E, Canvas #F8F6F1, Hibiscus #F22E5B.
function renderHtml(layout: Layout): string {
  const font = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`;
  const paragraphs = layout.paragraphs
    .map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:#0B1F1E;">${escapeHtml(p)}</p>`)
    .join("");
  const cta = layout.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:999px;background:#F22E5B;">
<a href="${escapeHtml(layout.cta.url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px;">${escapeHtml(layout.cta.label)}</a>
</td></tr></table>
<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:#5B6B69;">${escapeHtml(
        layout.locale === "en" ? "Button not working? Paste this link into your browser:" : "O botão não funciona? Cole este link no navegador:",
      )}<br><a href="${escapeHtml(layout.cta.url)}" style="color:#F22E5B;word-break:break-all;">${escapeHtml(layout.cta.url)}</a></p>`
    : "";
  return `<!doctype html>
<html lang="${layout.locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F8F6F1;font-family:${font};">
<span style="display:none;max-height:0;overflow:hidden;">${escapeHtml(layout.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8F6F1;"><tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #E5E0D5;border-radius:20px;overflow:hidden;">
<tr><td style="background:#0B1F1E;padding:20px 28px;"><span style="font-size:22px;font-weight:800;letter-spacing:-0.5px;color:#F8F6F1;">festita</span><span style="color:#FFB800;font-size:22px;font-weight:800;">.</span></td></tr>
<tr><td style="padding:28px;">
<p style="margin:0 0 16px;font-size:18px;font-weight:700;color:#0B1F1E;">${escapeHtml(layout.greeting)}</p>
${paragraphs}${cta}
<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:#5B6B69;">${escapeHtml(layout.footnote)}</p>
</td></tr></table>
</td></tr></table></body></html>`;
}

function renderText(layout: Layout): string {
  const lines = [layout.greeting, "", ...layout.paragraphs.flatMap((p) => [p, ""])];
  if (layout.cta) lines.push(`${layout.cta.label}: ${layout.cta.url}`, "");
  lines.push(layout.footnote, "", "— Festita");
  return lines.join("\n");
}

function render(subject: string, layout: Layout): RenderedMail {
  return { subject, text: renderText(layout), html: renderHtml(layout) };
}

function greeting(locale: MailLocale, name: string | null | undefined): string {
  const first = firstName(name);
  if (locale === "en") return first ? `Hi ${first},` : "Hi,";
  return first ? `Oi, ${first}!` : "Oi!";
}

export function renderPasswordResetEmail(input: {
  locale: MailLocale;
  name?: string | null;
  url: string;
  expiresInMinutes: number;
}): RenderedMail {
  const { locale, url, expiresInMinutes } = input;
  if (locale === "en") {
    return render("Reset your Festita password", {
      locale,
      preheader: "Use this link to choose a new password.",
      greeting: greeting(locale, input.name),
      paragraphs: [
        "Someone (hopefully you) asked to reset the password for your Festita account.",
        `The link works once and expires in ${expiresInMinutes} minutes. Resetting signs you out on every other device.`,
      ],
      cta: { label: "Choose a new password", url },
      footnote: "Didn't ask for this? You can ignore this email; your password stays the same.",
    });
  }
  return render("Redefina sua senha da Festita", {
    locale,
    preheader: "Use este link para escolher uma nova senha.",
    greeting: greeting(locale, input.name),
    paragraphs: [
      "Recebemos um pedido para redefinir a senha da sua conta na Festita.",
      `O link vale uma vez só e expira em ${expiresInMinutes} minutos. Ao redefinir, você sai da conta em todos os outros aparelhos.`,
    ],
    cta: { label: "Escolher nova senha", url },
    footnote: "Não foi você? É só ignorar este email; sua senha continua a mesma.",
  });
}

export function renderVerifyEmail(input: { locale: MailLocale; name?: string | null; url: string }): RenderedMail {
  const { locale, url } = input;
  if (locale === "en") {
    return render("Confirm your email for Festita", {
      locale,
      preheader: "One tap to confirm this is your email.",
      greeting: greeting(locale, input.name),
      paragraphs: [
        "Welcome to Festita! Confirm this is your email so we can reach you about your plans.",
        "Confirming also links any RSVPs you made as a guest with this email to your account.",
      ],
      cta: { label: "Confirm my email", url },
      footnote: "Didn't create a Festita account? You can ignore this email.",
    });
  }
  return render("Confirme seu email na Festita", {
    locale,
    preheader: "Um toque para confirmar que este email é seu.",
    greeting: greeting(locale, input.name),
    paragraphs: [
      "Que bom ter você na Festita! Confirme que este email é seu para a gente poder avisar sobre os seus rolês.",
      "Ao confirmar, as presenças que você marcou como convidado com este email passam para a sua conta.",
    ],
    cta: { label: "Confirmar meu email", url },
    footnote: "Não criou conta na Festita? É só ignorar este email.",
  });
}

export function renderAccountDeletedEmail(input: { locale: MailLocale; name?: string | null }): RenderedMail {
  const { locale } = input;
  if (locale === "en") {
    return render("Your Festita account was deleted", {
      locale,
      preheader: "Your account and personal data have been removed.",
      greeting: greeting(locale, input.name),
      paragraphs: [
        "Your Festita account has been deleted. We removed your profile and personal data, cancelled your upcoming plans and signed you out everywhere.",
        "Messages and posts you wrote now appear as from a deleted user. Payment records are kept, without your personal details, as the law requires.",
      ],
      footnote: "Didn't do this? Contact Festita support right away through the help channel in the app.",
    });
  }
  return render("Sua conta na Festita foi excluída", {
    locale,
    preheader: "Sua conta e seus dados pessoais foram removidos.",
    greeting: greeting(locale, input.name),
    paragraphs: [
      "Sua conta na Festita foi excluída. Removemos seu perfil e seus dados pessoais, cancelamos seus próximos rolês e encerramos todas as sessões.",
      "Mensagens e posts que você escreveu agora aparecem como de um usuário excluído. Registros de pagamento são mantidos, sem seus dados pessoais, como exige a lei.",
    ],
    footnote: "Não foi você? Fale imediatamente com o suporte da Festita pelo canal de ajuda do app.",
  });
}
