import type { ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { setResponseStatus } from "@tanstack/react-start/server";
import { Compass, MapPin, Plus } from "lucide-react";
import type { EventCardDto } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { buildBreadcrumbJsonLd, buildItemListJsonLd, buildSeoHead } from "@/lib/seo";
import {
  SEO_CATEGORIES,
  SEO_CITIES,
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

type Resolved =
  | { kind: "city"; city: SeoCityEntry }
  | { kind: "category"; category: SeoCategoryEntry }
  | { kind: "time"; time: SeoTimeEntry }
  | { kind: "none" };

function resolveSegment(segment: string): Resolved {
  const city = findSeoCity(segment);
  if (city) return { kind: "city", city };
  const category = findSeoCategory(segment);
  if (category) return { kind: "category", category };
  const time = findSeoTimeSlug(segment);
  if (time) return { kind: "time", time };
  return { kind: "none" };
}

/** Real HTTP 404 on the server render; a no-op during client-side navigation. */
const markNotFound = createIsomorphicFn()
  .server(() => {
    setResponseStatus(404);
  })
  .client(() => {});

const TIME_TITLES: Record<string, string> = {
  hoje: "Eventos hoje à noite: o que fazer perto de você — Festita",
  amanha: "Eventos amanhã: o que fazer perto de você — Festita",
  "fim-de-semana": "O que fazer no fim de semana: eventos abertos — Festita",
  "esta-semana": "Eventos desta semana: agenda aberta perto de você — Festita",
};

function describe(resolved: Resolved, segment: string) {
  switch (resolved.kind) {
    case "city": {
      const { city } = resolved;
      return {
        title: `Eventos em ${city.name}: o que fazer e onde ir — Festita`,
        heading: `Eventos em ${city.name}`,
        crumb: city.name,
        description: city.descriptionPt,
        listName: `Eventos em ${city.name}`,
      };
    }
    case "category": {
      const { category } = resolved;
      return {
        title: `Eventos de ${category.labelPt}: agenda aberta perto de você — Festita`,
        heading: category.pluralTitlePt,
        crumb: category.labelPt,
        description: category.descriptionPt,
        listName: `Eventos de ${category.labelPt}`,
      };
    }
    case "time": {
      const { time } = resolved;
      return {
        title: TIME_TITLES[segment] ?? `Eventos ${time.headlineSuffixPt} — Festita`,
        heading: `O que fazer ${time.headlineSuffixPt}`,
        crumb: time.labelPt,
        description: time.descriptionPt,
        listName: `Eventos ${time.headlineSuffixPt}`,
      };
    }
    default:
      return null;
  }
}

export const Route = createFileRoute("/eventos/$segment")({
  loader: async ({ params }) => {
    const resolved = resolveSegment(params.segment);
    if (resolved.kind === "none") {
      markNotFound();
      return { events: [] as EventCardDto[] };
    }
    try {
      const base = { sort: "popular" as const, limit: 24 };
      const res =
        resolved.kind === "city"
          ? await getApiClient().discoverEvents({
              ...base,
              time: "all",
              lat: resolved.city.latitude,
              lng: resolved.city.longitude,
              north: resolved.city.bounds.north,
              south: resolved.city.bounds.south,
              east: resolved.city.bounds.east,
              west: resolved.city.bounds.west,
            })
          : resolved.kind === "category"
            ? await getApiClient().discoverEvents({
                ...base,
                time: "all",
                category: resolved.category.category,
              })
            : await getApiClient().discoverEvents({ ...base, time: resolved.time.time });
      return { events: res.events };
    } catch {
      return { events: [] as EventCardDto[] };
    }
  },
  head: ({ loaderData, params }) => {
    const resolved = resolveSegment(params.segment);
    const info = describe(resolved, params.segment);
    if (!info) {
      return buildSeoHead({
        title: "Página não encontrada — Festita",
        description: "Não encontramos esta página de eventos. Veja todos os eventos abertos no Festita.",
        noindex: true,
        nofollow: true,
        omitCanonical: true,
      });
    }
    const path = `/eventos/${params.segment}`;
    return buildSeoHead({
      title: info.title,
      description: info.description,
      path,
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Início", path: "/" },
          { name: "Eventos", path: "/eventos" },
          { name: info.crumb, path },
        ]),
        buildItemListJsonLd(info.listName, loaderData?.events ?? []),
      ],
    });
  },
  component: EventosSegmentPage,
});

