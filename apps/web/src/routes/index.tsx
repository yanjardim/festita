import * as React from "react";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Compass, Lock, LockOpen, Map as MapIcon, MapPin, Plus } from "lucide-react";
import {
  EVENT_CATEGORIES,
  resolveEventDistanceKm,
  type EventCardDto,
  type EventCategory,
  type UserSummary,
} from "@festita/shared";
import {
  formatEventDistance,
  formatShortDate,
  formatTime24,
  useFestitaLocale,
  useTranslation,
  type SupportedLocale,
} from "@festita/i18n";
import { ANON_ID_COOKIE_NAME, getApiClient, getServerApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  LOCATION_COOKIE_NAME,
  parseLocationCookie,
  readClientLocationCookie,
  useUserLocation,
  type InitialLocationSnapshot,
} from "@/lib/location";
import { trackWebEventClick, trackWebImpressions } from "@/lib/signals";
import {
  buildFaqJsonLd,
  buildItemListJsonLd,
  buildOrganizationJsonLd,
  buildSeoHead,
  buildWebSiteJsonLd,
} from "@/lib/seo";
import { SEO_CITIES, findSeoCategoryById } from "@/lib/seo-catalog";
import { DistancePill } from "@/components/DistancePill";
import { EventCard } from "@/components/EventCard";
import { EventPosterArt } from "@/components/EventPosterArt";
import { AvatarStack } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";

interface SsrLandingContext {
  location: InitialLocationSnapshot | null;
  anonId: string | null;
}

const getSsrLandingContext = createIsomorphicFn()
  .server((): SsrLandingContext => ({
    location: parseLocationCookie(getCookie(LOCATION_COOKIE_NAME)),
    anonId: getCookie(ANON_ID_COOKIE_NAME) || null,
  }))
  .client((): SsrLandingContext => ({
    location: readClientLocationCookie(),
    anonId: null,
  }));

export const Route = createFileRoute("/")({
  loader: async () => {
    const ctx = getSsrLandingContext();
    const ssrNearby = Boolean(
      ctx.location && (ctx.location.source === "gps" || ctx.location.source === "home"),
    );
    const ssrCoords =
      ssrNearby && ctx.location
        ? { latitude: ctx.location.latitude, longitude: ctx.location.longitude }
        : null;
    try {
      const res = await getServerApiClient({ anonId: ctx.anonId }).discoverEvents({
        time: "all",
        sort: ssrNearby ? "nearby" : "recommended",
        surface: "landing",
        lat: ssrCoords?.latitude,
        lng: ssrCoords?.longitude,
        limit: 12,
      });
      return {
        initialEvents: res.events,
        loadedAt: Date.now(),
        ssrNearby,
        ssrCoords,
      };
    } catch {
      return {
        initialEvents: [] as EventCardDto[],
        loadedAt: 0,
        ssrNearby,
        ssrCoords,
      };
    }
  },
  head: ({ loaderData }) =>
    buildSeoHead({
      title: LANDING_TITLE,
      description: LANDING_DESCRIPTION,
      path: "/",
      image: "/og-default.png",
      imageAlt: "Festita — eventos perto de você",
      locale: "pt-BR",
      jsonLd: [
        buildOrganizationJsonLd(),
        buildWebSiteJsonLd(),
        buildItemListJsonLd("Eventos em destaque no Festita", loaderData?.initialEvents ?? []),
        buildFaqJsonLd(LANDING_FAQS["pt-BR"]),
      ],
    }),
  component: LandingPage,
});

const LANDING_TITLE = "Festita — Eventos perto de você hoje e no fim de semana";
const LANDING_DESCRIPTION =
  "Descubra shows, jantares, festas em casa e corridas perto de você hoje e no fim de semana. Veja quem vai e confirme presença em dois toques. Grátis.";

interface LandingFaq {
  question: string;
  answer: string;
}

