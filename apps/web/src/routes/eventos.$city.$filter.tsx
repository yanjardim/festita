import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { Compass, Plus } from "lucide-react";
import type { DiscoveryQuery, EventCardDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { buildBreadcrumbJsonLd, buildItemListJsonLd, buildSeoHead } from "@/lib/seo";
import {
  SEO_CATEGORIES,
  SEO_TIME_SLUGS,
  findSeoCategory,
  findSeoCity,
  findSeoTimeSlug,
  type SeoCategoryEntry,
  type SeoCityEntry,
  type SeoTimeEntry,
} from "@/lib/seo-catalog";
import { EventCard } from "@/components/EventCard";
import { Button } from "@/components/ui/button";

interface ResolvedCombo {
  city: SeoCityEntry;
  category?: SeoCategoryEntry;
  time?: SeoTimeEntry;
}

function resolveCombo(citySlug: string, filterSlug: string): ResolvedCombo | null {
  const city = findSeoCity(citySlug);
  if (!city) return null;
  const category = findSeoCategory(filterSlug);
  if (category) return { city, category };
  const time = findSeoTimeSlug(filterSlug);
  if (time) return { city, time };
  return null;
}

const markNotFound = createIsomorphicFn()
  .server(() => {
    setResponseStatus(404);
  })
  .client(() => {});

function cityQuery(city: SeoCityEntry): Partial<DiscoveryQuery> {
  return {
    sort: "popular",
    limit: 24,
    lat: city.latitude,
    lng: city.longitude,
    north: city.bounds.north,
    south: city.bounds.south,
    east: city.bounds.east,
    west: city.bounds.west,
  };
}

function headingFor(combo: ResolvedCombo): { title: string; h1: string; crumb: string } {
  const { city, category, time } = combo;
  if (category) {
    return {
      title: `Eventos de ${category.labelPt} em ${city.name} — Festita`,
      h1: `Eventos de ${category.labelPt} em ${city.name}`,
      crumb: category.labelPt,
    };
  }
  const t = time as SeoTimeEntry;
  const title =
    t.slug === "fim-de-semana"
      ? `O que fazer em ${city.name} neste fim de semana — Festita`
      : t.slug === "hoje"
        ? `O que fazer em ${city.name} hoje à noite — Festita`
        : `Eventos em ${city.name} ${t.headlineSuffixPt} — Festita`;
  return {
    title,
    h1: `O que fazer em ${city.name} ${t.headlineSuffixPt}`,
    crumb: t.labelPt,
  };
}

function descriptionFor(combo: ResolvedCombo, count: number): string {
  const { city, category, time } = combo;
  const lead = category
    ? `Eventos de ${category.labelPt.toLowerCase()} em ${city.name} (${city.state})`
    : `Eventos em ${city.name} (${city.state}) ${time?.headlineSuffixPt}`;
  const tail =
    count > 0
      ? ` ${count} ${count === 1 ? "evento aberto" : "eventos abertos"} com quem já vai e confirmação de presença em dois toques.`
      : " Veja a agenda aberta da cidade e confirme presença em dois toques no Festita.";
  return `${lead}.${tail}`;
}

export const Route = createFileRoute("/eventos/$city/$filter")({
  loader: async ({ params }) => {
    const combo = resolveCombo(params.city, params.filter);
    if (!combo) {
      markNotFound();
      return { events: [] as EventCardDto[], nearby: [] as EventCardDto[] };
    }
    const client = getApiClient();
    const base = cityQuery(combo.city);
    let events: EventCardDto[] = [];
    try {
      const res = await client.discoverEvents(
        combo.category
          ? { ...base, time: "all", category: combo.category.category }
          : { ...base, time: combo.time!.time },
      );
      events = res.events;
    } catch {
      events = [];
    }
    // Empty combos stay out of the index, but we still show what is on in the city.
    let nearby: EventCardDto[] = [];
    if (events.length === 0) {
      try {
        nearby = (await client.discoverEvents({ ...base, time: "all", limit: 12 })).events;
      } catch {
        nearby = [];
      }
    }
    return { events, nearby };
  },
  head: ({ loaderData, params }) => {
    const combo = resolveCombo(params.city, params.filter);
    if (!combo) {
      return buildSeoHead({
        title: "Página não encontrada — Festita",
        description:
          "Não encontramos esta página de eventos. Veja todos os eventos abertos no Festita.",
        noindex: true,
        nofollow: true,
        omitCanonical: true,
      });
    }
    const events = loaderData?.events ?? [];
    const { title, h1, crumb } = headingFor(combo);
    const path = `/eventos/${combo.city.slug}/${params.filter}`;
    const cityPath = `/eventos/${combo.city.slug}`;
    return buildSeoHead({
      title,
      description: descriptionFor(combo, events.length),
      path,
      // Thin-content protection: never index empty city × filter pages.
      noindex: events.length === 0,
      nofollow: false,
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Eventos", path: "/eventos" },
          { name: combo.city.name, path: cityPath },
          { name: crumb, path },
        ]),
        buildItemListJsonLd(h1, events),
      ],
    });
  },
  component: CityFilterPage,
});

const CONTAINER = "mx-auto w-full max-w-[1440px] px-4 sm:px-6";
const PILL =
  "inline-flex h-9 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

