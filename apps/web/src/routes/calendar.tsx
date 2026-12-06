import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus, Copy, ExternalLink, Plus } from "lucide-react";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EventCard } from "@/components/EventCard";
import { Button } from "@/components/ui/button";
import { TicketCard } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/calendar")({
  component: CalendarPage,
});

function CalendarPage() {
  const { user, toast } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ["my-schedule", user?.id],
    queryFn: () => getApiClient().getMySchedule(),
    enabled: Boolean(user),
  });

  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <TicketCard className="p-8">
          <h1 className="font-display text-2xl font-extrabold">Your personal Festita calendar</h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Sign in to view all upcoming plans, invites, and get a live webcal subscription feed for Google, Apple, or Outlook Calendar.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth">Sign in</Link>
          </Button>
        </TicketCard>
      </div>
    );
  }

  const copyFeed = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast("Calendar feed URL copied", "success");
    } catch {
      toast("Copy the URL from the box", "default");
    }
  };

  return (
    <div>
      <section className="festita-stage border-b border-white/10">
        <div className="mx-auto flex max-w-5xl flex-col justify-between gap-4 px-4 py-6 sm:flex-row sm:items-end sm:px-6">
          <div>
            <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
              Calendar
            </h1>
            <p className="mt-1 text-sm text-[var(--stage-muted)]">
              Every event you mark Going stays synced automatically.
            </p>
          </div>
          <Button asChild>
            <Link to="/create">
              <Plus className="h-4 w-4" />
              Create event
            </Link>
          </Button>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      {/* Live Personal Calendar Subscription Card */}
      {data && (
        <TicketCard className="p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold">
                <CalendarPlus className="h-5 w-5 text-[var(--primary)]" />
                Live calendar subscription
              </h2>
              <p className="mt-1 max-w-xl text-xs text-[var(--muted-foreground)]">
                Subscribe once in Apple Calendar, Google Calendar, or Outlook. Whenever you join an event or a host updates a time, your calendar updates automatically.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button asChild size="sm" variant="going">
                <a href={data.webcalUrl}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in Calendar app
                </a>
              </Button>
              <Button size="sm" variant="outline" onClick={() => void copyFeed(data.calendarFeedUrl)}>
                <Copy className="h-3.5 w-3.5" />
                Copy .ics URL
              </Button>
            </div>
          </div>
          <div className="mt-3">
            <Input readOnly value={data.calendarFeedUrl} className="h-9 text-xs" />
          </div>
        </TicketCard>
      )}

      {isLoading || !data ? (
        <p className="py-12 text-center text-sm text-[var(--muted-foreground)]">
          Loading your schedule...
        </p>
      ) : (
        <Tabs defaultValue="upcoming" className="mt-6">
          <TabsList>
            <TabsTrigger value="upcoming">Upcoming ({data.upcoming.length})</TabsTrigger>
            <TabsTrigger value="hosting">Hosting ({data.hosting.length})</TabsTrigger>
            <TabsTrigger value="invited">Invited ({data.invited.length})</TabsTrigger>
            <TabsTrigger value="past">Past ({data.past.length})</TabsTrigger>
          </TabsList>

          {(["upcoming", "hosting", "invited", "past"] as const).map((key) => (
            <TabsContent key={key} value={key} className="space-y-3">
              {data[key].length === 0 ? (
                <div className="rounded-[var(--radius-poster)] border border-dashed border-[var(--border)] bg-[var(--card)] p-10 text-center">
                  <p className="text-sm font-semibold text-[var(--foreground)]">
                    No {key} plans yet.
                  </p>
                  <Button asChild size="sm" variant="outline" className="mt-3">
                    <Link to="/">Discover nearby events</Link>
                  </Button>
                </div>
              ) : (
                data[key].map((evt) => <EventCard key={evt.id} event={evt} />)
              )}
            </TabsContent>
          ))}
        </Tabs>
      )}
      </div>
    </div>
  );
}
