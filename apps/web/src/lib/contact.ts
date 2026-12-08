import { buildBreadcrumbJsonLd, buildFaqJsonLd, buildSeoHead } from "@/lib/seo";

export const DEFAULT_SUPPORT_EMAIL = "suporte@festita.com";
export const DEFAULT_PRIVACY_EMAIL = "privacidade@festita.com";

export interface ContactEmails {
  /** General help: RSVPs, tickets, accounts, reports that need a person. */
  support: string;
  /** LGPD requests and the data-protection officer (encarregado). */
  privacy: string;
}

const EMAIL_PATTERN = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

function pickEmail(candidates: Array<string | undefined>, fallback: string): string {
  for (const raw of candidates) {
    const value = raw?.trim();
    if (value && EMAIL_PATTERN.test(value)) return value;
  }
  return fallback;
}

/**
 * Public contact addresses. The server reads PUBLIC_SUPPORT_EMAIL / PUBLIC_PRIVACY_EMAIL at runtime
 * (VITE_ variants as a fallback); the browser bundle gets the VITE_ values baked in at build time.
 * Pages read these in a route loader so the server-rendered value is what hydrates.
 */
export function getContactEmails(): ContactEmails {
  if (typeof window !== "undefined") {
    return {
      support: pickEmail(
        [import.meta.env.VITE_PUBLIC_SUPPORT_EMAIL as string | undefined],
        DEFAULT_SUPPORT_EMAIL,
      ),
      privacy: pickEmail(
        [import.meta.env.VITE_PUBLIC_PRIVACY_EMAIL as string | undefined],
        DEFAULT_PRIVACY_EMAIL,
      ),
    };
  }
  return {
    support: pickEmail(
      [process.env.PUBLIC_SUPPORT_EMAIL, process.env.VITE_PUBLIC_SUPPORT_EMAIL],
      DEFAULT_SUPPORT_EMAIL,
    ),
    privacy: pickEmail(
      [process.env.PUBLIC_PRIVACY_EMAIL, process.env.VITE_PUBLIC_PRIVACY_EMAIL],
      DEFAULT_PRIVACY_EMAIL,
    ),
  };
}

export type ContactLocale = "pt-BR" | "en";

export interface ContactFaqItem {
  id: string;
  question: string;
  answer: string;
}

/** The /contato FAQ. The same text feeds the page and its FAQPage JSON-LD. */
export function buildContactFaq(emails: ContactEmails, locale: ContactLocale = "pt-BR"): ContactFaqItem[] {
  if (locale === "en") {
    return [
      {
        id: "sem-conta",
        question: "Do I need an account to RSVP?",
        answer:
          "No. Open the event link, tap I'm going, Maybe or Can't go, and add your name and email. You only need an account to host plans, buy tickets and sync plans to your calendar.",
      },
      {
        id: "endereco",
        question: "Why can't I see the event address?",
        answer:
          "Hosts can keep the address private. Until you say you're going, the page shows the neighborhood and an approximate pin. Once you're in, the full address shows up on the event page.",
      },
      {
        id: "mudar-presenca",
        question: "How do I change or cancel my RSVP?",
        answer:
          "Open the event link again and pick another answer. If you replied as a guest, use the same email. Can't make it after all? Say so early: your spot goes to the next person on the waitlist.",
      },
      {
        id: "reembolso",
        question: "Can I get a refund on a paid ticket?",
        answer:
          "It depends on the policy the host picked, shown on the event page before you pay: no refunds, refunds up to 7 days before, or up to 48 hours before. Inside that window, cancel the ticket in My tickets and get 100% back on your original payment method. If the host cancels or deletes the event, everyone is refunded automatically.",
      },
      {
        id: "excluir-conta",
        question: "How do I delete my account?",
        answer: `On your profile, choose Delete my account and confirm with your password. It happens right away and can't be undone. Locked out? Email ${emails.privacy} from the address on the account.`,
      },
      {
        id: "denunciar",
        question: "How do I report someone or something?",
        answer: `Open the actions menu (the three dots) on the event, message, post, community or profile and choose Report. The person never finds out who reported them, and we review every report within 24 hours. You can block them from the same menu. For anything outside the app, email ${emails.support}.`,
      },
    ];
  }
  return [
    {
      id: "sem-conta",
      question: "Preciso de conta para confirmar presença?",
      answer:
        "Não. Abra o link do evento, toque em “Vou”, “Talvez” ou “Não vou” e informe seu nome e e-mail. A conta só é necessária para criar planos, comprar ingressos e sincronizar seus planos com o calendário.",
    },
    {
      id: "endereco",
      question: "Por que não vejo o endereço do evento?",
      answer:
        "Quem organiza pode proteger o endereço. Até você confirmar “Vou”, a página mostra só o bairro e um ponto aproximado no mapa. Confirmou? O endereço completo aparece na página do evento.",
    },
    {
      id: "mudar-presenca",
      question: "Como mudo ou cancelo minha presença?",
      answer:
        "Abra o link do evento de novo e escolha outra resposta. Se você respondeu como convidado, use o mesmo e-mail. Não vai mais? Avise cedo: sua vaga passa para a próxima pessoa da lista de espera.",
    },
    {
      id: "reembolso",
      question: "Ingresso pago tem reembolso?",
      answer:
        "Depende da política que quem organiza escolheu, mostrada na página do evento antes da compra: sem reembolso, reembolso até 7 dias antes ou até 48 horas antes do evento. Dentro do prazo, cancele o ingresso em “Meus ingressos” e receba 100% do valor de volta na forma de pagamento original. Se o evento for cancelado ou excluído, todo mundo é reembolsado automaticamente.",
    },
    {
      id: "excluir-conta",
      question: "Como excluo minha conta?",
      answer: `No seu perfil, toque em “Excluir minha conta” e confirme com a sua senha. A exclusão é imediata e não pode ser desfeita. Não consegue entrar? Escreva para ${emails.privacy} a partir do e-mail da conta.`,
    },
    {
      id: "denunciar",
      question: "Como denuncio alguém ou um conteúdo?",
      answer: `Abra o menu de ações (os três pontinhos) do evento, da mensagem, do post, da comunidade ou do perfil e escolha “Denunciar”. A pessoa não fica sabendo quem denunciou, e revisamos toda denúncia em até 24 horas. No mesmo menu você pode bloquear a pessoa. Para casos fora do app, escreva para ${emails.support}.`,
    },
  ];
}

export const CONTACT_TITLE = "Ajuda e contato — Festita";
export const CONTACT_DESCRIPTION =
  "Fale com o Festita por e-mail. Respostas rápidas sobre presença sem conta, endereço protegido, ingressos e reembolsos, exclusão de conta, denúncias e seus direitos pela LGPD.";

export function buildContactHead(emails: ContactEmails) {
  return buildSeoHead({
    title: CONTACT_TITLE,
    description: CONTACT_DESCRIPTION,
    path: "/contato",
    jsonLd: [
      buildBreadcrumbJsonLd([
        { name: "Início", path: "/" },
        { name: "Ajuda e contato", path: "/contato" },
      ]),
      buildFaqJsonLd(buildContactFaq(emails)),
    ],
  });
}
