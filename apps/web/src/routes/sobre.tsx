import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarSync, Compass, ListChecks, Lock, Plus, Zap } from "lucide-react";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildOrganizationJsonLd,
  buildSeoHead,
} from "@/lib/seo";
import { Button } from "@/components/ui/button";

const TITLE = "Sobre o Festita — planos reais, fora do grupo de WhatsApp";
const DESCRIPTION =
  "O Festita é a casa dos planos de verdade: página de evento em 30 segundos, confirmação de presença em dois toques, endereço protegido, lista do que levar e mapa ao vivo da sua cidade.";

const FAQ: Array<{ question: string; answer: string }> = [
  {
    question: "O que é o Festita?",
    answer:
      "O Festita é uma plataforma social de eventos locais. Quem organiza cria uma página de evento com mapa, lista do que levar e controle de privacidade em cerca de 30 segundos e compartilha um único link. Quem recebe confirma presença em dois toques e descobre o que mais está rolando por perto no mapa ao vivo.",
  },
  {
    question: "Preciso criar conta para confirmar presença?",
    answer:
      "Não. Convidados podem responder “Eu vou” a partir do link do evento informando apenas um e-mail, sem tela de cadastro na frente da porta. Criar uma conta é opcional e libera recursos como círculos de amigos e o calendário pessoal.",
  },
  {
    question: "Como funciona a privacidade do endereço?",
    answer:
      "Quem organiza pode esconder o endereço completo. Até a confirmação de presença, o evento mostra só o bairro e uma localização aproximada no mapa; o endereço exato é revelado apenas para quem confirmou.",
  },
  {
    question: "Como funciona a lista do que levar?",
    answer:
      "A pessoa que organiza cria itens (gelo, copos, sobremesa) e cada convidado pode reivindicar um. Assim ninguém leva batata frita em dobro enquanto ninguém lembra do gelo.",
  },
  {
    question: "Como sincronizo os eventos com o Google ou Apple Calendar?",
    answer:
      "Cada pessoa com conta tem um feed de calendário pessoal por webcal://. Ao assinar uma vez no Google Calendar ou no Calendário da Apple, os eventos que você confirmou aparecem e se atualizam sozinhos, inclusive quando o horário muda.",
  },
  {
    question: "Como encontro eventos perto de mim?",
    answer:
      "No mapa ao vivo do Festita você filtra por categoria e por dia (hoje, amanhã, fim de semana), vê a distância até cada evento e quem já confirmou. Usar a sua localização é opcional: sem ela, mostramos os eventos mais populares.",
  },
  {
    question: "O Festita é gratuito?",
    answer:
      "Criar eventos, confirmar presença e descobrir eventos é gratuito. Quem organiza pode, se quiser, impulsionar um evento para ele aparecer em destaque; eventos impulsionados são sempre identificados como tal.",
  },
];

export const Route = createFileRoute("/sobre")({
  head: () =>
    buildSeoHead({
      title: TITLE,
      description: DESCRIPTION,
      path: "/sobre",
      jsonLd: [
        buildOrganizationJsonLd(),
        buildBreadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Sobre", path: "/sobre" },
        ]),
        buildFaqJsonLd(FAQ),
      ],
    }),
  component: AboutPage,
});

const CONTAINER = "mx-auto w-full max-w-[1100px] px-4 sm:px-6";

const PILLARS = [
  {
    icon: Zap,
    title: "Presença em dois toques",
    body: "Convidados dizem “Eu vou”, “Talvez” ou “Não posso” direto do link, sem tela de cadastro. Quem organiza vê a contagem real e a lista de espera quando a capacidade enche.",
  },
  {
    icon: Lock,
    title: "Endereço só para quem vai",
    body: "Festa em casa não é ponto turístico. Você escolhe esconder o endereço e ele aparece apenas depois da confirmação; antes disso, só bairro e mapa aproximado.",
  },
  {
    icon: ListChecks,
    title: "Lista do que levar",
    body: "Itens claimáveis por convidado: gelo, copos, sobremesa. Cada coisa tem dono, e ninguém descobre na hora que faltou bebida.",
  },
  {
    icon: Compass,
    title: "Mapa ao vivo da cidade",
    body: "Descubra eventos abertos por bairro, categoria e horário, com a distância até você e quem já vai. Para ver o que tem hoje, é só abrir.",
  },
  {
    icon: CalendarSync,
    title: "Calendário sempre em dia",
    body: "Um feed webcal:// pessoal mantém o Google e o Apple Calendar atualizados com os planos que você confirmou, sem exportar nada na mão.",
  },
] as const;