const CONTAINER = "mx-auto w-full max-w-[1440px] px-4 sm:px-6";
const SECTION_Y = "py-12 lg:py-16";
const PILL =
  "inline-flex h-9 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

function EventosSegmentPage() {
  const { segment } = Route.useParams();
  const { events } = Route.useLoaderData();
  const resolved = resolveSegment(segment);
  const info = describe(resolved, segment);

  if (!info) return <SegmentNotFound />;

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
              <li aria-current="page" className="font-semibold text-white">
                {info.crumb}
              </li>
            </ol>
          </nav>

          <h1 className="mt-6 max-w-3xl text-balance font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-[var(--stage-foreground)] sm:text-[46px] lg:text-[54px]">
            {info.heading}
          </h1>
          <p className="mt-5 max-w-[62ch] text-pretty text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
            {info.description}
          </p>
          <p className="mt-3 max-w-[62ch] text-pretty text-sm leading-relaxed text-[var(--stage-muted)]">
            {introFor(resolved)} Em festas em casa, o endereço completo só aparece depois que você
            confirma presença.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-12 px-6 text-sm">
              <DiscoverLink resolved={resolved}>
                <Compass className="h-4 w-4" />
                Ver no mapa
              </DiscoverLink>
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

      <section className={`${CONTAINER} ${SECTION_Y}`}>
        <h2 className="font-display text-2xl font-extrabold tracking-tight text-[var(--foreground)] sm:text-3xl">
          {resolved.kind === "city"
            ? `Próximos eventos em ${resolved.city.name}`
            : resolved.kind === "category"
              ? `Próximos eventos de ${resolved.category.labelPt}`
              : `Eventos ${resolved.kind === "time" ? resolved.time.headlineSuffixPt : ""}`}
        </h2>

        {events.length > 0 ? (
          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {events.map((evt) => (
              <EventCard key={evt.id} event={evt} />
            ))}
          </div>
        ) : (
          <div className="mt-8 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-10 text-center">
            <p className="font-display text-xl font-bold text-[var(--foreground)]">
              Nenhum evento aberto por aqui — ainda
            </p>
            <p className="mx-auto mt-2 max-w-[48ch] text-sm leading-relaxed text-[var(--muted-foreground)]">
              Seja a pessoa que começa o rolê: crie um evento em menos de um minuto e mande o link
              para a galera.
            </p>
            <Button asChild className="mt-6 h-11 px-6">
              <Link to="/create">
                <Plus className="h-4 w-4" />
                Criar o primeiro evento
              </Link>
            </Button>
          </div>
        )}
      </section>

      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} ${SECTION_Y} space-y-10`}>
          <CrossLinks resolved={resolved} />
        </div>
      </section>
    </div>
  );
}

function introFor(resolved: Resolved): string {
  switch (resolved.kind) {
    case "city":
      return `Aqui você vê eventos abertos de ${resolved.city.name} (${resolved.city.state}), com quem já confirmou presença e a distância até você.`;
    case "category":
      return `Todos os eventos de ${resolved.category.labelPt.toLowerCase()} abertos ao público, ordenados pelos que têm mais gente confirmada.`;
    case "time":
      return "Eventos abertos organizados por pessoas da sua região, ordenados pelos que têm mais gente confirmada.";
    default:
      return "";
  }
}

function DiscoverLink({
  resolved,
  children,
  className,
}: {
  resolved: Resolved;
  children: ReactNode;
  className?: string;
}) {
  if (resolved.kind === "city") {
    const { bounds, name } = resolved.city;
    return (
      <Link
        to="/discover"
        search={{ place: name, n: bounds.north, s: bounds.south, e: bounds.east, w: bounds.west }}
        className={className}
      >
        {children}
      </Link>
    );
  }
  if (resolved.kind === "category") {
    return (
      <Link to="/discover" search={{ category: resolved.category.category }} className={className}>
        {children}
      </Link>
    );
  }
  if (resolved.kind === "time") {
    return (
      <Link to="/discover" search={{ time: resolved.time.time }} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link to="/discover" className={className}>
      {children}
    </Link>
  );
}

function CrossLinks({ resolved }: { resolved: Resolved }) {
  if (resolved.kind === "city") {
    const { city } = resolved;
    return (
      <>
        <LinkGroup title={`Quando em ${city.name}`}>
          {SEO_TIME_SLUGS.filter((t) => t.slug === "hoje" || t.slug === "fim-de-semana").map(
            (t) => (
              <li key={t.slug}>
                <Link
                  to="/eventos/$city/$filter"
                  params={{ city: city.slug, filter: t.slug }}
                  className={PILL}
                >
                  {t.labelPt}
                </Link>
              </li>
            ),
          )}
        </LinkGroup>
        <LinkGroup title={`Categorias em ${city.name}`}>
          {SEO_CATEGORIES.map((cat) => (
            <li key={cat.slug}>
              <Link
                to="/eventos/$city/$filter"
                params={{ city: city.slug, filter: cat.slug }}
                className={PILL}
              >
                {cat.labelPt}
              </Link>
            </li>
          ))}
        </LinkGroup>
        <LinkGroup title="Outras cidades">
          {SEO_CITIES.filter((c) => c.slug !== city.slug).map((c) => (
            <li key={c.slug}>
              <Link to="/eventos/$segment" params={{ segment: c.slug }} className={PILL}>
                <MapPin className="mr-1.5 h-3.5 w-3.5" />
                {c.name}
              </Link>
            </li>
          ))}
        </LinkGroup>
      </>
    );
  }

  return (
    <>
      <LinkGroup title="Por cidade">
        {SEO_CITIES.map((c) => (
          <li key={c.slug}>
            <Link to="/eventos/$segment" params={{ segment: c.slug }} className={PILL}>
              <MapPin className="mr-1.5 h-3.5 w-3.5" />
              {c.name}
            </Link>
          </li>
        ))}
      </LinkGroup>
      <LinkGroup title="Outras categorias">
        {SEO_CATEGORIES.filter(
          (cat) => resolved.kind !== "category" || cat.slug !== resolved.category.slug,
        ).map((cat) => (
          <li key={cat.slug}>
            <Link to="/eventos/$segment" params={{ segment: cat.slug }} className={PILL}>
              {cat.labelPt}
            </Link>
          </li>
        ))}
      </LinkGroup>
      {resolved.kind === "category" && (
        <LinkGroup title="Quando">
          {SEO_TIME_SLUGS.map((t) => (
            <li key={t.slug}>
              <Link to="/eventos/$segment" params={{ segment: t.slug }} className={PILL}>
                {t.labelPt}
              </Link>
            </li>
          ))}
        </LinkGroup>
      )}
    </>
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

function SegmentNotFound() {
  return (
    <div className={`${CONTAINER} py-20 text-center`}>
      <h1 className="font-display text-3xl font-extrabold text-[var(--foreground)]">
        Não encontramos essa página de eventos
      </h1>
      <p className="mx-auto mt-3 max-w-[50ch] text-base leading-relaxed text-[var(--muted-foreground)]">
        O endereço pode ter mudado ou ainda não existe. Veja os eventos abertos por cidade e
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