function CityFilterPage() {
  const { city: citySlug, filter } = Route.useParams();
  const { events, nearby } = Route.useLoaderData();
  const combo = resolveCombo(citySlug, filter);

  if (!combo) return <ComboNotFound />;

  const { city, category, time } = combo;
  const { h1, crumb } = headingFor(combo);
  const empty = events.length === 0;

  return (
    <div className="bg-[var(--background)]">
      <section className="festita-stage">
        <div className={`${CONTAINER} pb-12 pt-8 lg:pb-16 lg:pt-12`}>
          <nav aria-label="Você está em" className="text-sm text-[var(--stage-muted)]">
            <ol className="flex flex-wrap items-center gap-2">
              <li>
                <Link to="/" className="hover:text-white">
                  Início
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li>
                <Link to="/eventos" className="hover:text-white">
                  Eventos
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li>
                <Link
                  to="/eventos/$segment"
                  params={{ segment: city.slug }}
                  className="hover:text-white"
                >
                  {city.name}
                </Link>
              </li>
              <li aria-hidden="true">›</li>
              <li aria-current="page" className="font-semibold text-white">
                {crumb}
              </li>
            </ol>
          </nav>

          <h1 className="mt-6 max-w-3xl text-balance font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[46px] lg:text-[54px]">
            {h1}
          </h1>
          <p className="mt-5 max-w-[62ch] text-pretty text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
            {category ? category.descriptionPt : time?.descriptionPt} {city.descriptionPt}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-12 px-6 text-sm">
              <Link
                to="/discover"
                search={{
                  place: city.name,
                  n: city.bounds.north,
                  s: city.bounds.south,
                  e: city.bounds.east,
                  w: city.bounds.west,
                  ...(category ? { category: category.category } : {}),
                  ...(time ? { time: time.time } : {}),
                }}
              >
                <Compass className="h-4 w-4" />
                Ver no mapa
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 border-white/22 bg-white/8 px-6 text-sm text-white hover:bg-white/16 hover:text-white"
            >
              <Link to="/create">
                <Plus className="h-4 w-4" />
                Criar evento
              </Link>
            </Button>
          </div>
        </div>
      </section>

      <section className={`${CONTAINER} py-12 lg:py-16`}>
        {empty ? (
          <>
            <div className="rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-10 text-center">
              <p className="font-display text-xl font-bold text-[var(--foreground)]">
                Nada na agenda por aqui — ainda
              </p>
              <p className="mx-auto mt-2 max-w-[52ch] text-sm leading-relaxed text-[var(--muted-foreground)]">
                Ninguém publicou{" "}
                {category
                  ? `um evento de ${category.labelPt.toLowerCase()}`
                  : `um evento ${time?.headlineSuffixPt ?? ""}`}{" "}
                em {city.name} ainda. Seja a primeira pessoa: crie o evento, mande o link e a galera
                confirma em dois toques.
              </p>
              <Button asChild className="mt-6 h-11 px-6">
                <Link to="/create">
                  <Plus className="h-4 w-4" />
                  Criar o primeiro evento
                </Link>
              </Button>
            </div>

            {nearby.length > 0 && (
              <div className="mt-12">
                <h2 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
                  Enquanto isso, em {city.name}
                </h2>
                <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {nearby.map((evt) => (
                    <EventCard key={evt.id} event={evt} />
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <h2 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
              {events.length} {events.length === 1 ? "evento" : "eventos"} em {city.name}
            </h2>
            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {events.map((evt) => (
                <EventCard key={evt.id} event={evt} />
              ))}
            </div>
          </>
        )}
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} space-y-10 py-12 lg:py-16`}>
          <LinkGroup title={`Quando em ${city.name}`}>
            {SEO_TIME_SLUGS.filter((t) => t.slug === "hoje" || t.slug === "fim-de-semana")
              .filter((t) => t.slug !== filter)
              .map((t) => (
                <li key={t.slug}>
                  <Link
                    to="/eventos/$city/$filter"
                    params={{ city: city.slug, filter: t.slug }}
                    className={PILL}
                  >
                    {t.labelPt}
                  </Link>
                </li>
              ))}
          </LinkGroup>
          <LinkGroup title={`Categorias em ${city.name}`}>
            {SEO_CATEGORIES.filter((c) => c.slug !== filter).map((c) => (
              <li key={c.slug}>
                <Link
                  to="/eventos/$city/$filter"
                  params={{ city: city.slug, filter: c.slug }}
                  className={PILL}
                >
                  {c.labelPt}
                </Link>
              </li>
            ))}
          </LinkGroup>
          <p className="text-sm">
            <Link
              to="/eventos/$segment"
              params={{ segment: city.slug }}
              className="font-semibold text-[var(--primary)] hover:underline"
            >
              ← Todos os eventos em {city.name}
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

function LinkGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-sm font-bold uppercase tracking-wide text-[var(--muted-foreground)]">
        {title}
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">{children}</ul>
    </div>
  );
}

function ComboNotFound() {
  return (
    <div className={`${CONTAINER} py-20 text-center`}>
      <h1 className="font-display text-3xl font-extrabold text-[var(--foreground)]">
        Não encontramos essa página de eventos
      </h1>
      <p className="mx-auto mt-3 max-w-[50ch] text-base leading-relaxed text-[var(--muted-foreground)]">
        Essa combinação de cidade e filtro não existe. Veja os eventos abertos por cidade e
        categoria, ou explore o mapa ao vivo.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild size="lg" className="h-12 px-6">
          <Link to="/eventos">Ver todos os eventos</Link>
        </Button>
        <Button asChild size="lg" variant="outline" className="h-12 px-6">
          <Link to="/discover">
            <Compass className="h-4 w-4" />
            Abrir o mapa
          </Link>
        </Button>
      </div>
    </div>
  );
}
