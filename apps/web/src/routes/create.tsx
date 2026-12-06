import * as React from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ImagePlus, Lock, MapPin, Plus, Search, Trash2, Users } from "lucide-react";
import {
  EVENT_CATEGORIES,
  EVENT_CATEGORY_LABELS,
  type EventCategory,
  type EventVisibility,
  type FriendCircleDto,
} from "@festita/shared";
import { festitaCoverPresets } from "@festita/design-tokens";
import { getApiClient } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { EventPosterArt } from "@/components/EventPosterArt";
import { Map, MapMarker, useMap } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { Card, TicketCard } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { DateCalendarPicker } from "@/components/ui/date-calendar-picker";

export const Route = createFileRoute("/create")({
  component: CreateEventPage,
});

function PickerCameraSync({ lat, lng }: { lat: number; lng: number }) {
  const { map } = useMap();
  React.useEffect(() => {
    map?.easeTo({ center: [lng, lat], zoom: 14, duration: 400 });
  }, [map, lat, lng]);
  return null;
}

function CreateEventPage() {
  const { user, toast } = useAuth();
  const navigate = useNavigate();

  const defaultStart = React.useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(19, 30, 0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }, []);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [category, setCategory] = React.useState<EventCategory>("house_party");
  const [coverPreset, setCoverPreset] = React.useState(festitaCoverPresets[0]!.id);
  const [coverUrl, setCoverUrl] = React.useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = React.useState(false);

  const [startsAt, setStartsAt] = React.useState(defaultStart);
  const [endsAt, setEndsAt] = React.useState("");
  const [venueName, setVenueName] = React.useState("");
  const [neighborhood, setNeighborhood] = React.useState("Pinheiros");
  const [address, setAddress] = React.useState("");
  const [accessInstructions, setAccessInstructions] = React.useState("");
  const [revealAddressOnRsvp, setRevealAddressOnRsvp] = React.useState(false);

  const [latitude, setLatitude] = React.useState(-23.5665);
  const [longitude, setLongitude] = React.useState(-46.6918);
  const [geoSearch, setGeoSearch] = React.useState("");
  const [searchingGeo, setSearchingGeo] = React.useState(false);

  const [visibility, setVisibility] = React.useState<EventVisibility>("public");
  const [capacity, setCapacity] = React.useState("");
  const [bringItems, setBringItems] = React.useState<{ label: string; quantity: string }[]>([
    { label: "Bags of ice", quantity: "2" },
  ]);
  const [newBringLabel, setNewBringLabel] = React.useState("");
  const [newBringQty, setNewBringQty] = React.useState("1");

  const [circles, setCircles] = React.useState<FriendCircleDto[]>([]);
  const [selectedCircles, setSelectedCircles] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    void getApiClient()
      .listCircles()
      .then((res) => setCircles(res.circles))
      .catch(() => {});
  }, [user]);

  const handleGeocode = async () => {
    if (!geoSearch.trim()) return;
    setSearchingGeo(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(geoSearch.trim())}`,
      );
      const list = (await resp.json()) as { lat: string; lon: string; display_name: string }[];
      const top = list[0];
      if (!top) {
        toast("Couldn't find that spot. Try clicking directly on the map.", "error");
        return;
      }
      setLatitude(Number(top.lat));
      setLongitude(Number(top.lon));
      if (!address) setAddress(top.display_name.split(",").slice(0, 2).join(","));
      toast("Map pin updated", "success");
    } catch {
      toast("Location lookup unavailable. Click the map to set your pin.", "error");
    } finally {
      setSearchingGeo(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await getApiClient().uploadCover(file, file.name);
      setCoverUrl(res.url);
      toast("Cover image uploaded", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Upload failed.", "error");
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast("Sign in to publish your event", "error");
      return;
    }
    setSubmitting(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await getApiClient().createEvent({
        title: title.trim(),
        description: description.trim(),
        category,
        coverUrl,
        coverPreset,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        timezone: tz,
        venueName: venueName.trim(),
        address: address.trim(),
        neighborhood: neighborhood.trim(),
        accessInstructions: accessInstructions.trim() || null,
        revealAddressOnRsvp,
        latitude,
        longitude,
        visibility,
        capacity: capacity ? Number(capacity) : null,
        cohostIds: [],
        initialBringItems: bringItems.filter((i) => i.label.trim()),
        inviteUserIds: [],
        inviteCircleIds: selectedCircles,
      });
      toast("Event published", "success");
      await navigate({ to: "/e/$slug", params: { slug: res.event.slug } });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't create event.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  if (!user) {
    return (
      <div className="bg-[var(--stage)] pb-4">
        <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
          <div className="festita-sheet px-4 py-16 text-center">
            <TicketCard className="mx-auto max-w-md p-8">
              <h1 className="font-display text-2xl font-extrabold">Sign in to host an event</h1>
              <p className="mt-2 text-sm text-[var(--muted-foreground)]">
                Create an account in seconds (or use the one-click demo account) to publish events, upload posters, and manage guest lists.
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/auth">Sign in or create account</Link>
              </Button>
            </TicketCard>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[var(--stage)] pb-4">
      <section className="festita-stage">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
          <h1 className="font-display text-3xl font-extrabold text-[var(--stage-foreground)]">
            Create event
          </h1>
          <p className="mt-1 text-sm text-[var(--stage-muted)]">
            Add a poster, pick a date, and publish your invite.
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-0 sm:px-3 lg:px-4">
        <div className="festita-sheet px-4 py-6 shadow-[0_24px_60px_rgba(0,0,0,0.22)] sm:px-6">
      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Cover Artwork Preview + Presets */}
        <div className="space-y-4 lg:col-span-5">
          <div className="overflow-hidden rounded-[var(--radius-ticket)] border border-[var(--border)] shadow-[var(--shadow-card)]">
            <div className="aspect-[16/10] w-full">
              <EventPosterArt
                coverUrl={coverUrl}
                coverPreset={coverPreset}
                title={title || "New Festita"}
              />
            </div>
          </div>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[var(--foreground)]">Poster style</p>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--secondary)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--border)]/50">
                <ImagePlus className="h-3.5 w-3.5" />
                {uploadingCover ? "Uploading..." : "Upload photo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {festitaCoverPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setCoverUrl(null);
                    setCoverPreset(preset.id);
                  }}
                  className={`rounded-xl border p-2 text-left text-xs font-semibold transition-all cursor-pointer ${
                    !coverUrl && coverPreset === preset.id
                      ? "border-[var(--primary)] ring-2 ring-[var(--primary)]/25"
                      : "border-[var(--border)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div
                    className="mb-1.5 h-8 w-full rounded-lg"
                    style={{
                      background: `linear-gradient(135deg, ${preset.bg} 0%, ${preset.bgEnd} 100%)`,
                    }}
                  />
                  <span className="block truncate">{preset.label}</span>
                </button>
              ))}
            </div>
          </Card>

          {/* Interactive Map Pin Drop */}
          <Card className="p-4">
            <p className="text-xs font-bold text-[var(--foreground)]">
              Pin the spot (search or click map)
            </p>
            <div className="mt-2 flex gap-2">
              <Input
                placeholder="Search street or park..."
                value={geoSearch}
                onChange={(e) => setGeoSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleGeocode();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleGeocode()}
                disabled={searchingGeo}
              >
                <Search className="h-4 w-4" />
              </Button>
            </div>
            <div className="mt-3 h-52 overflow-hidden rounded-[var(--radius-poster)] border border-[var(--border)]">
              <Map
                center={[longitude, latitude]}
                zoom={13.5}
                onMapClick={(coords) => {
                  setLatitude(Number(coords.latitude.toFixed(5)));
                  setLongitude(Number(coords.longitude.toFixed(5)));
                }}
              >
                <PickerCameraSync lat={latitude} lng={longitude} />
                <MapMarker longitude={longitude} latitude={latitude}>
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[var(--primary)] text-[var(--primary-foreground)] shadow-md">
                    <MapPin className="h-4 w-4" />
                  </div>
                </MapMarker>
              </Map>
            </div>
            <p className="tabular-nums mt-1.5 text-[11px] text-[var(--muted-foreground)]">
              Pin coordinates: {latitude.toFixed(4)}, {longitude.toFixed(4)}
            </p>
          </Card>
        </div>

        {/* Right: Event Details Form */}
        <div className="space-y-4 lg:col-span-7">
          <Card className="space-y-4 p-5">
            <div>
              <label className="mb-1.5 block text-xs font-bold">Event title</label>
              <Input
                required
                minLength={3}
                placeholder="e.g. Rooftop vinyl & natural wine"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-11 text-base font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <DateCalendarPicker
                label="Starts"
                value={startsAt}
                onChange={setStartsAt}
              />
              <DateCalendarPicker
                label="Ends (optional)"
                value={endsAt}
                onChange={setEndsAt}
                optional
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">Category</label>
              <div className="flex flex-wrap gap-1.5">
                {EVENT_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      category === cat
                        ? "border border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)] shadow-xs"
                        : "border border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50"
                    }`}
                  >
                    {EVENT_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold">Venue / spot name</label>
                <Input
                  required
                  placeholder="e.g. Terraço Pinheiros"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-bold">Neighborhood / area</label>
                <Input
                  required
                  placeholder="e.g. Pinheiros"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">Street address</label>
              <Input
                placeholder="Rua dos Pinheiros, 612 — Apt 14B"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">Entry / door instructions (optional)</label>
              <Input
                placeholder="Buzz 14B or look for the green gate"
                value={accessInstructions}
                onChange={(e) => setAccessInstructions(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-4 rounded-[var(--radius-poster)] border border-[var(--border)] bg-[var(--background)] p-3.5">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]" />
                <div>
                  <p className="text-sm font-bold text-[var(--foreground)]">
                    Unlock exact address only for confirmed guests
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Public map shows only the neighborhood until guests confirm they're going.
                  </p>
                </div>
              </div>
              <Switch checked={revealAddressOnRsvp} onCheckedChange={setRevealAddressOnRsvp} />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold">Details & vibe</label>
              <Textarea
                placeholder="What should people expect? Dress code, music, food, timing..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold">Who can discover it?</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: "public", label: "Public" },
                      { value: "friends", label: "Friends" },
                      { value: "invite_only", label: "Invite only" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVisibility(opt.value)}
                      className={`rounded-full border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        visibility === opt.value
                          ? "border-[var(--stage)] bg-[var(--stage)] text-[var(--stage-foreground)]"
                          : "border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--secondary)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold">
                  Max spots (auto-waitlist if full)
                </label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Unlimited"
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                />
              </div>
            </div>
          </Card>

          {/* Initial Bring List + Circle Invites */}
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="font-display text-base font-bold">Bring list (optional)</h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                Let guests claim drinks, ice, speakers, or snacks.
              </p>
              <div className="mt-2.5 space-y-2">
                {bringItems.map((item, idx) => (
                  <div
                    key={`${item.label}-${idx}`}
                    className="flex items-center justify-between rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--background)] px-3 py-1.5 text-sm"
                  >
                    <span>
                      {item.label} <span className="text-[var(--muted-foreground)]">({item.quantity})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setBringItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-[var(--muted-foreground)] hover:text-[var(--destructive)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <Input
                  placeholder="Add item..."
                  value={newBringLabel}
                  onChange={(e) => setNewBringLabel(e.target.value)}
                />
                <Input
                  placeholder="Qty"
                  value={newBringQty}
                  onChange={(e) => setNewBringQty(e.target.value)}
                  className="w-24"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    if (!newBringLabel.trim()) return;
                    setBringItems((prev) => [
                      ...prev,
                      { label: newBringLabel.trim(), quantity: newBringQty.trim() || "1" },
                    ]);
                    setNewBringLabel("");
                    setNewBringQty("1");
                  }}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {circles.length > 0 && (
              <div className="border-t border-[var(--border)] pt-4">
                <h2 className="flex items-center gap-1.5 font-display text-base font-bold">
                  <Users className="h-4 w-4 text-[var(--primary)]" />
                  Pre-invite Friend Circles
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {circles.map((c) => {
                    const active = selectedCircles.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelectedCircles((prev) =>
                            active ? prev.filter((id) => id !== c.id) : [...prev, c.id],
                          )
                        }
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "border-[var(--border)] bg-[var(--secondary)] text-[var(--foreground)] hover:bg-[var(--border)]/50"
                        }`}
                      >
                        {c.name} ({c.members.length})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>

          <Button type="submit" size="lg" disabled={submitting} className="w-full">
            {submitting ? "Publishing event..." : "Publish event"}
          </Button>
        </div>
      </form>
        </div>
      </div>
    </div>
  );
}
