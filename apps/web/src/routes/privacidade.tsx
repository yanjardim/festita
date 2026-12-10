import type * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { getContactEmails, type ContactEmails } from "@/lib/contact";
import { buildBreadcrumbJsonLd, buildSeoHead } from "@/lib/seo";

const TITLE = "Política de Privacidade — Festita";
const DESCRIPTION =
  "Como o Festita protege seus dados: endereço revelado só após a confirmação de presença, e-mail de convidados, localização opcional, cookies e seus direitos pela LGPD.";
const UPDATED = "8 de dezembro de 2026";

export const Route = createFileRoute("/privacidade")({
  loader: () => getContactEmails(),
  head: () =>
    buildSeoHead({
      title: TITLE,
      description: DESCRIPTION,
      path: "/privacidade",
      jsonLd: buildBreadcrumbJsonLd([
        { name: "Início", path: "/" },
        { name: "Privacidade", path: "/privacidade" },
      ]),
    }),
  component: PrivacyPage,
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
    id: "resumo",
    title: "O essencial, sem rodeio",
    body: [
      "O Festita existe para juntar gente em planos reais. Para isso precisamos de poucos dados, e tratamos cada um com cuidado: coletamos o necessário para o evento acontecer, não vendemos seus dados e o endereço exato de um evento protegido só aparece para quem confirmou presença.",
    ],
  },
  {
    id: "dados",
    title: "Quais dados coletamos",
    body: [
      "Conta: nome de exibição, identificador de perfil, e-mail, foto e bio opcionais, e a cidade de casa que você escolher.",
      "Eventos: o que você cria (título, descrição, horário, local, capacidade, lista do que levar) e suas respostas de presença (“Eu vou”, “Talvez”, “Não posso”).",
      "Uso: interações como visualizar, abrir e filtrar eventos, que usamos para ordenar a descoberta e mostrar o que combina com você.",
    ],
  },
  {
    id: "endereco",
    title: "Endereço revelado só após a confirmação",
    body: [
      "Quem organiza pode esconder o endereço completo do evento. Enquanto estiver protegido, mostramos apenas o bairro e uma localização aproximada no mapa, e o endereço exato fica reservado a quem confirmou presença.",
      "O endereço protegido não aparece em páginas públicas, em resultados de busca nem nos dados estruturados que enviamos a mecanismos de busca.",
    ],
  },
  {
    id: "convidados",
    title: "Confirmação de presença como convidado",
    body: [
      "Você pode confirmar presença sem criar conta, informando um e-mail. Usamos esse e-mail para registrar a sua resposta, enviar atualizações sobre aquele evento e permitir que você a altere depois.",
      "Quem organiza vê o nome ou o e-mail informado apenas dos convidados do próprio evento. Não usamos o e-mail de convidados para publicidade.",
    ],
  },
  {
    id: "localizacao",
    title: "Localização (opcional)",
    body: [
      "Se você permitir, usamos a localização do aparelho para mostrar eventos próximos e a distância até cada um. Sem permissão, usamos a cidade de casa do seu perfil ou uma estimativa aproximada, e a descoberta continua funcionando.",
      "Você pode revogar a permissão a qualquer momento nas configurações do navegador ou do celular.",
    ],
  },
  {
    id: "cookies",
    title: "Cookies e armazenamento local",
    body: [
      "Usamos apenas o necessário para o Festita funcionar: sessão (manter você conectado), tema (claro ou escuro) e idioma. Não usamos cookies de publicidade de terceiros.",
    ],
  },
  {
    id: "estatisticas",
    title: "Estatísticas de uso, sem rastreadores",
    body: [
      "Medimos o uso do Festita com estatísticas próprias, sem cookies e sem rastreadores de publicidade. Cada visita é contada com um código anônimo que muda todos os dias e não identifica você. Nenhum nome, e-mail ou IP fica guardado junto com essas estatísticas, e respeitamos os sinais Do Not Track e Global Privacy Control do seu navegador.",
    ],
  },
  {
    id: "compartilhamento",
    title: "Com quem compartilhamos",
    body: [
      "Não vendemos dados pessoais. Compartilhamos o mínimo com provedores que operam o serviço (hospedagem, envio de e-mails e mapas) sob obrigação de confidencialidade, e quando a lei exigir.",
      "Eventos públicos, o nome de exibição de quem organiza e as contagens de presença são visíveis para qualquer pessoa. Eventos privados só aparecem para quem recebe o link ou o convite.",
    ],
  },
  {
    id: "lgpd",
    title: "Seus direitos (LGPD)",
    body: [
      "Pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018) você pode, a qualquer momento: confirmar que tratamos seus dados, acessá-los, corrigi-los, pedir a anonimização, o bloqueio ou a eliminação de dados desnecessários, solicitar a portabilidade, saber com quem compartilhamos e revogar consentimentos.",
      "Parte disso você resolve direto no perfil, editando ou excluindo suas informações.",
      <>
        Para os demais pedidos, escreva para o encarregado de dados do Festita em{" "}
        <Mail email={emails.privacy} />, a partir do e-mail da sua conta ou do e-mail que você usou
        para confirmar presença. Respondemos em até 15 dias. Se achar que não resolvemos, você também
        pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).
      </>,
    ],
  },
  {
    id: "encarregado",
    title: "Encarregado de dados e contato",
    body: [
      <>
        O encarregado pelo tratamento de dados pessoais do Festita (DPO) atende pelo e-mail{" "}
        <Mail email={emails.privacy} />. Para dúvidas sobre o app, presença, ingressos ou a sua conta,
        escreva para <Mail email={emails.support} />. Todos os canais e as respostas mais rápidas
        estão em <ContactPageLink />.
      </>,
    ],
  },
  {
    id: "retencao",
    title: "Por quanto tempo guardamos",
    body: [
      "Mantemos os dados enquanto a conta existir ou enquanto forem necessários para o evento e para obrigações legais. Ao excluir a conta, removemos ou anonimizamos seus dados pessoais, salvo o que a lei nos obrigar a manter.",
    ],
  },
  {
    id: "excluir-conta",
    title: "Como excluir sua conta",
    body: [
      "Você mesmo exclui a conta, a qualquer momento, no seu perfil (na web ou no app): em “Excluir conta”, confirme com a sua senha. A exclusão é imediata e não pode ser desfeita.",
      "O que apagamos: nome, identificador de perfil, e-mail, foto, bio, cidade e localização de casa, interesses, histórico de uso, amizades e círculos, notificações, sessões e cartões salvos (que também são removidos do provedor de pagamento).",
      "O que acontece com o resto: os eventos futuros que você organiza são cancelados e os convidados são avisados; suas presenças em eventos futuros são liberadas e a lista de espera anda normalmente. Mensagens, comentários e posts que você escreveu continuam na conversa, mas passam a aparecer como de um “Usuário excluído”, sem nenhum dado seu.",
      "O que guardamos: registros de pedidos e pagamentos, sem identificação pessoal, pelo prazo exigido pela legislação fiscal e contábil.",
      "Antes de excluir, você precisa transferir ou arquivar as comunidades de que é dono, cancelar os eventos pagos futuros que já venderam ingressos (os compradores são reembolsados) e resolver ingressos que você comprou para eventos futuros (pedindo reembolso ou esperando o evento passar).",
    ],
  },
  {
    id: "mudancas",
    title: "Mudanças nesta política",
    body: [
      "Se mudarmos algo relevante, avisamos no aplicativo e atualizamos a data abaixo. Dúvidas? Veja também os Termos de Uso.",
    ],
  },
  ];
}

function PrivacyPage() {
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
                Privacidade
              </li>
            </ol>
          </nav>
          <h1 className="mt-6 text-balance font-display text-[36px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[48px]">
            Política de Privacidade
          </h1>
          <p className="mt-4 text-sm text-[var(--stage-muted)]">Atualizada em {UPDATED}</p>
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
          Veja também os{" "}
          <Link to="/termos" className="font-semibold text-[var(--primary)] hover:underline">
            Termos de Uso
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
