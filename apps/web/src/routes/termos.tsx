import type * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { getContactEmails, type ContactEmails } from "@/lib/contact";
import { buildBreadcrumbJsonLd, buildSeoHead } from "@/lib/seo";

const TITLE = "Termos de Uso — Festita";
const DESCRIPTION =
  "Regras simples para quem organiza e para quem participa: tolerância zero com conteúdo ofensivo e abuso, denúncias revisadas em 24 horas, bloqueio, cancelamentos e eventos impulsionados no Festita.";
const UPDATED = "8 de dezembro de 2026";

export const Route = createFileRoute("/termos")({
  head: () =>
    buildSeoHead({
      title: TITLE,
      description: DESCRIPTION,
      path: "/termos",
      jsonLd: buildBreadcrumbJsonLd([
        { name: "Início", path: "/" },
        { name: "Termos", path: "/termos" },
      ]),
    }),
  loader: () => getContactEmails(),
  component: TermsPage,
});


function Mail({ email }: { email: string }) {
  return (
    <a href={`mailto:${email}`} className="font-semibold text-[var(--primary)] hover:underline">
      {email}
    </a>
  );
}

function ContactPageLink() {
  return (
    <Link to="/contato" className="font-semibold text-[var(--primary)] hover:underline">
      Ajuda e contato
    </Link>
  );
}

function buildSections(
  emails: ContactEmails,
): Array<{ id: string; title: string; body: React.ReactNode[] }> {
  return [
  {
    id: "aceite",
    title: "Ao usar o Festita, você concorda com isto",
    body: [
      "O Festita é uma plataforma para criar, descobrir e confirmar presença em eventos presenciais. Ao acessar ou usar o serviço você aceita estes Termos e a nossa Política de Privacidade. Se não concordar, não use o Festita.",
      "Para criar uma conta é preciso ter 18 anos ou mais. Pessoas menores de idade só devem participar de eventos com autorização de quem for responsável.",
    ],
  },
  {
    id: "conta",
    title: "Sua conta",
    body: [
      "Você é responsável por manter seus dados corretos e sua senha em segurança, e pelo que acontece na sua conta. Confirmar presença como convidado não exige conta, mas algumas funções, como criar eventos, exigem.",
    ],
  },
  {
    id: "anfitrioes",
    title: "Para quem organiza",
    body: [
      "Ao publicar um evento você garante que as informações são verdadeiras e atuais: data, horário, local, capacidade e o que mais for relevante. Mudou algo importante? Atualize a página para avisar quem confirmou.",
      "Você é responsável pelo seu evento: a segurança do local, as licenças e autorizações necessárias e o cumprimento da lei. O Festita é uma ferramenta de organização e divulgação; não organizamos nem supervisionamos os eventos.",
      "Se escolher proteger o endereço, use essa opção com bom senso e compartilhe o local exato apenas com quem confirmou presença.",
    ],
  },
  {
    id: "convidados",
    title: "Para quem participa",
    body: [
      "Confirmar presença é um compromisso com o grupo: se não puder ir, atualize sua resposta para liberar a vaga, principalmente quando houver lista de espera.",
      "Quem participa é responsável por seu comportamento e por seus pertences. Respeite o espaço, as regras de quem organiza e as outras pessoas.",
    ],
  },
  {
    id: "comunidade",
    title: "Tolerância zero com conteúdo ofensivo e abuso",
    body: [
      "O Festita não tolera conteúdo ofensivo nem pessoas abusivas. Isso vale para tudo o que você publica: eventos, mensagens no chat e no mural de um evento, posts, respostas e enquetes em comunidades, comunidades e o seu perfil.",
      "Não é permitido publicar conteúdo ou eventos que sejam ilegais, fraudulentos ou enganosos; que promovam violência, discriminação, assédio ou ódio; que tenham nudez ou conteúdo sexual; que se passem por outra pessoa ou marca; que exponham dados de terceiros sem permissão; ou que sejam spam.",
      "Quem descumprir estas regras pode ter o conteúdo removido, o evento ou a comunidade retirados do ar e a conta suspensa, sem aviso prévio. Também atendemos a ordens legais.",
    ],
  },
  {
    id: "denuncias",
    title: "Denúncias e bloqueio",
    body: [
      "Você pode denunciar qualquer evento, mensagem, comentário, comunidade, post, resposta ou perfil pelo menu de ações. A pessoa denunciada não fica sabendo quem fez a denúncia.",
      "A equipe do Festita revisa toda denúncia em até 24 horas. Quando há violação, removemos o conteúdo e, se for o caso, suspendemos a conta de quem publicou.",
      "Você também pode bloquear alguém. A partir daí você deixa de ver as mensagens, os comentários, os posts e as respostas dessa pessoa e de receber notificações dela; a amizade entre vocês termina e nenhum dos dois pode enviar ao outro pedidos de amizade ou convites. Os bloqueios ficam no seu perfil, onde você pode desfazê-los quando quiser.",
      "Em comunidades, moderadores e administradores também podem remover posts e banir membros, seguindo as regras de cada comunidade.",
    ],
  },
  {
    id: "cancelamentos",
    title: "Cancelamentos e alterações",
    body: [
      "Quem organiza pode alterar ou cancelar um evento. Nesse caso, a página passa a indicar o cancelamento ou a nova informação, e quem confirmou presença é avisado. Eventos gratuitos não geram cobrança. Fora dos ingressos vendidos pelo Festita, combinados financeiros entre quem organiza e quem participa ficam fora do Festita e sob responsabilidade das partes.",
    ],
  },
  {
    id: "ingressos",
    title: "Ingressos pagos",
    body: [
      "Quem organiza pode vender ingressos pelo Festita depois de cadastrar uma conta de recebimento no nosso provedor de pagamentos. O pagamento é feito por cartão (à vista ou parcelado, com juros do parcelamento pagos por quem compra) ou Pix, e o valor vai direto para quem organiza pelo provedor, já descontadas a taxa do Festita e a taxa de processamento. O Festita não guarda o dinheiro de quem organiza nem os dados completos do seu cartão.",
      "Cada evento pago mostra a sua política de reembolso antes da compra: sem reembolso, reembolso até 7 dias antes ou reembolso até 48 horas antes do evento. Dentro do prazo, cancelar o ingresso devolve 100% do valor pago. Se quem organiza cancelar ou excluir o evento, ou se o Festita remover o evento por violar estes Termos, todos os ingressos são reembolsados integralmente. Os reembolsos voltam pelo mesmo meio de pagamento, no prazo do provedor.",
      "Quem organiza é responsável por realizar o evento como anunciado. Em caso de problema com um ingresso, fale com a gente pela página de contato.",
    ],
  },
  {
    id: "impulsionamento",
    title: "Eventos impulsionados",
    body: [
      "Quem organiza pode impulsionar um evento para ele ter mais destaque na descoberta. Eventos impulsionados são sempre identificados como tal, seguem as mesmas diretrizes e não têm garantia de resultado, como número de visualizações ou de confirmações. Podemos recusar ou interromper um impulsionamento que descumpra estes Termos.",
    ],
  },
  {
    id: "propriedade",
    title: "Conteúdo e propriedade intelectual",
    body: [
      "O que você publica continua sendo seu. Ao publicar, você nos dá permissão para exibir esse conteúdo no Festita e em prévias de compartilhamento para divulgar o seu evento. A marca, o design e o software do Festita pertencem a nós.",
    ],
  },
  {
    id: "responsabilidade",
    title: "Limites de responsabilidade",
    body: [
      "Fazemos o possível para manter o serviço no ar e correto, mas ele é oferecido como está, sem garantia de funcionamento ininterrupto. Na extensão permitida pela lei, não nos responsabilizamos por danos decorrentes de eventos organizados por terceiros ou do comportamento de outras pessoas.",
    ],
  },
  {
    id: "mudancas",
    title: "Mudanças e lei aplicável",
    body: [
      "Podemos atualizar estes Termos; quando a mudança for relevante, avisamos no aplicativo. Continuar usando o Festita depois disso significa que você aceita a nova versão. Estes Termos seguem as leis do Brasil.",
    ],
  },
  {
    id: "contato",
    title: "Fale com a gente",
    body: [
      <>
        Dúvidas sobre estes Termos, um evento, um ingresso ou a sua conta? Escreva para{" "}
        <Mail email={emails.support} />. Pedidos sobre seus dados pessoais vão para o encarregado de
        dados, em <Mail email={emails.privacy} />. Todos os canais e as respostas mais rápidas estão
        em <ContactPageLink />.
      </>,
    ],
  },
  ];
}

