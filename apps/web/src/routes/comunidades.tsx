import * as React from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Lock, MapPin, Plus, Search, Users } from "lucide-react";
import { EVENT_CATEGORIES, type CommunityCardDto, type EventCategory } from "@festita/shared";
import { formatShortDate, formatTime24, useFestitaLocale, useTranslation } from "@festita/i18n";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { buildBreadcrumbJsonLd, buildSeoHead } from "@/lib/seo";
import { CommunityPennant } from "@/components/communities/CommunityPennant";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** Radix Select items can't use "" as a value, so "all cities" needs a sentinel. */
const ALL_CITIES = "__all__";

export interface DirectorySearch {
  q?: string;
  category?: EventCategory;
  city?: string;
}

export const Route = createFileRoute("/comunidades")({
  validateSearch: (raw: Record<string, unknown>): DirectorySearch => ({
    q: typeof raw.q === "string" && raw.q.trim() ? raw.q.trim() : undefined,
    category:
      typeof raw.category === "string" && (EVENT_CATEGORIES as readonly string[]).includes(raw.category)
        ? (raw.category as EventCategory)
        : undefined,
    city: typeof raw.city === "string" && raw.city.trim() ? raw.city.trim() : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    try {
      return await getApiClient().listCommunities({
        q: deps.q,
        category: deps.category,
        city: deps.city,
        limit: 60,
      });
    } catch {
      return { communities: [] as CommunityCardDto[], cities: [] as string[] };
    }
  },
  head: () => {
    const seo = buildSeoHead({
      title: "Comunidades no Festita — Grupos locais de corrida, música, leitura e encontros",
      description:
        "Descubra comunidades locais no Festita: clubes de corrida, rodas de samba, clubes do livro e coletivos com encontros presenciais, mural e enquetes.",
      path: "/comunidades",
      jsonLd: buildBreadcrumbJsonLd([
        { name: "Festita", path: "/" },
        { name: "Comunidades", path: "/comunidades" },
      ]),
    });
    return seo;
  },
  component: CommunitiesDirectoryPage,
});

const CHIP =
  "h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-[13px] font-bold transition-colors";

function CommunityDirectoryRow({ community }: { community: CommunityCardDto }) {
  const { t } = useTranslation();
  const { locale } = useFestitaLocale();

  return (
    <Link
      to="/c/$slug"
      params={{ slug: community.slug }}
      className={cn(
        `community-accent-${community.accent}`,
        "group flex items-start gap-4 border-b border-[var(--border)] py-5 transition-colors hover:bg-[var(--secondary)]/40 sm:px-2",
      )}
    >
      <CommunityPennant
        name={community.name}
        accent={community.accent}
        avatarUrl={community.avatarUrl}
        size="md"
        className="transition-transform duration-150 group-hover:-translate-y-0.5"
      />
      <div className="min-w-0 flex-1">
        <h3 className="font-display text-[20px] font-bold leading-tight tracking-[-0.02em] text-[var(--foreground)] group-hover:underline">
          {community.name}
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] font-medium text-[var(--muted-foreground)]">
          {community.visibility === "approval" && (
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--foreground)]">
              <Lock className="h-3.5 w-3.5" />
              {t("communities.visibility.approval")}
            </span>
          )}
          <span>
            {t(`categories.${community.category}`)}
            {community.homeCity ? `, ${community.homeCity}` : ""}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Users className="h-3.5 w-3.5" />
            {t("communities.memberCount", { count: community.memberCount })}
          </span>
        </div>

        <p className="mt-2 truncate text-[13.5px] font-semibold text-[var(--foreground)]">
          {community.nextEvent ? (
            <>
              <span className="text-[var(--muted-foreground)]">{t("communities.nextPrefix")} </span>
              <time
                dateTime={community.nextEvent.startsAt}
                className="font-extrabold"
                style={{ color: "var(--community-ink)" }}
              >
                {formatShortDate(community.nextEvent.startsAt, locale)},{" "}
                {formatTime24(community.nextEvent.startsAt, locale)}
              </time>
              <span className="text-[var(--muted-foreground)]">, {community.nextEvent.title}</span>
            </>
          ) : (
            <span className="font-medium text-[var(--muted-foreground)]">
              {t("communities.noUpcomingEvents")}
            </span>
          )}
        </p>
      </div>
    </Link>
  );
}