/** Server-rendered Q&As: visible in the initial HTML for answer engines and featured snippets. */
const LANDING_FAQS: Record<SupportedLocale, LandingFaq[]> = {
  "pt-BR": [
    {
      question: "O que é o Festita?",
      answer:
        "O Festita é um app gratuito de eventos locais. Você descobre shows, jantares, festas em casa, corridas e encontros abertos perto de você, vê quem já vai e confirma presença em dois toques.",
    },
    {
      question: "Como organizar um evento sem o caos do grupo de WhatsApp?",
      answer:
        "Crie o evento no Festita em menos de um minuto e compartilhe um único link. Confirmações, lista do que levar, avisos e mudanças de horário ficam num só lugar, sem mensagens perdidas no grupo.",
    },
    {
      question: "Preciso criar conta para confirmar presença?",
      answer:
        "Não. Convidados podem abrir o link do evento e confirmar presença sem baixar app nem criar conta. Criar conta é opcional e serve para salvar seus eventos e ver o que seus amigos vão fazer.",
    },
    {
      question: "O endereço do evento fica público?",
      answer:
        "Só se quem organiza quiser. Em festas em casa e encontros privados, o Festita mostra apenas o bairro e revela o endereço exato somente para quem confirmou presença.",
    },
    {
      question: "Quanto custa criar um evento no Festita?",
      answer:
        "Nada. Criar e divulgar eventos é grátis, e você pode adicionar os eventos que vai ao seu calendário do celular ou do Google com um toque.",
    },
  ],
  en: [
    {
      question: "What is Festita?",
      answer:
        "Festita is a free local events app. Discover open shows, dinners, house parties, runs and meetups near you, see who's going and RSVP in two taps.",
    },
    {
      question: "How do I organize an event without group-chat chaos?",
      answer:
        "Create your event on Festita in under a minute and share a single link. RSVPs, the bring list, updates and time changes all live in one place instead of getting lost in the chat.",
    },
    {
      question: "Do guests need an account to RSVP?",
      answer:
        "No. Guests can open the event link and RSVP without installing an app or signing up. An account is optional and lets you save events and see what friends are going to.",
    },
    {
      question: "Is the event address public?",
      answer:
        "Only if the host wants it to be. For house parties and private meetups, Festita shows just the neighborhood and reveals the exact address only to people who RSVP.",
    },
    {
      question: "How much does it cost to host on Festita?",
      answer:
        "Nothing. Creating and sharing events is free, and you can add events you're going to to your phone or Google calendar in one tap.",
    },
  ],
};

const LANDING_COPY: Record<
  SupportedLocale,
  { citiesTitle: string; eventsIn: (city: string) => string; faqTitle: string; faqSub: string }
> = {
  "pt-BR": {
    citiesTitle: "Eventos por cidade",
    eventsIn: (city) => `Eventos em ${city}`,
    faqTitle: "Perguntas frequentes",
    faqSub: "O essencial sobre descobrir, organizar e confirmar presença no Festita.",
  },
  en: {
    citiesTitle: "Events by city",
    eventsIn: (city) => `Events in ${city}`,
    faqTitle: "Frequently asked questions",
    faqSub: "The essentials on discovering, hosting and RSVPing on Festita.",
  },
};

/** Same container as the header, so every section shares one left edge. */
const CONTAINER = "mx-auto w-full max-w-[1440px] px-4 sm:px-6";
const SECTION_Y = "py-16 lg:py-24";

const BROWSE_CATEGORIES: readonly EventCategory[] = EVENT_CATEGORIES;

const CHIP_CLASS =
  "inline-flex h-9 items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--foreground)] transition-colors hover:border-[var(--primary)] hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]";

function LandingPage() {
  const { user } = useAuth();

  // Signed-in users have their own home: the discover feed. Everyone else (including
  // crawlers and visitors whose session is still resolving) gets the full landing in the SSR HTML.
  if (user) {
    return <Navigate to="/discover" replace />;
  }
  return <PublicLanding />;
}