function TermsPage() {
  const sections = buildSections(Route.useLoaderData());
  return (
    <div className="bg-[var(--background)]">
      <section className="festita-stage">
        <div className="mx-auto w-full max-w-[860px] px-4 pb-12 pt-8 sm:px-6 lg:pb-16 lg:pt-12">
          <nav aria-label="Você está em" className="text-sm text-[var(--stage-muted)]">
            <ol className="flex items-center gap-2">
              <li>
                <Link to="/" className="hover:text-white">
                  Início
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li aria-current="page" className="font-semibold text-white">
                Termos
              </li>
            </ol>
          </nav>
          <h1 className="mt-6 text-balance font-display text-[36px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[48px]">
            Termos de Uso
          </h1>
          <p className="mt-4 text-sm text-[var(--stage-muted)]">Atualizados em {UPDATED}</p>
        </div>
      </section>

      <article className="mx-auto w-full max-w-[860px] px-4 py-12 sm:px-6 lg:py-16">
        {sections.map((section) => (
          <section key={section.id} id={section.id} className="mb-10 scroll-mt-24">
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)]">
              {section.title}
            </h2>
            <div className="mt-3 space-y-3 text-base leading-relaxed text-[var(--muted-foreground)]">
              {section.body.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
        <p className="text-sm text-[var(--muted-foreground)]">
          Leia também a{" "}
          <Link to="/privacidade" className="font-semibold text-[var(--primary)] hover:underline">
            Política de Privacidade
          </Link>{" "}
          e a página{" "}
          <Link to="/sobre" className="font-semibold text-[var(--primary)] hover:underline">
            Sobre o Festita
          </Link>
          .
        </p>
      </article>
    </div>
  );
}
