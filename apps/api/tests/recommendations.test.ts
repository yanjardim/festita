import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  CampaignAnalyticsDto,
  DiscoveryMetaDto,
  EventCardDto,
  PromotionCampaignDto,
  UserInterestProfileDto,
} from "@festita/shared";
import { createDatabase, type DatabaseBundle } from "../src/db/client.js";
import { createApp } from "../src/app.js";

function futureIso(daysFromNow: number, hour = 20): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
}

describe("Recommendation, User Profiling & Self-Serve Promotion Engine", () => {
  let bundle: DatabaseBundle;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    bundle = await createDatabase({ inMemory: true });
    app = createApp({
      db: bundle.db,
      jwtSecret: "test-secret-key-for-festita-rec-tests-32b",
      publicWebUrl: "http://localhost:3000",
      publicApiUrl: "http://localhost:4000",
      uploadsDir: path.join(os.tmpdir(), "festita-rec-test-uploads"),
    });
  });

  afterAll(async () => {
    await bundle.close();
  });

  async function req(
    url: string,
    options: { method?: string; token?: string; anonId?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (options.token) headers.Authorization = `Bearer ${options.token}`;
    if (options.anonId) headers["x-festita-anon-id"] = options.anonId;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  async function registerUser(email: string, displayName: string, homeCity = "São Paulo") {
    const res = await req("/api/auth/sign-up/email", {
      method: "POST",
      body: { email, password: "password123", name: displayName, displayName, homeCity },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string };
    const token = res.headers.get("set-auth-token") ?? body.token;
    const meRes = await req("/api/v1/auth/me", { token });
    const { user } = (await meRes.json()) as { user: { id: string; email: string } };
    return { token, user };
  }

  async function createEvent(
    token: string,
    overrides: Record<string, unknown>,
  ): Promise<{ id: string; slug: string }> {
    const res = await req("/api/v1/events", {
      method: "POST",
      token,
      body: {
        title: "Sample Event",
        category: "community",
        startsAt: futureIso(3),
        venueName: "Casa Test",
        neighborhood: "Pinheiros",
        latitude: -23.5665,
        longitude: -46.6918,
        visibility: "public",
        ...overrides,
      },
    });
    expect(res.status).toBe(201);
    const { event } = (await res.json()) as { event: { id: string; slug: string } };
    return event;
  }

  it("filters out expired past events by default while keeping live & upcoming events", async () => {
    const host = await registerUser("rec-past@festita.com", "Past Host");
    const pastEvent = await createEvent(host.token, {
      title: "Expired Last Week Party",
      category: "music",
      startsAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    });
    const upcomingEvent = await createEvent(host.token, {
      title: "Upcoming Rooftop Jazz",
      category: "music",
      startsAt: futureIso(2),
    });

    const defaultRes = await req("/api/v1/events?time=all");
    expect(defaultRes.status).toBe(200);
    const defaultBody = (await defaultRes.json()) as { events: EventCardDto[]; meta: DiscoveryMetaDto };
    expect(defaultBody.events.some((e) => e.id === upcomingEvent.id)).toBe(true);
    expect(defaultBody.events.some((e) => e.id === pastEvent.id)).toBe(false);

    const withPastRes = await req("/api/v1/events?time=all&includePast=true");
    const withPastBody = (await withPastRes.json()) as { events: EventCardDto[] };
    expect(withPastBody.events.some((e) => e.id === pastEvent.id)).toBe(true);
  });

  it("ranks events by user explicit interests and behavioral trace, and hides dismissed events", async () => {
    const host = await registerUser("rec-host@festita.com", "Creator Host");
    const techFan = await registerUser("rec-tech@festita.com", "Tech Fan");

    // Create two events at the exact same future date/time: one sports, one tech
    const sameTime = futureIso(4, 19);
    const sportsEvt = await createEvent(host.token, {
      title: "Morning Run Club",
      category: "sports",
      neighborhood: "Ibirapuera",
      startsAt: sameTime,
    });
    const techEvt = await createEvent(host.token, {
      title: "AI & Indie Builders Night",
      category: "tech",
      neighborhood: "Jardins",
      startsAt: sameTime,
    });

    // Save explicit tech interest for techFan
    const putRes = await req("/api/v1/profile/interests", {
      method: "PUT",
      token: techFan.token,
      body: {
        categories: ["tech"],
        neighborhoods: ["Jardins"],
        timeSlots: ["weekday_evening"],
      },
    });
    expect(putRes.status).toBe(200);
    const { profile } = (await putRes.json()) as { profile: UserInterestProfileDto };
    expect(profile.explicitCategories).toEqual(["tech"]);
    expect(profile.topCategories[0]).toBe("tech");
    expect(profile.isColdStart).toBe(false);

    // Discovery should rank the tech event significantly above the sports event
    const discRes = await req("/api/v1/events?sort=recommended", { token: techFan.token });
    expect(discRes.status).toBe(200);
    const discBody = (await discRes.json()) as { events: EventCardDto[]; meta: DiscoveryMetaDto };
    expect(discBody.meta.personalized).toBe(true);
    const techIdx = discBody.events.findIndex((e) => e.id === techEvt.id);
    const sportsIdx = discBody.events.findIndex((e) => e.id === sportsEvt.id);
    expect(techIdx).toBeGreaterThanOrEqual(0);
    expect(sportsIdx).toBeGreaterThanOrEqual(0);
    expect(techIdx).toBeLessThan(sportsIdx);
    expect(discBody.events[techIdx]!.matchReasons).toContain("matches_interest");

    // Dismissing the sports event removes it from future discovery responses
    const dismissRes = await req("/api/v1/signals", {
      method: "POST",
      token: techFan.token,
      body: {
        signals: [
          {
            signalType: "dismiss",
            eventId: sportsEvt.id,
            surface: "discover",
            platform: "ios",
          },
        ],
      },
    });
    expect(dismissRes.status).toBe(201);

    const afterDismissRes = await req("/api/v1/events?sort=recommended", { token: techFan.token });
    const afterDismissBody = (await afterDismissRes.json()) as { events: EventCardDto[] };
    expect(afterDismissBody.events.some((e) => e.id === sportsEvt.id)).toBe(false);
  });

  it("traces anonymous cross-platform behavioral signals via x-festita-anon-id", async () => {
    const anonId = "anon_device_mobile_001";
    const host = await registerUser("rec-anon-host@festita.com", "Anon Host");
    const sameTime = futureIso(5, 20);
    const foodEvt = await createEvent(host.token, {
      title: "Natural Wine & Dumplings",
      category: "food_drink",
      neighborhood: "Vila Madalena",
      startsAt: sameTime,
    });
    const outdoorsEvt = await createEvent(host.token, {
      title: "Park Sketchbook Picnic",
      category: "outdoors",
      neighborhood: "Alto de Pinheiros",
      startsAt: sameTime,
    });

    // Record several views/clicks on food_drink for anonymous device
    const sigRes = await req("/api/v1/signals", {
      method: "POST",
      anonId,
      body: {
        signals: [
          { signalType: "view", eventId: foodEvt.id, surface: "event_detail", platform: "android" },
          { signalType: "click", eventId: foodEvt.id, surface: "discover", platform: "android" },
          { signalType: "save", eventId: foodEvt.id, surface: "event_detail", platform: "android" },
        ],
      },
    });
    expect(sigRes.status).toBe(201);

    const profileRes = await req("/api/v1/profile/interests", { anonId });
    expect(profileRes.status).toBe(200);
    const { profile } = (await profileRes.json()) as { profile: UserInterestProfileDto };
    expect(profile.isColdStart).toBe(false);
    expect(profile.topCategories[0]).toBe("food_drink");

    const discRes = await req("/api/v1/events?sort=recommended", { anonId });
    const { events } = (await discRes.json()) as { events: EventCardDto[] };
    const foodIdx = events.findIndex((e) => e.id === foodEvt.id);
    const outdoorsIdx = events.findIndex((e) => e.id === outdoorsEvt.id);
    expect(foodIdx).toBeGreaterThanOrEqual(0);
    expect(outdoorsIdx).toBeGreaterThanOrEqual(0);
    expect(foodIdx).toBeLessThan(outdoorsIdx);
  });

  it("runs self-serve campaigns end-to-end: auth guards, payment-ready activation, placement, idempotent metrics & RSVP attribution", async () => {
    const host = await registerUser("cmp-host@festita.com", "Campaign Host");
    const outsider = await registerUser("cmp-outsider@festita.com", "Outsider User");
    const viewer = await registerUser("cmp-viewer@festita.com", "Music Viewer");

    // Set viewer interests to music
    await req("/api/v1/profile/interests", {
      method: "PUT",
      token: viewer.token,
      body: { categories: ["music"], neighborhoods: ["Pinheiros"], timeSlots: ["weekend_night"] },
    });

    // Private event cannot be promoted
    const privateEvt = await createEvent(host.token, {
      title: "Private Birthday Dinner",
      category: "food_drink",
      visibility: "invite_only",
      startsAt: futureIso(3),
    });
    const privPromoRes = await req(`/api/v1/events/${privateEvt.slug}/campaigns`, {
      method: "POST",
      token: host.token,
      body: { tier: "boost_local" },
    });
    expect(privPromoRes.status).toBe(400);

    // Public event promotion
    const promoEvt = await createEvent(host.token, {
      title: "Midnight Vinyl Festival",
      category: "music",
      neighborhood: "Pinheiros",
      startsAt: futureIso(6),
    });

    // Outsider cannot create or view campaigns
    const forbiddenCreate = await req(`/api/v1/events/${promoEvt.slug}/campaigns`, {
      method: "POST",
      token: outsider.token,
      body: { tier: "boost_local" },
    });
    expect(forbiddenCreate.status).toBe(403);

    // Host launches a Featured Takeover campaign
    const createCmpRes = await req(`/api/v1/events/${promoEvt.slug}/campaigns`, {
      method: "POST",
      token: host.token,
      body: {
        name: "Vinyl Festival Launch",
        tagline: "Open decks + welcome drink",
        tier: "featured_takeover",
        targetCategories: ["music"],
        targetPlacements: ["landing", "discover", "calendar"],
      },
    });
    expect(createCmpRes.status).toBe(201);
    const { campaign } = (await createCmpRes.json()) as { campaign: PromotionCampaignDto };
    expect(campaign.status).toBe("active");
    expect(campaign.paymentStatus).toBe("demo_credited");
    expect(campaign.paymentProvider).toBe("self_serve_demo");
    expect(campaign.externalCheckoutId).toBeTruthy();
    expect(campaign.budgetCents).toBe(29900);

    // Landing feed surfaces the featured_takeover campaign in slot 0 with promotion metadata
    const landingRes = await req("/api/v1/events?sort=recommended&surface=landing", {
      token: viewer.token,
    });
    expect(landingRes.status).toBe(200);
    const landingBody = (await landingRes.json()) as {
      events: EventCardDto[];
      meta: DiscoveryMetaDto;
    };
    expect(landingBody.meta.promotedCount).toBeGreaterThanOrEqual(1);
    expect(landingBody.events[0]!.id).toBe(promoEvt.id);
    expect(landingBody.events[0]!.promotion?.campaignId).toBe(campaign.id);
    expect(landingBody.events[0]!.promotion?.tagline).toBe("Open decks + welcome drink");

    // Map placement was NOT enabled for this campaign, so map surface should NOT badge it as promoted
    const mapRes = await req("/api/v1/events?sort=recommended&surface=map", {
      token: viewer.token,
    });
    const mapBody = (await mapRes.json()) as { events: EventCardDto[] };
    const onMap = mapBody.events.find((e) => e.id === promoEvt.id);
    expect(onMap?.promotion).toBeNull();

    // Send duplicate impressions + 1 click in same hour -> ledger deduplicates impressions!
    await req("/api/v1/signals", {
      method: "POST",
      token: viewer.token,
      body: {
        signals: [
          {
            signalType: "impression",
            eventId: promoEvt.id,
            campaignId: campaign.id,
            surface: "discover",
            platform: "web",
          },
          {
            signalType: "impression",
            eventId: promoEvt.id,
            campaignId: campaign.id,
            surface: "discover",
            platform: "web",
          },
          {
            signalType: "click",
            eventId: promoEvt.id,
            campaignId: campaign.id,
            surface: "discover",
            platform: "web",
          },
        ],
      },
    });

    // Viewer RSVPs Going -> automatically attributes 1 RSVP conversion to campaign!
    const rsvpRes = await req(`/api/v1/events/${promoEvt.slug}/rsvp`, {
      method: "POST",
      token: viewer.token,
      body: { status: "going", plusOnes: 0 },
    });
    expect(rsvpRes.status).toBe(200);

    // Verify campaign analytics reflect deduped impression (1), click (1), RSVP (1), 100% CTR
    const analyticsRes = await req(`/api/v1/campaigns/${campaign.id}/analytics`, {
      token: host.token,
    });
    expect(analyticsRes.status).toBe(200);
    const analytics = (await analyticsRes.json()) as CampaignAnalyticsDto;
    expect(analytics.campaign.impressionsCount).toBe(1);
    expect(analytics.campaign.clicksCount).toBe(1);
    expect(analytics.campaign.rsvpsCount).toBe(1);
    expect(analytics.campaign.ctr).toBe(100);
    expect(analytics.campaign.rsvpRate).toBe(100);
    expect(analytics.byPlatform.web.impressions).toBe(1);
    expect(analytics.byPlatform.web.clicks).toBe(1);

    // Pausing campaign immediately stops delivery
    const pauseRes = await req(`/api/v1/campaigns/${campaign.id}`, {
      method: "PATCH",
      token: host.token,
      body: { status: "paused" },
    });
    expect(pauseRes.status).toBe(200);
    const afterPauseRes = await req("/api/v1/events?sort=recommended&surface=landing", {
      token: viewer.token,
    });
    const afterPauseBody = (await afterPauseRes.json()) as { events: EventCardDto[] };
    const pausedEvt = afterPauseBody.events.find((e) => e.id === promoEvt.id);
    expect(pausedEvt?.promotion).toBeNull();
  });
});