function PublicLanding() {
  const { initialEvents, loadedAt, ssrNearby, ssrCoords } = Route.useLoaderData();
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  const {
    coords: userCoords,
    unit: distanceUnit,
    isApproximate: distanceIsApproximate,
  } = useUserLocation();
  const copy = LANDING_COPY[locale] ?? LANDING_COPY["pt-BR"];
  const faqs = LANDING_FAQS[locale] ?? LANDING_FAQS["pt-BR"];

  // Keep the landing lineup locked to the SSR decision so background geolocation never
  // flips the section heading or swaps hero/nearby posters after hydration. Returning
  // visitors with a saved/GPS location cookie already receive `ssrNearby = true` on SSR.
  const isNearby = ssrNearby;
  const queryCoords = ssrCoords;
  const hasSsrInitialData = loadedAt > 0;

  const { data } = useQuery({
    queryKey: [
      "landing-events",
      isNearby ? "nearby" : "ssr",
      queryCoords?.latitude,
      queryCoords?.longitude,
    ],
    queryFn: () =>
      getApiClient().discoverEvents({
        time: "all",
        sort: isNearby ? "nearby" : "recommended",
        surface: "landing",
        lat: queryCoords?.latitude,
        lng: queryCoords?.longitude,
        limit: 12,
      }),
    initialData: hasSsrInitialData ? { events: initialEvents } : undefined,
    initialDataUpdatedAt: hasSsrInitialData ? loadedAt : undefined,
    placeholderData: (previous) => previous ?? { events: initialEvents },
    staleTime: 60_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const events = data?.events ?? initialEvents;
  const heroEvent = events[0];
  const nearbyEvents = events.slice(1, 4);

  React.useEffect(() => {
    if (events.length > 0) {
      trackWebImpressions(events.slice(0, 4), "landing");
    }
  }, [events]);

  const people = React.useMemo(() => {
    const seen = new Map<string, UserSummary>();
    for (const evt of events) {
      for (const u of evt.goingPreview) seen.set(u.id, u);
    }
    return [...seen.values()];
  }, [events]);
  // Real social proof: how many people have confirmed across the events shown.
  const confirmedCount = events.reduce((sum, evt) => sum + evt.goingCount, 0);

  const distanceFor = (evt: EventCardDto) =>
    formatEventDistance(resolveEventDistanceKm(evt, userCoords), {
      unit: distanceUnit,
      locale,
      style: "away",
      approximate: distanceIsApproximate,
    });

  // The "how it works" ticket illustrates each step with a real event.
  const sample = events.find((evt) => evt.goingCount > 0) ?? heroEvent;

  return (
    <div className="bg-[var(--background)]">
      {/* Hero: the single most relevant event, shown as a ticket */}
      <section className="festita-stage">
        <div className={`${CONTAINER} pb-14 pt-10 lg:pb-20 lg:pt-16`}>
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-5">
              <h1 className="text-balance font-display text-[40px] font-extrabold leading-[1.02] tracking-tight text-[var(--stage-foreground)] sm:text-[52px] lg:text-[60px]">
                {t("landing.headline")}
              </h1>

              <p className="mt-5 max-w-[46ch] text-pretty text-base leading-relaxed text-[var(--stage-muted)] sm:text-lg">
                {t("landing.subtitle")}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button asChild size="lg" className="h-12 px-6 text-sm">
                  <Link to="/auth">{t("landing.createAccountCta")}</Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-12 border-white/22 bg-white/8 px-6 text-sm text-white hover:bg-white/16 hover:text-white"
                >
                  <Link to="/discover">
                    <Compass className="h-4 w-4" />
                    {t("landing.exploreCta")}
                  </Link>
                </Button>
              </div>

              {confirmedCount > 0 && people.length > 0 && (
                <div className="mt-10 flex items-center gap-3.5">
                  <AvatarStack
                    users={people}
                    max={4}
                    size="md"
                    ringClassName="ring-2 ring-[var(--stage)]"
                  />
                  <p className="text-sm text-[var(--stage-muted)]">
                    {t("landing.socialProof", { count: confirmedCount })}
                  </p>
                </div>
              )}
            </div>

            <div className="lg:col-span-7">
              {heroEvent ? (
                <EventCard
                  event={heroEvent}
                  featured
                  onDarkStage
                  onSelect={(evt) => trackWebEventClick(evt, "landing")}
                />
              ) : (
                <div className="rounded-[24px] border border-white/15 bg-white/6 p-10 text-center">
                  <p className="font-display text-xl font-bold text-white">
                    {t("landing.emptyHeroTitle")}
                  </p>
                  <p className="mt-2 text-sm text-[var(--stage-muted)]">
                    {t("landing.emptyHeroSub")}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Nearby (or popular) events, live from the API, plus category shortcuts */}
      <section className={`${CONTAINER} ${SECTION_Y}`}>
        {nearbyEvents.length > 0 && (
          <>
            <SectionHeading
              title={isNearby ? t("landing.nearTitle") : t("landing.popularTitle")}
              sub={isNearby ? t("landing.nearSub") : t("landing.popularSub")}
              action={
                <Button asChild variant="outline" size="sm" className="h-10 px-4">
                  <Link to="/discover">
                    <MapIcon className="h-4 w-4 text-[var(--primary)]" />
                    {t("landing.openMapLineup")}
                  </Link>
                </Button>
              }
            />

            <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
              {nearbyEvents.map((evt) => (
                <NearbyCard key={evt.id} event={evt} distanceLabel={distanceFor(evt)} />
              ))}
            </div>
          </>
        )}

        {/* Always rendered: crawlable internal links into the programmatic /eventos hubs */}
        <nav
          aria-label={t("landing.browseTitle")}
          className={`flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5 ${nearbyEvents.length > 0 ? "mt-10" : ""}`}
        >
          <p className="shrink-0 text-sm font-semibold text-[var(--muted-foreground)]">
            {t("landing.browseTitle")}
          </p>
          <ul className="flex flex-wrap gap-2">
            {BROWSE_CATEGORIES.map((category) => {
              const seoCategory = findSeoCategoryById(category);
              return (
                <li key={category}>
                  {seoCategory ? (
                    <Link
                      to="/eventos/$segment"
                      params={{ segment: seoCategory.slug }}
                      className={CHIP_CLASS}
                    >
                      {t(`categories.${category}`)}
                    </Link>
                  ) : (
                    <Link to="/discover" search={{ category }} className={CHIP_CLASS}>
                      {t(`categories.${category}`)}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <CityStrip title={copy.citiesTitle} eventsIn={copy.eventsIn} />
      </section>

      {/* How it works: one ticket, three perforated stubs, each showing a real event */}
      <section className="border-t border-[var(--border)]">
        <div className={`${CONTAINER} ${SECTION_Y}`}>
          <SectionHeading title={t("landing.howTitle")} sub={t("landing.howSub")} />

          <ol className="festita-ticket mt-10 grid overflow-hidden grid-cols-1 md:grid-cols-3 md:grid-rows-[auto_1fr_auto]">
            <TicketStep
              index={1}
              title={t("landing.step1Title")}
              body={t("landing.step1Body")}
              artifact={
                sample && (
                  // min-h matches DistancePill height so its client-side arrival never resizes the ticket.
                  <div className="flex min-h-[26px] flex-nowrap items-center justify-between gap-3">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--foreground)]">
                      <MapPin className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                      <span className="min-w-0 truncate">{sample.neighborhood}</span>
                    </span>
                    {distanceFor(sample) && (
                      <DistancePill label={distanceFor(sample)!} className="shrink-0" />
                    )}
                  </div>
                )
              }
            />
            <TicketStep
              index={2}
              title={t("landing.step2Title")}
              body={t("landing.step2Body")}
              artifact={
                sample && (
                  <div className="flex items-center gap-3">
                    <AvatarStack
                      users={sample.goingPreview}
                      totalCount={sample.goingCount}
                      max={4}
                      size="sm"
                    />
                    <span className="truncate text-sm font-semibold text-[var(--foreground)]">
                      {t("common.goingCount", { count: sample.goingCount })}
                    </span>
                  </div>
                )
              }
            />
            <TicketStep
              index={3}
              title={t("landing.step3Title")}
              body={t("landing.step3Body", { action: t("attendance.join") })}
              artifact={
                sample && (
                  <div className="space-y-2 text-sm">
                    <p className="flex items-center gap-2 text-[var(--muted-foreground)]">
                      <Lock className="h-4 w-4 shrink-0" />
                      <span className="truncate">
                        {t("landing.step3Locked", { place: sample.neighborhood })}
                      </span>
                    </p>
                    <p className="flex items-center gap-2 font-semibold text-[var(--going)]">
                      <LockOpen className="h-4 w-4 shrink-0" />
                      {t("landing.step3Unlocked")}
                    </p>
                  </div>
                )
              }
            />
          </ol>
        </div>
      </section>

      {/* FAQ: native details/summary so every answer ships in the SSR HTML */}
      <section className="border-t border-[var(--border)]" aria-labelledby="landing-faq-title">
        <div className={`${CONTAINER} ${SECTION_Y}`}>
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <h2
                id="landing-faq-title"
                className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl"
              >
                {copy.faqTitle}
              </h2>
              <p className="mt-3 max-w-[46ch] text-pretty text-base leading-relaxed text-[var(--muted-foreground)]">
                {copy.faqSub}
              </p>
            </div>
            <div className="divide-y divide-[var(--border)] border-y border-[var(--border)] lg:col-span-8">
              {faqs.map((faq) => (
                <details key={faq.question} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-display text-base font-bold text-[var(--foreground)] transition-colors hover:text-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] sm:text-lg [&::-webkit-details-marker]:hidden">
                    <h3 className="text-pretty">{faq.question}</h3>
                    <ChevronDown
                      aria-hidden="true"
                      className="h-5 w-5 shrink-0 text-[var(--muted-foreground)] transition-transform group-open:rotate-180"
                    />
                  </summary>
                  <p className="max-w-[68ch] pb-5 text-pretty text-base leading-relaxed text-[var(--muted-foreground)]">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Closing band: hosting */}
      <section className={`${CONTAINER} pb-16 lg:pb-24`}>
        <div className="festita-stage flex flex-col gap-8 rounded-[24px] px-6 py-10 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:px-12 lg:py-12">
          <div className="max-w-xl">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              {t("landing.closingTitle")}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-[var(--stage-muted)]">
              {t("landing.closingSub")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg" className="h-12 px-6">
              <Link to="/auth" search={{ redirect: "/create" }}>
                <Plus className="h-4 w-4" />
                {t("landing.hostFirstCta")}
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="h-12 border-white/22 bg-white/8 px-6 text-white hover:bg-white/16 hover:text-white"
            >
              <Link to="/auth">{t("landing.createAccountCta")}</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

/** Crawlable internal links to the programmatic city hubs. */
function CityStrip({
  title,
  eventsIn,
}: {
  title: string;
  eventsIn: (city: string) => string;
}) {
  return (
    <nav aria-label={title} className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
      <p className="shrink-0 text-sm font-semibold text-[var(--muted-foreground)]">{title}</p>
      <ul className="flex flex-wrap gap-2">
        {SEO_CITIES.map((city) => (
          <li key={city.slug}>
            <Link
              to="/eventos/$segment"
              params={{ segment: city.slug }}
              aria-label={eventsIn(city.name)}
              className={CHIP_CLASS}
            >
              <MapPin aria-hidden="true" className="mr-1.5 h-3.5 w-3.5 text-[var(--primary)]" />
              {city.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SectionHeading({
  title,
  sub,
  action,
}: {
  title: string;
  sub?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-2xl">
        <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-[var(--foreground)] sm:text-4xl">
          {title}
        </h2>
        {sub && (
          <p className="mt-3 max-w-[60ch] text-pretty text-base leading-relaxed text-[var(--muted-foreground)]">
            {sub}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/**
 * One stub of the "how it works" ticket. On md+ the three stubs share the
 * parent's row tracks (subgrid), so titles, bodies and artifacts line up
 * across columns however the copy wraps.
 */
function TicketStep({
  index,
  title,
  body,
  artifact,
}: {
  index: number;
  title: string;
  body: string;
  artifact?: React.ReactNode;
}) {
  const isFirst = index === 1;
  return (
    <li
      className={[
        "relative flex flex-col gap-4 p-6 sm:p-8 md:row-span-3 md:grid md:grid-rows-subgrid md:gap-4",
        isFirst
          ? ""
          : "border-t-[1.5px] border-dashed border-[var(--border-strong)] md:border-l-[1.5px] md:border-t-0",
      ].join(" ")}
    >
      {!isFirst && (
        <>
          {/* Die-cut notches where the perforation meets the ticket edge */}
          <span
            aria-hidden="true"
            className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full border border-[var(--border)] bg-[var(--background)]"
          />
          <span
            aria-hidden="true"
            className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full border border-[var(--border)] bg-[var(--background)] md:-bottom-2.5 md:-left-2.5 md:right-auto md:top-auto"
          />
        </>
      )}

      <div className="flex items-baseline gap-3">
        <span className="font-display text-2xl font-extrabold tabular-nums text-[var(--primary)]">
          {index}
        </span>
        <h3 className="font-display text-xl font-bold leading-snug text-[var(--foreground)]">
          {title}
        </h3>
      </div>

      <p className="text-pretty text-base leading-relaxed text-[var(--muted-foreground)]">{body}</p>

      <div className="md:h-full">
        {artifact ? (
          <div className="flex h-full flex-col justify-center rounded-2xl border border-[var(--border)] bg-[var(--background)] px-4 py-3">
            {artifact}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function NearbyCard({
  event: evt,
  distanceLabel,
}: {
  event: EventCardDto;
  distanceLabel: string | null;
}) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();
  return (
    <Link
      to="/e/$slug"
      params={{ slug: evt.slug }}
      onClick={() => trackWebEventClick(evt, "landing")}
      className="group flex flex-col overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
    >
      <div className="relative h-44 w-full overflow-hidden">
        <EventPosterArt coverUrl={evt.coverUrl} coverPreset={evt.coverPreset} title={evt.title} />
        <span className="absolute left-3 top-3 rounded-full bg-[#FFFDF9]/95 px-2.5 py-1 text-[11px] font-bold text-[#0B1F1E] shadow-xs">
          {t(`categories.${evt.category}`)}
        </span>
        {evt.promotion && (
          <span className="absolute right-3 top-3 rounded-full bg-[#FFB800] px-2.5 py-1 text-[11px] font-extrabold text-[#0B1F1E] shadow-xs">
            {t("discovery.promotedBadge")}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex-1">
        <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
          {t("common.atTime", {
            date: formatShortDate(evt.startsAt, locale),
            time: formatTime24(evt.startsAt, locale),
          })}
        </p>
        <h3 className="mt-1.5 line-clamp-2 font-display text-lg font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]">
          {evt.title}
        </h3>
        {evt.description && (
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
            {evt.description}
          </p>
        )}
        </div>

        {/* min-h matches DistancePill height so its client-side arrival never resizes the card. */}
        <div className="mt-4 flex min-h-[calc(26px+1rem+1px)] flex-nowrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-[var(--muted-foreground)]">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 truncate">{evt.neighborhood}</span>
          </span>
          {distanceLabel && <DistancePill label={distanceLabel} className="shrink-0" />}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <AvatarStack users={evt.goingPreview} totalCount={evt.goingCount} max={3} size="sm" />
          <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
            {t("common.goingCount", { count: evt.goingCount })}
          </span>
        </div>
      </div>
    </Link>
  );
}
