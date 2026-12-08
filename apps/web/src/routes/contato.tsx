import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Mail, ShieldCheck, Sparkle } from "lucide-react";
import { useFestitaLocale } from "@festita/i18n";
import { track } from "@/lib/analytics";
import {
  buildContactFaq,
  buildContactHead,
  getContactEmails,
  type ContactEmails,
  type ContactLocale,
} from "@/lib/contact";

export const Route = createFileRoute("/contato")({
  // Resolved in the loader so the address rendered on the server is the one that hydrates.
  loader: () => getContactEmails(),
  head: ({ loaderData }) => buildContactHead(loaderData ?? getContactEmails()),
  component: ContactPage,
});

interface ContactCopy {
  breadcrumbHome: string;
  breadcrumbHere: string;
  title: string;
  lede: string;
  supportLabel: string;
  supportFor: string;
  supportTime: string;
  privacyLabel: string;
  privacyFor: string;
  privacyTime: string;
  reportLead: string;
  reportLink: string;
  faqTitle: string;
  lgpdTitle: string;
  lgpdIntro: (privacyEmail: string) => React.ReactNode;
  rightsLead: string;
  rights: string[];
  lgpdHow: string;
  lgpdAnpd: string;
  seeAlso: string;
  privacyPolicy: string;
  and: string;
  terms: string;
}

const COPY: Record<ContactLocale, ContactCopy> = {
  "pt-BR": {
    breadcrumbHome: "Início",
    breadcrumbHere: "Ajuda e contato",
    title: "Fala com a gente.",
    lede: "Dúvida sobre um plano, um ingresso ou seus dados? Manda um e-mail. Uma pessoa do time lê cada mensagem.",
    supportLabel: "Suporte",
    supportFor: "Presença, ingressos, reembolsos e sua conta.",
    supportTime: "Resposta em até 2 dias úteis",
    privacyLabel: "Privacidade e LGPD",
    privacyFor: "Encarregado de dados do Festita. Pedidos sobre seus dados pessoais.",
    privacyTime: "Resposta em até 15 dias",
    reportLead:
      "Viu algo errado num evento, mensagem ou perfil? Denuncie direto no app, no menu de ações. Revisamos toda denúncia em até 24 horas.",
    reportLink: "Como denunciar",
    faqTitle: "Perguntas rápidas",
    lgpdTitle: "Seus dados, seus direitos",
    lgpdIntro: (email) => (
      <>
        O encarregado pelo tratamento de dados pessoais do Festita (DPO, na sigla em inglês) atende pelo
        e-mail{" "}
        <MailLink email={email} />. É com ele que você exerce os direitos da Lei Geral de Proteção de Dados
        (Lei nº 13.709/2018).
      </>
    ),
    rightsLead: "Você pode, a qualquer momento:",
    rights: [
      "confirmar se tratamos seus dados e acessá-los;",
      "corrigir dados incompletos, inexatos ou desatualizados;",
      "pedir a anonimização, o bloqueio ou a eliminação de dados desnecessários ou excessivos;",
      "pedir a portabilidade dos seus dados para outro serviço;",
      "pedir a eliminação dos dados tratados com o seu consentimento;",
      "saber com quem compartilhamos seus dados;",
      "revogar o consentimento e saber o que acontece se não consentir.",
    ],
    lgpdHow:
      "Escreva a partir do e-mail da sua conta (ou do e-mail que você usou para confirmar presença) e diga qual direito quer exercer. Se precisarmos confirmar sua identidade, pedimos só o necessário.",
    lgpdAnpd:
      "Se achar que não resolvemos o seu pedido, você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).",
    seeAlso: "Leia também a",
    privacyPolicy: "Política de Privacidade",
    and: "e os",
    terms: "Termos de Uso",
  },
  en: {
    breadcrumbHome: "Home",
    breadcrumbHere: "Help & contact",
    title: "Talk to us.",
    lede: "Question about a plan, a ticket or your data? Send us an email. A person on the team reads every message.",
    supportLabel: "Support",
    supportFor: "RSVPs, tickets, refunds and your account.",
    supportTime: "Replies within 2 business days",
    privacyLabel: "Privacy & LGPD",
    privacyFor: "Festita's data protection officer. Requests about your personal data.",
    privacyTime: "Replies within 15 days",
    reportLead:
      "Something wrong with an event, message or profile? Report it right in the app, from the actions menu. We review every report within 24 hours.",
    reportLink: "How to report",
    faqTitle: "Quick answers",
    lgpdTitle: "Your data, your rights",
    lgpdIntro: (email) => (
      <>
        Festita's data protection officer (the encarregado under Brazil's LGPD) is reachable at{" "}
        <MailLink email={email} />. That's where you exercise your rights under the General Data
        Protection Law (Law 13,709/2018).
      </>
    ),
    rightsLead: "At any time, you can:",
    rights: [
      "confirm whether we process your data and get a copy;",
      "correct incomplete, inaccurate or outdated data;",
      "ask us to anonymize, block or delete unnecessary or excessive data;",
      "move your data to another service;",
      "delete data we process based on your consent;",
      "find out who we share your data with;",
      "withdraw consent and learn what happens if you don't give it.",
    ],
    lgpdHow:
      "Write from your account email (or the email you used to RSVP) and tell us which right you want to exercise. If we need to confirm it's you, we only ask for what's necessary.",
    lgpdAnpd:
      "If you think we didn't resolve your request, you can also file a complaint with Brazil's National Data Protection Authority (ANPD).",
    seeAlso: "See also the",
    privacyPolicy: "Privacy Policy",
    and: "and the",
    terms: "Terms of Use",
  },
};

