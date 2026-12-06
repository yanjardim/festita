import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CheckCircle2,
  Compass,
  Lock,
  MapPin,
  Plus,
  Smartphone,
  Unlock,
} from "lucide-react";
import { EVENT_CATEGORY_LABELS, type EventCardDto, type UserSummary } from "@festita/shared";
import { getApiClient } from "@/lib/api";
import { EventCard } from "@/components/EventCard";
import { EventPosterArt } from "@/components/EventPosterArt";
import { AvatarStack } from "@/components/UserAvatar";
import { Button } from "@/components/ui/button";
import { formatEventDateShort, formatEventTime } from "@/lib/utils";

export const Route = createFileRoute("/")({
  loader: async () => {
    try {
      const res = await getApiClient().discoverEvents({ time: "all", limit: 12 });
      return { initialEvents: res.events };
    } catch {
      return { initialEvents: [] as EventCardDto[] };
    }
  },
  component: LandingPage,
});

function LandingPage() {
  const { initialEvents } = Route.useLoaderData();

  const { data } = useQuery({
    queryKey: ["landing-events"],
    queryFn: () => getApiClient().discoverEvents({ time: "all", limit: 12 }),
    initialData: { events: initialEvents },
  });

  const events = data?.events ?? initialEvents;
  const heroEvent = events[0];
  const showcaseEvents = events.slice(1, 4);

  const uniquePeople = React.useMemo(() => {
    const seen = new Map<string, UserSummary>();
    for (const evt of events) {
      seen.set(evt.host.id, evt.host);
      for (const u of evt.goingPreview) {
        seen.set(u.id, u);
      }
    }
    return [...seen.values()];
  }, [events]);

  return (
    <div className="bg-[var(--stage)]">
      {/* Opening Pine-Teal Hospitality Stage */}
      <section className="festita-stage">
        <div className="mx-auto max-w-[1440px] px-4 pb-9 pt-6 sm:px-6 lg:pb-16 lg:pt-12">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
            {/* Editorial Headline & Grounded Actions */}
            <div className="lg:col-span-5">
              <h1 className="font-display text-[34px] font-extrabold leading-[1.06] tracking-tight text-[var(--stage-foreground)] sm:text-5xl lg:text-[52px]">
                Gatherings your friends actually show up to.
              </h1>

              <p className="mt-4 max-w-lg text-sm leading-relaxed text-[var(--stage-muted)] sm:mt-5 sm:text-base">
                Publish a poster, pin the neighborhood, and send one link. Guests confirm in two
                taps, claim what they're bringing, and unlock the exact door address only when
                they're going.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-2.5 sm:mt-7 sm:gap-3">
                <Button asChild size="lg" className="h-11 px-5 text-sm sm:h-12 sm:px-6">
                  <Link to="/discover">
                    <Compass className="h-4 w-4" />
                    Explore events
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-11 border-white/22 bg-white/8 px-5 text-sm text-white hover:bg-white/16 hover:text-white sm:h-12 sm:px-6"
                >
                  <Link to="/create">
                    <Plus className="h-4 w-4" />
                    Host an event
                  </Link>
                </Button>
              </div>

              {uniquePeople.length > 0 && (
                <div className="mt-8 flex items-center gap-3.5 border-t border-white/12 pt-6">
                  <AvatarStack
                    users={uniquePeople}
                    max={4}
                    size="md"
                    ringClassName="ring-2 ring-[var(--stage)]"
                  />
                  <p className="text-xs leading-snug text-[var(--stage-muted)]">
                    <span className="font-bold text-white">{events.length} upcoming gatherings</span>{" "}
                    hosted across São Paulo this week
                  </p>
                </div>
              )}
            </div>

            {/* Live Die-Cut Ticket Showcase */}
            <div className="relative lg:col-span-7">
              {heroEvent ? (
                <div className="relative">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-3 -bottom-3 top-4 hidden rounded-[26px] border border-white/10 bg-white/[0.04] sm:block"
                  />
                  <div className="relative">
                    <EventCard event={heroEvent} featured onDarkStage />
                  </div>
                </div>
              ) : (
                <div className="rounded-[24px] border border-white/15 bg-white/6 p-10 text-center text-white/80">
                  <p className="font-display text-xl font-bold text-white">
                    Ready for your first plan
                  </p>
                  <p className="mt-2 text-sm text-[var(--stage-muted)]">
                    Publish a poster and invite friends in under a minute.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Floating Porcelain Linen Sheet (mirrors Mobile's Velvet Frame) */}
      <div className="mx-auto max-w-[1440px] px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.28)]">
          {/* 1. Live Upcoming Lineup */}
          {showcaseEvents.length > 0 && (
            <section className="mx-auto max-w-[1360px] px-5 py-12 sm:px-8 lg:py-16">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div>
                  <h2 className="font-display text-2xl font-extrabold text-[var(--foreground)] sm:text-3xl">
                    Happening around the city
                  </h2>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    Live public gatherings open to join right now.
                  </p>
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link to="/discover">
                    <MapPin className="h-4 w-4 text-[var(--primary)]" />
                    Open map &amp; full lineup
                  </Link>
                </Button>
              </div>

              <div className="mt-7 grid grid-cols-1 gap-5 md:grid-cols-3">
                {showcaseEvents.map((evt) => (
                  <Link
                    key={evt.id}
                    to="/e/$slug"
                    params={{ slug: evt.slug }}
                    className="group flex flex-col overflow-hidden rounded-[22px] border border-[var(--border)] bg-[var(--card)] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div className="relative h-44 w-full overflow-hidden">
                      <EventPosterArt
                        coverUrl={evt.coverUrl}
                        coverPreset={evt.coverPreset}
                        title={evt.title}
                      />
                      <span className="absolute left-3 top-3 rounded-full bg-[#FFFDF9]/95 px-2.5 py-1 text-[11px] font-bold text-[#0B1F1E] shadow-xs">
                        {EVENT_CATEGORY_LABELS[evt.category]}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <p className="tabular-nums text-xs font-bold text-[var(--primary)]">
                          {formatEventDateShort(evt.startsAt)} at {formatEventTime(evt.startsAt)}
                        </p>
                        <h3 className="mt-1 line-clamp-2 font-display text-lg font-bold leading-snug text-[var(--foreground)] group-hover:text-[var(--primary)]">
                          {evt.title}
                        </h3>
                        {evt.description && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                            {evt.description}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-[var(--border)] pt-3">
                        <div className="flex items-center gap-2">
                          <AvatarStack
                            users={evt.goingPreview}
                            totalCount={evt.goingCount}
                            max={3}
                            size="sm"
                          />
                          <span className="tabular-nums text-xs font-semibold text-[var(--foreground)]">
                            {evt.goingCount} going
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-[var(--muted-foreground)]">
                          {evt.neighborhood}
                        </span>
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 2. Tactile Product Vignettes (Real UI Artifacts, not empty icon cards) */}
          <section className="border-t border-[var(--border)] bg-[var(--card)]/55">
            <div className="mx-auto max-w-[1360px] px-5 py-12 sm:px-8 lg:py-16">
              <div className="max-w-xl">
                <h2 className="font-display text-2xl font-extrabold text-[var(--foreground)] sm:text-3xl">
                  Built for the whole night, not just the invite link
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">
                  Every event gets a live bring list, quick polls, private door-code unlock, and
                  automatic calendar sync — without making guests download anything first.
                </p>
              </div>

              <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
                {/* Vignette 1: Bring List & Poll */}
                <div className="flex flex-col justify-between rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-5 shadow-[var(--shadow-card)]">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[var(--foreground)]">
                      Coordinate drinks and food without 40 messages
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted-foreground)]">
                      Guests claim items from the bring list in one tap and vote in quick polls right on the event page.
                    </p>
                  </div>

                  <div className="mt-5 space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5">
                    <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-[var(--foreground)]">Bags of ice (2)</p>
                        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--going)]">
                          <CheckCircle2 className="h-3 w-3" />
                          Claimed by Lucas
                        </p>
                      </div>
                      <span className="rounded-full bg-[var(--secondary)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--muted-foreground)]">
                        Claimed
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-xs">
                      <p className="font-semibold text-[var(--foreground)]">
                        Sparkling water &amp; limes
                      </p>
                      <span className="rounded-full bg-[var(--going)] px-2.5 py-0.5 text-[11px] font-bold text-white">
                        Claim
                      </span>
                    </div>
                  </div>
                </div>

                {/* Vignette 2: Reveal Address on Going */}
                <div className="flex flex-col justify-between rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-5 shadow-[var(--shadow-card)]">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[var(--foreground)]">
                      Keep apartment addresses private until confirmed
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted-foreground)]">
                      Public discovery shows only the neighborhood. Once someone marks Going, the exact address and entry note unlock.
                    </p>
                  </div>

                  <div className="mt-5 space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5 text-xs">
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-[var(--muted-foreground)]">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                      <span>Before joining: Pinheiros (approximate area)</span>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--going)]/35 bg-[var(--going-tint)] px-3 py-2 font-semibold text-[var(--going)]">
                      <Unlock className="h-3.5 w-3.5 shrink-0" />
                      <span>Unlocked: Rua dos Pinheiros, 612 (Buzz 14B)</span>
                    </div>
                  </div>
                </div>

                {/* Vignette 3: Color-coded Month Calendar */}
                <div className="flex flex-col justify-between rounded-[22px] border border-[var(--border)] bg-[var(--card)] p-5 shadow-[var(--shadow-card)]">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[var(--foreground)]">
                      See your whole month at a glance
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted-foreground)]">
                      Color-coded dots separate plans you're going to, promoted highlights, and nearby suggestions — synced to Apple or Google Calendar.
                    </p>
                  </div>

                  <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-3.5">
                    <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold">
                      {[
                        { d: "5", dots: ["#12B886"] },
                        { d: "6", dots: ["#12B886", "#FFB800"] },
                        { d: "7", dots: ["#0EA5E9"] },
                        { d: "8", dots: [] },
                        { d: "9", dots: ["#FFB800"] },
                        { d: "10", dots: ["#12B886", "#0EA5E9"] },
                        { d: "11", dots: [] },
                      ].map((cell) => (
                        <div
                          key={cell.d}
                          className="flex flex-col items-center rounded-lg bg-[var(--card)] py-2"
                        >
                          <span className="tabular-nums text-[var(--foreground)]">{cell.d}</span>
                          <div className="mt-1 flex h-1.5 gap-0.5">
                            {cell.dots.map((c) => (
                              <span
                                key={c}
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: c }}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[var(--muted-foreground)]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#12B886]" />
                        Going
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#FFB800]" />
                        Promoted
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-[#0EA5E9]" />
                        Nearby
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Cross-Platform + Closing Invitation Band */}
          <section className="mx-auto max-w-[1360px] px-5 py-12 sm:px-8 lg:py-16">
            <div className="festita-stage flex flex-col items-start justify-between gap-6 rounded-[24px] p-7 sm:p-10 lg:flex-row lg:items-center">
              <div className="max-w-xl">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-semibold text-[var(--stage-foreground)]">
                  <Smartphone className="h-3.5 w-3.5 text-[#FFB800]" />
                  Synced across web and mobile
                </div>
                <h2 className="mt-4 font-display text-2xl font-extrabold text-white sm:text-3xl">
                  Plan on desktop, check in from your pocket
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--stage-muted)]">
                  Your account, profile photo, friend activity, and live calendar stay in sync across browser and phone automatically.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button asChild size="lg" className="h-11 px-6">
                  <Link to="/create">
                    <Plus className="h-4 w-4" />
                    Host your first event
                  </Link>
                </Button>
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="h-11 border-white/22 bg-white/8 px-5 text-white hover:bg-white/16 hover:text-white"
                >
                  <Link to="/calendar">
                    <CalendarDays className="h-4 w-4" />
                    View calendar
                  </Link>
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