function CommunitiesDirectoryPage() {
  const { t } = useTranslation();
  const { user, toast } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const initialData = Route.useLoaderData();

  const [queryText, setQueryText] = React.useState(search.q ?? "");
  React.useEffect(() => {
    setQueryText(search.q ?? "");
  }, [search.q]);

  const directoryQuery = useQuery({
    queryKey: ["communities-directory", search.q ?? "", search.category ?? "", search.city ?? ""],
    queryFn: () =>
      getApiClient().listCommunities({
        q: search.q,
        category: search.category,
        city: search.city,
        limit: 60,
      }),
    initialData,
  });

  const myCommunitiesQuery = useQuery({
    queryKey: ["my-communities"],
    queryFn: () => getApiClient().listMyCommunities(),
    enabled: Boolean(user),
  });

  const respondInviteMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "decline" }) =>
      getApiClient().respondCommunityDirectInvite(id, action),
    onSuccess: (res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["my-communities"] });
      if (vars.action === "accept" && res.communitySlug) {
        void navigate({ to: "/c/$slug", params: { slug: res.communitySlug } });
      }
    },
    onError: (err) => toast(err instanceof Error ? err.message : t("common.tryAgain"), "error"),
  });

  const updateSearch = (patch: Partial<DirectorySearch>) => {
    void navigate({
      to: "/comunidades",
      search: {
        ...search,
        ...patch,
      },
      replace: true,
    });
  };

  const communities = directoryQuery.data?.communities ?? [];
  const cities = directoryQuery.data?.cities ?? [];
  const myCommunities = myCommunitiesQuery.data?.communities ?? [];
  const pendingInvites = myCommunitiesQuery.data?.pendingInvites ?? [];

  return (
    <div className="min-h-screen bg-[var(--background)] pb-24 md:pb-16">
      {/* Dark stage hero: title, search, then one row of filters */}
      <section className="festita-stage px-4 pb-5 pt-6 sm:px-6 sm:pb-7 sm:pt-9 md:px-14 md:pt-11">
        <div className="mx-auto max-w-[1200px]">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-[30px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[var(--stage-foreground)] sm:text-5xl md:text-[56px]">
                {t("communities.title")}
              </h1>
              <p className="mt-1.5 max-w-xl text-[15px] leading-snug text-[var(--stage-muted)] sm:mt-2.5 sm:text-[17px]">
                {t("communities.subtitle")}
              </p>
            </div>
            <Button asChild size="sm" className="mt-0.5 h-9 shrink-0 rounded-full px-3.5 font-bold sm:mt-1.5 sm:h-10 sm:px-5">
              <Link to="/c/new">
                <Plus className="h-4 w-4" />
                <span className="sm:hidden">{t("communities.createShort")}</span>
                <span className="hidden sm:inline">{t("communities.createAction")}</span>
              </Link>
            </Button>
          </div>

          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              updateSearch({ q: queryText.trim() || undefined });
            }}
            className="mt-5 max-w-[780px] sm:mt-6"
          >
            <div className="flex h-11 w-full items-center gap-2.5 rounded-xl border border-white/14 bg-[var(--stage-elevated)] px-3.5 text-[var(--stage-foreground)] focus-within:border-white/40 sm:h-12 sm:rounded-2xl sm:px-4">
              <Search className="h-4 w-4 shrink-0 text-[var(--stage-muted)]" />
              <input
                type="search"
                enterKeyHint="search"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder={t("communities.searchPlaceholder")}
                aria-label={t("communities.searchPlaceholder")}
                className="min-w-0 flex-1 bg-transparent text-base text-[var(--stage-foreground)] placeholder:text-[var(--stage-muted)] outline-none sm:text-[15px] [&::-webkit-search-cancel-button]:hidden"
              />
              {queryText && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryText("");
                    updateSearch({ q: undefined });
                  }}
                  className="shrink-0 cursor-pointer text-xs font-bold text-[var(--stage-muted)] hover:text-white"
                >
                  {t("common.reset")}
                </button>
              )}
            </div>
          </form>

          {/* City + categories: one swipeable row on phones, wrapping on wider screens */}
          <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:mt-4 sm:flex-wrap sm:overflow-visible sm:px-0">
            <Select
              value={search.city ?? ALL_CITIES}
              onValueChange={(v) => updateSearch({ city: v === ALL_CITIES ? undefined : v })}
            >
              <SelectTrigger
                hideChevron
                aria-label={t("communities.settings.homeCity")}
                className={cn(
                  "h-9 w-auto shrink-0 gap-1.5 rounded-full px-3 text-[13px] font-bold focus-visible:ring-offset-[var(--stage)]",
                  search.city
                    ? "border-[var(--stage-foreground)] bg-[var(--stage-foreground)] text-[#0b1f1e]"
                    : "border-white/20 bg-transparent text-[var(--stage-foreground)] hover:bg-white/10",
                )}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <SelectValue />
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              </SelectTrigger>
              <SelectContent align="start" className="w-auto">
                <SelectItem value={ALL_CITIES}>{t("communities.allCities")}</SelectItem>
                {cities.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span aria-hidden="true" className="my-1.5 w-px shrink-0 bg-white/15" />
            <button
              type="button"
              aria-pressed={!search.category}
              onClick={() => updateSearch({ category: undefined })}
              className={cn(
                CHIP,
                !search.category
                  ? "border-[var(--stage-foreground)] bg-[var(--stage-foreground)] text-[#0b1f1e]"
                  : "border-white/20 text-[var(--stage-foreground)] hover:bg-white/10",
              )}
            >
              {t("communities.allCategories")}
            </button>
            {EVENT_CATEGORIES.map((cat) => {
              const active = search.category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updateSearch({ category: active ? undefined : cat })}
                  className={cn(
                    CHIP,
                    active
                      ? "border-[var(--stage-foreground)] bg-[var(--stage-foreground)] text-[#0b1f1e]"
                      : "border-white/20 text-[var(--stage-foreground)] hover:bg-white/10",
                  )}
                >
                  {t(`categories.${cat}`)}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 md:px-14">
        {/* Signed-in: Pending Direct Invites */}
        {pendingInvites.length > 0 && (
          <section className="mt-6 space-y-2.5">
            <h2 className="text-[15px] font-bold text-[var(--foreground)]">
              {t("communities.invites.pendingInvites")}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-card)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <CommunityPennant
                      name={inv.community.name}
                      accent={inv.community.accent}
                      avatarUrl={inv.community.avatarUrl}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold text-[var(--foreground)]">
                        {inv.community.name}
                      </p>
                      <p className="truncate text-xs text-[var(--muted-foreground)]">
                        @{inv.inviter.handle}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      size="sm"
                      className="h-8 rounded-full px-3 text-xs"
                      onClick={() => respondInviteMutation.mutate({ id: inv.id, action: "accept" })}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {t("communities.actions.acceptInvite")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-full px-3 text-xs"
                      onClick={() => respondInviteMutation.mutate({ id: inv.id, action: "decline" })}
                    >
                      {t("communities.actions.declineInvite")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Signed-in: Your Communities Bunting Strip */}
        {user && (
          <section className="mt-7">
            <h2 className="mb-3 text-[15px] font-bold text-[var(--foreground)]">
              {t("communities.yourCommunities")}
            </h2>
            <div className="relative border-t-2 border-[var(--border-strong)] pt-0">
              <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2">
                {myCommunities.map((c) => (
                  <Link
                    key={c.id}
                    to="/c/$slug"
                    params={{ slug: c.slug }}
                    className="group relative flex w-20 shrink-0 flex-col items-center gap-1.5 text-center"
                  >
                    <div className="relative">
                      <CommunityPennant
                        name={c.name}
                        accent={c.accent}
                        avatarUrl={c.avatarUrl}
                        size="md"
                        className="transition-transform duration-150 group-hover:scale-[1.03]"
                      />
                      {c.hasUnread && (
                        <span
                          className="absolute -right-1 top-1 h-3 w-3 rounded-full bg-[var(--primary)] ring-2 ring-[var(--background)]"
                          aria-label={t("communities.feed.newBadge")}
                        />
                      )}
                    </div>
                    <span className="line-clamp-2 text-[11.5px] font-bold leading-tight text-[var(--foreground)]">
                      {c.name}
                    </span>
                  </Link>
                ))}
                <Link
                  to="/c/new"
                  className="group flex w-20 shrink-0 flex-col items-center gap-1.5 text-center text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  <span className="relative grid h-[68px] w-[52px] place-items-center">
                    <svg
                      width="52"
                      height="68"
                      viewBox="0 0 52 68"
                      aria-hidden="true"
                      className="absolute inset-0"
                    >
                      <path
                        d="M1 1h50v65L26 53 1 66z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeDasharray="4 4"
                      />
                    </svg>
                    <Plus className="relative -top-1.5 h-4 w-4" />
                  </span>
                  <span className="text-[11.5px] font-bold">{t("communities.createShort")}</span>
                </Link>
              </div>
            </div>
          </section>
        )}

        {/* Directory 2-column hairline list */}
        <section className="mt-6">
          {communities.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] px-6 py-14 text-center">
              <p className="text-base font-extrabold text-[var(--foreground)]">
                {t("communities.emptyDirectory")}
              </p>
              <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                {t("communities.emptyDirectorySub")}
              </p>
              <div className="mt-4 flex justify-center gap-2">
                {(search.q || search.category || search.city) && (
                  <Button
                    variant="outline"
                    className="rounded-full"
                    onClick={() => updateSearch({ q: undefined, category: undefined, city: undefined })}
                  >
                    {t("common.clearFilters")}
                  </Button>
                )}
                <Button asChild className="rounded-full">
                  <Link to="/c/new">
                    <Plus className="h-4 w-4" />
                    {t("communities.createAction")}
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-12">
              {communities.map((comm) => (
                <CommunityDirectoryRow key={comm.id} community={comm} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