function AboutPage() {
  return (
    <div className="bg-[var(--background)]">
      <section className="festita-stage">
        <div className={`${CONTAINER} pb-14 pt-8 lg:pb-20 lg:pt-12`}>
          <nav aria-label="Você está em" className="text-sm text-[var(--stage-muted)]">
            <ol className="flex items-center gap-2">
              <li>
                <Link to="/" className="hover:text-white">
                  Início
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li aria-current="page" className="font-semibold text-white">
                Sobre
              </li>
            </ol>
          </nav>
          <h1 className="mt-6 max-w-3xl text-balance font-display text-[36px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[48px] lg:text-[56px]">
            Planos reais, fora do grupo de WhatsApp
          </h1>
          <p className="mt-5 max-w-[62ch] text-pretty text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
            O Festita é a casa dos planos de verdade. Um jantar de aniversário, uma corrida de
            domingo, um show no terraço: tudo numa página só, com mapa, horário, quem vai e o que
            cada pessoa leva.
          </p>
        </div>
      </section>

      <section className={`${CONTAINER} py-14 lg:py-20`}>
        <h2 className="font-display text-3xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-4xl">
          Por que o Festita existe
        </h2>
        <div className="mt-5 max-w-[68ch] space-y-4 text-base leading-relaxed text-[var(--muted-foreground)]">
          <p>
            Organizar um encontro simples costuma virar mais um grupo de WhatsApp: o endereço some
            debaixo de 120 mensagens, ninguém sabe quantas pessoas vêm e três levam salgadinho
            enquanto ninguém lembra do gelo.
          </p>
          <p>
            Criamos o Festita para dar a esses planos um lugar claro. Quem organiza cria o evento em
            cerca de 30 segundos e manda um único link. Quem recebe confirma sem burocracia e ainda
            descobre o que mais está acontecendo na vizinhança.
          </p>
          <p>
            Não somos um feed que disputa a sua atenção nem um marketplace de ingressos cheio de
            taxas. Cada tela existe para você decidir aonde ir, confirmar e guardar o celular.
          </p>
        </div>
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} py-14 lg:py-20`}>
          <h2 className="font-display text-3xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-4xl">
            Como funciona
          </h2>
          <ul className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2">
            {PILLARS.map(({ icon: Icon, title, body }) => (
              <li
                key={title}
                className="rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-[var(--shadow-card)]"
              >
                <Icon className="h-5 w-5 text-[var(--primary)]" aria-hidden="true" />
                <h3 className="mt-3 font-display text-xl font-bold text-[var(--foreground)]">
                  {title}
                </h3>
                <p className="mt-2 text-base leading-relaxed text-[var(--muted-foreground)]">
                  {body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} py-14 lg:py-20`}>
          <h2 className="font-display text-3xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-4xl">
            Perguntas frequentes
          </h2>
          <dl className="mt-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {FAQ.map((item) => (
              <div key={item.question} className="py-6">
                <dt className="font-display text-lg font-bold text-[var(--foreground)]">
                  {item.question}
                </dt>
                <dd className="mt-2 max-w-[68ch] text-base leading-relaxed text-[var(--muted-foreground)]">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 text-sm text-[var(--muted-foreground)]">
            Veja também a{" "}
            <Link to="/privacidade" className="font-semibold text-[var(--primary)] hover:underline">
              Política de Privacidade
            </Link>{" "}
            e os{" "}
            <Link to="/termos" className="font-semibold text-[var(--primary)] hover:underline">
              Termos de Uso
            </Link>
            . Ficou alguma dúvida?{" "}
            <Link to="/contato" className="font-semibold text-[var(--primary)] hover:underline">
              Fale com a gente
            </Link>
            .
          </p>
        </div>
      </section>

      <section className={`${CONTAINER} pb-16 lg:pb-24`}>
        <div className="festita-stage flex flex-col gap-6 rounded-[24px] px-6 py-10 sm:px-10 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="max-w-md font-display text-3xl font-extrabold tracking-tight text-white">
            Um link. Todo mundo na sala.
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-12 px-6">
              <Link to="/create">
                <Plus className="h-4 w-4" />
                Criar evento
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 border-white/22 bg-white/8 px-6 text-white hover:bg-white/16 hover:text-white"
            >
              <Link to="/eventos">
                <Compass className="h-4 w-4" />
                Ver eventos
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
