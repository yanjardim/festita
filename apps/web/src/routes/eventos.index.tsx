import { createFileRoute, Link } from "@tanstack/react-router";
import { Compass, MapPin, Plus } from "lucide-react";
import type { EventCardDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { buildBreadcrumbJsonLd, buildItemListJsonLd, buildSeoHead } from "@/lib/seo";
import { SEO_CATEGORIES, SEO_CITIES, SEO_TIME_SLUGS } from "@/lib/seo-catalog";
import { EventCard } from "@/components/EventCard";
import { Button } from "@/components/ui/button";

const TITLE = "Eventos abertos perto de você por cidade e categoria — Festita";
const DESCRIPTION =
  "Veja os eventos abertos que estão rolando hoje, amanhã e no fim de semana em São Paulo, Rio, BH, Curitiba e mais. Filtre por categoria e confirme presença em dois toques.";

export const Route = createFileRoute("/eventos/")({
  loader: async () => {
    try {
      const res = await getApiClient().discoverEvents({
        time: "all",
        sort: "popular",
        limit: 18,
      });
      return { events: res.events };
    } catch {
      return { events: [] as EventCardDto[] };
    }
  },
  head: ({ loaderData }) => {
    const events = loaderData?.events ?? [];
    return buildSeoHead({
      title: TITLE,
      description: DESCRIPTION,
      path: "/eventos",
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Eventos", path: "/eventos" },
        ]),
        buildItemListJsonLd("Próximos eventos abertos no Festita", events),
      ],
    });
  },
  component: EventosHubPage,
});

const CONTAINER = "mx-auto w-full max-w-[1440px] px-4 sm:px-6";
const SECTION_Y = "py-14 lg:py-20";
const PILL =
  "inline-flex h-9 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

function EventosHubPage() {
  const { events } = Route.useLoaderData();

  return (
    <div className="bg-[var(--background)]">
      <section className="festita-stage">
        <div className={`${CONTAINER} pb-12 pt-8 lg:pb-16 lg:pt-12`}>
          <nav aria-label="Você está em" className="text-sm text-[var(--stage-muted)]">
            <ol className="flex items-center gap-2">
              <li>
                <Link to="/" className="hover:text-white">
                  Início
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li aria-current="page" className="font-semibold text-white">
                Eventos
              </li>
            </ol>
          </nav>

          <h1 className="mt-6 max-w-3xl text-balance font-display text-[36px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[48px] lg:text-[56px]">
            Eventos abertos perto de você
          </h1>
          <p className="mt-5 max-w-[60ch] text-pretty text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
            Shows, corridas, jantares, meetups e festas de gente de verdade. Escolha a cidade, a
            categoria ou o dia, veja quem já vai e entre em dois toques. Planos reais, fora do
            grupo de WhatsApp.
          </p>

          <ul className="mt-8 flex flex-wrap gap-2" aria-label="Quando">
            {SEO_TIME_SLUGS.map((time) => (
              <li key={time.slug}>
                <Link
                  to="/eventos/$segment"
                  params={{ segment: time.slug }}
                  className="inline-flex h-10 items-center rounded-full border border-white/22 bg-white/8 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/16 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {time.labelPt}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={`${CONTAINER} ${SECTION_Y}`}>
        <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl">
          Eventos por cidade
        </h2>
        <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-[var(--muted-foreground)]">
          Escolha a sua cidade e veja o que está na agenda: hoje, no fim de semana ou em qualquer
          categoria.
        </p>
        <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SEO_CITIES.map((city) => (
            <li key={city.slug}>
              <Link
                to="/eventos/$segment"
                params={{ segment: city.slug }}
                className="group flex h-full flex-col rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-5 shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--primary)]">
                  <MapPin className="h-3.5 w-3.5" />
                  {city.state}
                </span>
                <span className="mt-2 font-display text-xl font-bold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                  Eventos em {city.name}
                </span>
                <span className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--muted-foreground)]">
                  {city.descriptionPt}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} ${SECTION_Y}`}>
          <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl">
            Eventos por categoria
          </h2>
          <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-[var(--muted-foreground)]">
            Do show intimista ao meetup de tecnologia: encontre o tipo de plano que combina com o seu
            dia.
          </p>
          <ul className="mt-8 flex flex-wrap gap-2">
            {SEO_CATEGORIES.map((cat) => (
              <li key={cat.slug}>
                <Link to="/eventos/$segment" params={{ segment: cat.slug }} className={PILL}>
                  {cat.labelPt}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} ${SECTION_Y}`}>
          <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl">
            Em alta no Festita
          </h2>
          <p className="mt-3 max-w-[60ch] text-base leading-relaxed text-[var(--muted-foreground)]">
            Os eventos abertos com mais gente confirmada agora.
          </p>

          {events.length > 0 ? (
            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {events.map((evt) => (
                <EventCard key={evt.id} event={evt} />
              ))}
            </div>
          ) : (
            <div className="mt-8 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-10 text-center">
              <p className="font-display text-xl font-bold text-[var(--foreground)]">
                Ainda não tem evento aberto por aqui
              </p>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                Que tal começar o rolê? Crie o primeiro em menos de um minuto.
              </p>
            </div>
          )}
        </div>
      </section>

      <section className={`${CONTAINER} pb-16 lg:pb-24`}>
        <div className="festita-stage flex flex-col gap-8 rounded-[24px] px-6 py-10 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:px-12 lg:py-12">
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Prefere ver no mapa?
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--stage-muted)]">
              Abra o mapa ao vivo e veja o que acontece na sua vizinhança, ou monte o seu próprio
              plano: um link, todo mundo na mesma sala.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-12 px-6">
              <Link to="/discover">
                <Compass className="h-4 w-4" />
                Abrir o mapa
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 border-white/22 bg-white/8 px-6 text-white hover:bg-white/16 hover:text-white"
            >
              <Link to="/create">
                <Plus className="h-4 w-4" />
                Criar evento
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