function MailLink({ email, className }: { email: string; className?: string }) {
  return (
    <a
      href={`mailto:${email}`}
      onClick={() => track("support_contact_clicked", { channel: "email" })}
      className={
        className ??
        "font-semibold text-[var(--primary)] underline-offset-2 hover:underline focus-visible:underline"
      }
    >
      {email}
    </a>
  );
}

function ChannelStub({
  icon: Icon,
  label,
  email,
  purpose,
  responseTime,
}: {
  icon: typeof Mail;
  label: string;
  email: string;
  purpose: string;
  responseTime: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 p-5 sm:p-7">
      <p className="flex items-center gap-2 text-sm font-bold text-[var(--foreground)]">
        <Icon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
        {label}
      </p>
      <MailLink
        email={email}
        className="break-all font-display text-[22px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--foreground)] decoration-[var(--primary)] decoration-2 underline-offset-4 hover:underline focus-visible:underline sm:text-[26px]"
      />
      <p className="text-sm leading-relaxed text-[var(--muted-foreground)]">{purpose}</p>
      <p className="mt-auto inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--going-tint)] px-3 py-1 text-xs font-semibold text-[var(--going)]">
        {responseTime}
      </p>
    </div>
  );
}

function ContactPage() {
  const emails: ContactEmails = Route.useLoaderData();
  const { locale } = useFestitaLocale();
  const copy = COPY[locale] ?? COPY["pt-BR"];
  const faq = buildContactFaq(emails, locale);

  return (
    <div className="bg-[var(--background)]">
      <section className="festita-stage">
        <div className="mx-auto w-full max-w-[860px] px-4 pb-20 pt-8 sm:px-6 lg:pb-24 lg:pt-12">
          <nav aria-label={locale === "en" ? "You are here" : "Você está em"} className="text-sm text-[var(--stage-muted)]">
            <ol className="flex items-center gap-2">
              <li>
                <Link to="/" className="hover:text-white">
                  {copy.breadcrumbHome}
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li aria-current="page" className="font-semibold text-white">
                {copy.breadcrumbHere}
              </li>
            </ol>
          </nav>
          <h1 className="mt-6 text-balance font-display text-[40px] font-extrabold leading-[1.02] tracking-[-0.03em] text-[var(--stage-foreground)] sm:text-[56px]">
            {copy.title}
          </h1>
          <p className="mt-4 max-w-[52ch] text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
            {copy.lede}
          </p>
        </div>
      </section>

      <div className="mx-auto w-full max-w-[860px] px-4 sm:px-6">
        {/* Two stubs of one ticket: general help and the data-protection officer. */}
        <div className="festita-ticket relative -mt-12 flex flex-col sm:flex-row">
          <ChannelStub
            icon={Mail}
            label={copy.supportLabel}
            email={emails.support}
            purpose={copy.supportFor}
            responseTime={copy.supportTime}
          />
          <div aria-hidden="true" className="relative flex items-center sm:flex-col">
            <div className="-ml-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)] sm:-mt-2.5 sm:ml-0" />
            <div className="festita-perforation flex-1 sm:hidden" />
            <div className="festita-perforation-v hidden flex-1 sm:block" />
            <div className="-mr-2.5 h-5 w-5 shrink-0 rounded-full border border-[var(--border)] bg-[var(--background)] sm:-mb-2.5 sm:mr-0" />
          </div>
          <ChannelStub
            icon={ShieldCheck}
            label={copy.privacyLabel}
            email={emails.privacy}
            purpose={copy.privacyFor}
            responseTime={copy.privacyTime}
          />
        </div>

        <p className="mt-6 flex items-start gap-2.5 text-sm leading-relaxed text-[var(--muted-foreground)]">
          <Sparkle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 fill-[var(--accent)] text-[var(--accent)]"
          />
          <span>
            {copy.reportLead}{" "}
            <a
              href="#denunciar"
              onClick={() => {
                track("support_contact_clicked", { channel: "report" });
                const item = document.getElementById("denunciar");
                if (item instanceof HTMLDetailsElement) item.open = true;
              }}
              className="whitespace-nowrap font-semibold text-[var(--primary)] underline-offset-2 hover:underline focus-visible:underline"
            >
              {copy.reportLink}
            </a>
          </span>
        </p>

        <section aria-labelledby="faq-heading" className="py-14 lg:py-16">
          <h2
            id="faq-heading"
            className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[var(--foreground)] sm:text-3xl"
          >
            {copy.faqTitle}
          </h2>
          <div className="mt-6 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {faq.map((item) => (
              <details
                key={item.id}
                id={item.id}
                className="group scroll-mt-24"
                onToggle={(e) => {
                  if (e.currentTarget.open) track("support_contact_clicked", { channel: "faq" });
                }}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-display text-base font-bold text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:text-lg [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border)] text-[var(--muted-foreground)] transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="max-w-[68ch] pb-6 text-base leading-relaxed text-[var(--muted-foreground)]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section aria-labelledby="lgpd-heading" id="lgpd" className="scroll-mt-24 pb-16 lg:pb-20">
          <h2
            id="lgpd-heading"
            className="font-display text-2xl font-extrabold tracking-[-0.03em] text-[var(--foreground)] sm:text-3xl"
          >
            {copy.lgpdTitle}
          </h2>
          <div className="mt-4 max-w-[68ch] space-y-4 text-base leading-relaxed text-[var(--muted-foreground)]">
            <p>{copy.lgpdIntro(emails.privacy)}</p>
            <p>{copy.rightsLead}</p>
            <ul className="list-disc space-y-1.5 pl-5 marker:text-[var(--primary)]">
              {copy.rights.map((right) => (
                <li key={right}>{right}</li>
              ))}
            </ul>
            <p>{copy.lgpdHow}</p>
            <p>{copy.lgpdAnpd}</p>
          </div>
          <p className="mt-8 text-sm text-[var(--muted-foreground)]">
            {copy.seeAlso}{" "}
            <Link to="/privacidade" className="font-semibold text-[var(--primary)] hover:underline">
              {copy.privacyPolicy}
            </Link>{" "}
            {copy.and}{" "}
            <Link to="/termos" className="font-semibold text-[var(--primary)] hover:underline">
              {copy.terms}
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
