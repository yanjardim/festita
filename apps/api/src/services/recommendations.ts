import { desc, eq, gte, inArray, or } from "drizzle-orm";
import {
  EVENT_CATEGORIES,
  PREFERRED_TIME_SLOTS,
  haversineKm,
  type CampaignPlacement,
  type DiscoveryMetaDto,
  type DiscoverySort,
  type DiscoverySurface,
  type EventCardDto,
  type EventCategory,
  type MatchReasonCode,
  type PreferredTimeSlot,
  type PromotionCampaignDto,
  type SignalType,
  type TrackSignalInput,
  type UpdateInterestsInput,
  type UserInterestProfileDto,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  eventComments,
  eventPollVotes,
  eventPolls,
  events,
  promotionCampaigns,
  rsvps,
  userInterests,
  userSignals,
  users,
} from "../db/schema.js";
import { newId } from "../lib/auth.js";
import { getDeliverableCampaigns, recordCampaignAttribution } from "./campaigns.js";

const SIGNAL_HALF_LIFE_DAYS = 21;
const SIGNAL_LOOKBACK_DAYS = 90;

const SIGNAL_WEIGHTS: Record<SignalType, number> = {
  rsvp_going: 1.35,
  save: 0.85,
  share: 0.75,
  rsvp_maybe: 0.55,
  click: 0.45,
  view: 0.35,
  category_filter: 0.25,
  search: 0.2,
  impression: 0.02,
  rsvp_cant_go: -0.65,
  dismiss: -1.6,
};

function parseJsonArray<T extends string>(raw: string | null | undefined, allowed?: readonly T[]): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const allowedSet = allowed ? new Set<string>(allowed) : null;
    return parsed.filter(
      (item): item is T => typeof item === "string" && (!allowedSet || allowedSet.has(item)),
    );
  } catch {
    return [];
  }
}

export function timeDecayWeight(occurredAt: Date, now: Date, halfLifeDays = SIGNAL_HALF_LIFE_DAYS): number {
  const ageDays = Math.max(0, (now.getTime() - occurredAt.getTime()) / (1000 * 60 * 60 * 24));
  return Math.pow(0.5, ageDays / halfLifeDays);
}

export function classifyEventTimeSlot(isoOrDate: string | Date): PreferredTimeSlot {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  const day = d.getDay(); // 0=Sun, 5=Fri, 6=Sat
  const hour = d.getHours();
  const isWeekend = day === 0 || day === 6 || (day === 5 && hour >= 18);
  const isEvening = hour >= 18 || hour < 4;
  if (isWeekend) {
    return isEvening ? "weekend_night" : "weekend_day";
  }
  return isEvening ? "weekday_evening" : "weekday_day";
}

export interface ComputedViewerProfile {
  dto: UserInterestProfileDto;
  homeCity: string | null;
  dismissedEventIds: Set<string>;
  neighborhoodWeights: Map<string, number>;
}

function emptyCategoryScores(): Record<EventCategory, number> {
  const scores = {} as Record<EventCategory, number>;
  for (const cat of EVENT_CATEGORIES) scores[cat] = 0;
  return scores;
}

/**
 * Builds a unified interest profile for either an authenticated user or an
 * anonymous browser/device (`anonId`) by combining:
 * 1. Explicit interests saved on their profile
 * 2. First-party commitment signals (RSVPs, hosted events, comments, poll votes)
 * 3. Cross-platform behavioral trace (`user_signals`: views, clicks, saves, filters, dismissals)
 */
export async function computeViewerInterestProfile(
  db: AppDb,
  viewerUserId: string | null,
  anonId: string | null = null,
  now = new Date(),
): Promise<ComputedViewerProfile> {
  const rawCategoryScores = emptyCategoryScores();
  const rawNeighborhoodScores = new Map<string, number>();
  const dismissedEventIds = new Set<string>();
  let explicitCategories: EventCategory[] = [];
  let explicitNeighborhoods: string[] = [];
  let explicitTimeSlots: PreferredTimeSlot[] = [];
  let updatedAt: string | null = null;
  let homeCity: string | null = null;
  let signalCount = 0;

  const lookbackDate = new Date(now.getTime() - SIGNAL_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  const addCategoryWeight = (cat: string | null | undefined, weight: number) => {
    if (!cat || !(cat in rawCategoryScores)) return;
    rawCategoryScores[cat as EventCategory] += weight;
  };

  const addNeighborhoodWeight = (neighborhood: string | null | undefined, weight: number) => {
    const key = neighborhood?.trim().toLowerCase();
    if (!key) return;
    rawNeighborhoodScores.set(key, (rawNeighborhoodScores.get(key) ?? 0) + weight);
  };

  // 1. Load explicit profile interests + homeCity
  if (viewerUserId) {
    const [[userRow], [interestRow]] = await Promise.all([
      db.select({ homeCity: users.homeCity }).from(users).where(eq(users.id, viewerUserId)).limit(1),
      db.select().from(userInterests).where(eq(userInterests.userId, viewerUserId)).limit(1),
    ]);
    homeCity = userRow?.homeCity ?? null;
    if (interestRow) {
      explicitCategories = parseJsonArray<EventCategory>(interestRow.categoriesJson, EVENT_CATEGORIES);
      explicitNeighborhoods = parseJsonArray<string>(interestRow.neighborhoodsJson);
      explicitTimeSlots = parseJsonArray<PreferredTimeSlot>(
        interestRow.timeSlotsJson,
        PREFERRED_TIME_SLOTS,
      );
      updatedAt = interestRow.updatedAt.toISOString();

      for (const cat of explicitCategories) {
        addCategoryWeight(cat, 1.4);
        signalCount += 1;
      }
      for (const hood of explicitNeighborhoods) {
        addNeighborhoodWeight(hood, 1.0);
      }
    }

    // 2. First-party engagement already stored in Festita (RSVPs, hosted events, comments, polls)
    const [userRsvps, hostedEvents, userComments, userPollVotes] = await Promise.all([
      db.select().from(rsvps).where(eq(rsvps.userId, viewerUserId)),
      db
        .select({
          id: events.id,
          category: events.category,
          neighborhood: events.neighborhood,
          createdAt: events.createdAt,
        })
        .from(events)
        .where(eq(events.hostId, viewerUserId)),
      db
        .select({ eventId: eventComments.eventId, createdAt: eventComments.createdAt })
        .from(eventComments)
        .where(eq(eventComments.authorId, viewerUserId)),
      db
        .select({ pollId: eventPollVotes.pollId, createdAt: eventPollVotes.createdAt })
        .from(eventPollVotes)
        .where(eq(eventPollVotes.userId, viewerUserId)),
    ]);

    const engagedEventIds = new Set<string>();
    for (const r of userRsvps) engagedEventIds.add(r.eventId);
    for (const cm of userComments) engagedEventIds.add(cm.eventId);

    const pollIds = [...new Set(userPollVotes.map((v) => v.pollId))];
    const pollRows =
      pollIds.length > 0
        ? await db
            .select({ id: eventPolls.id, eventId: eventPolls.eventId })
            .from(eventPolls)
            .where(inArray(eventPolls.id, pollIds))
        : [];
    const pollToEvent = new Map(pollRows.map((p) => [p.id, p.eventId]));
    for (const p of pollRows) engagedEventIds.add(p.eventId);

    const engagedEvents =
      engagedEventIds.size > 0
        ? await db
            .select({
              id: events.id,
              category: events.category,
              neighborhood: events.neighborhood,
            })
            .from(events)
            .where(inArray(events.id, [...engagedEventIds]))
        : [];
    const eventMetaMap = new Map(engagedEvents.map((e) => [e.id, e]));

    for (const hosted of hostedEvents) {
      const decay = timeDecayWeight(hosted.createdAt, now, 45);
      addCategoryWeight(hosted.category, 1.5 * decay);
      addNeighborhoodWeight(hosted.neighborhood, 0.9 * decay);
      signalCount += 1;
    }

    for (const r of userRsvps) {
      const meta = eventMetaMap.get(r.eventId);
      if (!meta) continue;
      const decay = timeDecayWeight(r.updatedAt, now, 30);
      const base =
        r.status === "going" || r.status === "waitlisted"
          ? 1.25
          : r.status === "maybe"
            ? 0.55
            : -0.6;
      addCategoryWeight(meta.category, base * decay);
      if (base > 0) addNeighborhoodWeight(meta.neighborhood, 0.7 * decay);
      signalCount += 1;
    }

    for (const cm of userComments) {
      const meta = eventMetaMap.get(cm.eventId);
      if (!meta) continue;
      const decay = timeDecayWeight(cm.createdAt, now);
      addCategoryWeight(meta.category, 0.35 * decay);
      signalCount += 1;
    }

    for (const vote of userPollVotes) {
      const eid = pollToEvent.get(vote.pollId);
      const meta = eid ? eventMetaMap.get(eid) : undefined;
      if (!meta) continue;
      const decay = timeDecayWeight(vote.createdAt, now);
      addCategoryWeight(meta.category, 0.3 * decay);
      signalCount += 1;
    }
  }

  // 3. Cross-platform behavioral trace from `user_signals`
  const signalWhere =
    viewerUserId && anonId
      ? or(eq(userSignals.userId, viewerUserId), eq(userSignals.anonId, anonId))
      : viewerUserId
        ? eq(userSignals.userId, viewerUserId)
        : anonId
          ? eq(userSignals.anonId, anonId)
          : null;

  if (signalWhere) {
    const rows = await db
      .select()
      .from(userSignals)
      .where(signalWhere)
      .orderBy(desc(userSignals.createdAt))
      .limit(400);

    for (const row of rows) {
      if (row.createdAt < lookbackDate) continue;
      if (row.signalType === "dismiss" && row.eventId) {
        dismissedEventIds.add(row.eventId);
      }
      const weight = SIGNAL_WEIGHTS[row.signalType as SignalType] ?? 0;
      if (weight === 0) continue;
      const decay = timeDecayWeight(row.createdAt, now);
      addCategoryWeight(row.category, weight * decay);
      if (weight > 0) {
        addNeighborhoodWeight(row.neighborhood, weight * 0.55 * decay);
      }
      if (row.signalType !== "impression") {
        signalCount += 1;
      }
    }
  }

  // Normalize category scores into [0, 1] using max positive score
  const normalizedScores = emptyCategoryScores();
  const maxCat = Math.max(
    0.001,
    ...Object.values(rawCategoryScores).map((v) => Math.max(0, v)),
  );
  for (const cat of EVENT_CATEGORIES) {
    const raw = rawCategoryScores[cat];
    normalizedScores[cat] =
      raw <= 0 ? 0 : Number(Math.min(1, raw / Math.max(maxCat, 1.2)).toFixed(3));
  }

  const topCategories = [...EVENT_CATEGORIES]
    .filter((cat) => normalizedScores[cat] >= 0.18)
    .sort((a, b) => normalizedScores[b] - normalizedScores[a])
    .slice(0, 4);

  const normalizedNeighborhoods = new Map<string, number>();
  const maxHood = Math.max(0.001, ...[...rawNeighborhoodScores.values()].map((v) => Math.max(0, v)));
  for (const [hood, raw] of rawNeighborhoodScores.entries()) {
    if (raw > 0) {
      normalizedNeighborhoods.set(hood, Math.min(1, raw / Math.max(maxHood, 1.0)));
    }
  }

  const topNeighborhoods = [...normalizedNeighborhoods.entries()]
    .filter(([, score]) => score >= 0.25)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([hood]) => hood);

  const isColdStart = signalCount === 0 && explicitCategories.length === 0;

  return {
    dto: {
      explicitCategories,
      explicitNeighborhoods,
      explicitTimeSlots,
      categoryScores: normalizedScores,
      topCategories,
      topNeighborhoods,
      signalCount,
      isColdStart,
      updatedAt,
    },
    homeCity,
    dismissedEventIds,
    neighborhoodWeights: normalizedNeighborhoods,
  };
}

export async function saveExplicitUserInterests(
  db: AppDb,
  userId: string,
  input: UpdateInterestsInput,
): Promise<UserInterestProfileDto> {
  const uniqueCategories = [...new Set(input.categories)];
  const uniqueNeighborhoods = [
    ...new Set(input.neighborhoods.map((n) => n.trim()).filter(Boolean)),
  ];
  const uniqueSlots = [...new Set(input.timeSlots)];
  const now = new Date();

  await db
    .insert(userInterests)
    .values({
      userId,
      categoriesJson: JSON.stringify(uniqueCategories),
      neighborhoodsJson: JSON.stringify(uniqueNeighborhoods),
      timeSlotsJson: JSON.stringify(uniqueSlots),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userInterests.userId,
      set: {
        categoriesJson: JSON.stringify(uniqueCategories),
        neighborhoodsJson: JSON.stringify(uniqueNeighborhoods),
        timeSlotsJson: JSON.stringify(uniqueSlots),
        updatedAt: now,
      },
    });

  const computed = await computeViewerInterestProfile(db, userId, null, now);
  return computed.dto;
}

export async function recordUserSignals(
  db: AppDb,
  params: {
    userId: string | null;
    anonId: string | null;
    signals: TrackSignalInput[];
  },
): Promise<number> {
  if (params.signals.length === 0) return 0;

  // Hydrate missing category/neighborhood from referenced events so signals always enrich taste profiles
  const eventIds = [
    ...new Set(params.signals.map((s) => s.eventId).filter((id): id is string => Boolean(id))),
  ];
  const eventRows =
    eventIds.length > 0
      ? await db
          .select({
            id: events.id,
            category: events.category,
            neighborhood: events.neighborhood,
          })
          .from(events)
          .where(inArray(events.id, eventIds))
      : [];
  const eventMap = new Map(eventRows.map((e) => [e.id, e]));

  const now = new Date();
  const rowsToInsert: (typeof userSignals.$inferInsert)[] = [];
  const campaignTouches: Array<{
    campaignId: string;
    eventId: string;
    kind: "impression" | "click";
    surface: string;
    platform: string;
  }> = [];

  for (const sig of params.signals) {
    const evtMeta = sig.eventId ? eventMap.get(sig.eventId) : undefined;
    // Ignore dangling eventIds so FK constraint never rejects a whole batch
    const validEventId = evtMeta ? evtMeta.id : null;
    const category = sig.category ?? evtMeta?.category ?? null;
    const neighborhood = sig.neighborhood ?? evtMeta?.neighborhood ?? null;
    const effectiveAnonId = sig.anonId ?? params.anonId;

    rowsToInsert.push({
      id: newId("sig"),
      userId: params.userId,
      anonId: effectiveAnonId,
      eventId: validEventId,
      campaignId: sig.campaignId ?? null,
      signalType: sig.signalType,
      category,
      neighborhood,
      surface: sig.surface,
      platform: sig.platform,
      metadataJson: sig.metadata ? JSON.stringify(sig.metadata) : null,
      createdAt: now,
    });

    if (
      sig.campaignId &&
      validEventId &&
      (sig.signalType === "impression" || sig.signalType === "click")
    ) {
      campaignTouches.push({
        campaignId: sig.campaignId,
        eventId: validEventId,
        kind: sig.signalType,
        surface: sig.surface,
        platform: sig.platform,
      });
    }
  }

  if (rowsToInsert.length > 0) {
    // Strip campaignId if a stale campaign was deleted so insert never fails
    const campaignIds = [
      ...new Set(rowsToInsert.map((r) => r.campaignId).filter((id): id is string => Boolean(id))),
    ];
    let validCampaignIds = new Set<string>();
    if (campaignIds.length > 0) {
      const existingCampaigns = await db
        .select({ id: promotionCampaigns.id })
        .from(promotionCampaigns)
        .where(inArray(promotionCampaigns.id, campaignIds));
      validCampaignIds = new Set(existingCampaigns.map((c) => c.id));
    }

    const sanitized = rowsToInsert.map((r) => ({
      ...r,
      campaignId: r.campaignId && validCampaignIds.has(r.campaignId) ? r.campaignId : null,
    }));
    await db.insert(userSignals).values(sanitized);

    const viewerKey = params.userId ?? params.anonId ?? "anonymous";
    for (const touch of campaignTouches) {
      if (!validCampaignIds.has(touch.campaignId)) continue;
      await recordCampaignAttribution(db, {
        campaignId: touch.campaignId,
        eventId: touch.eventId,
        kind: touch.kind,
        viewerKey,
        surface: touch.surface,
        platform: touch.platform,
        now,
      });
    }
  }

  return rowsToInsert.length;
}

// --- Pure Scoring & Campaign Blending Engine (Easy to unit test!) ---

export interface ScoredEventResult {
  card: EventCardDto;
  organicScore: number;
  reasons: MatchReasonCode[];
}

export function scoreEventCardForViewer(
  card: EventCardDto,
  profile: ComputedViewerProfile,
  friendIds: Set<string>,
  now = new Date(),
): ScoredEventResult {
  const reasons: MatchReasonCode[] = [];
  let score = 0;

  // 1. Category affinity (0 - 32 pts)
  const catAffinity = profile.dto.categoryScores[card.category] ?? 0;
  if (!profile.dto.isColdStart && catAffinity > 0) {
    score += catAffinity * 32;
    if (catAffinity >= 0.45) {
      reasons.push("matches_interest");
    }
  } else if (profile.dto.isColdStart) {
    // Neutral baseline so cold-start users rank by social, proximity, timing, and momentum
    score += 12;
  }

  // 2. Social graph signal (0 - 30 pts)
  const friendsCount = card.friendsGoing.length;
  if (friendsCount > 0) {
    const socialPts = friendsCount === 1 ? 18 : friendsCount === 2 ? 25 : 30;
    score += socialPts;
    reasons.push("friends_going");
  }
  if (friendIds.has(card.host.id)) {
    score += 6;
    if (!reasons.includes("friends_going")) {
      reasons.push("hosted_by_friend");
    }
  }

  // 3. Geo proximity & neighborhood affinity (0 - 18 pts)
  let geoPts = 0;
  if (card.distanceKm !== null && Number.isFinite(card.distanceKm)) {
    const proximity = Math.exp(-card.distanceKm / 8); // ~1.0 at 0km, ~0.53 at 5km, ~0.29 at 10km
    geoPts += proximity * 12;
    if (card.distanceKm <= 3.5) {
      reasons.push("near_you");
    }
  }
  const hoodAffinity = profile.neighborhoodWeights.get(card.neighborhood.trim().toLowerCase()) ?? 0;
  if (hoodAffinity > 0) {
    geoPts += hoodAffinity * 8;
    if (hoodAffinity >= 0.4 && !reasons.includes("near_you")) {
      reasons.push("in_your_neighborhood");
    }
  }
  score += Math.min(18, geoPts);

  // 4. Temporal urgency & preferred time slot (0 - 14 pts)
  const hoursUntil = (new Date(card.startsAt).getTime() - now.getTime()) / (1000 * 60 * 60);
  if (hoursUntil >= -3 && hoursUntil <= 24) {
    score += 11;
    reasons.push("happening_soon");
  } else if (hoursUntil > 24 && hoursUntil <= 72) {
    score += 8.5;
  } else if (hoursUntil > 72 && hoursUntil <= 168) {
    score += 6;
  } else if (hoursUntil > 168) {
    score += Math.max(1, 5 - (hoursUntil - 168) / 168);
  }

  if (profile.dto.explicitTimeSlots.length > 0) {
    const slot = classifyEventTimeSlot(card.startsAt);
    if (profile.dto.explicitTimeSlots.includes(slot)) {
      score += 3;
    }
  }

  // 5. Community momentum & available spots (0 - 10 pts)
  const momentum = Math.min(10, Math.log2(1 + card.goingCount) * 3.1);
  score += momentum;
  if (card.goingCount >= 3 && reasons.length < 2) {
    reasons.push("trending");
  }

  // Penalize full/waitlisted events slightly unless friends are going
  if (card.capacity !== null && card.goingCount >= card.capacity && friendsCount === 0) {
    score -= 6;
  }

  // Demote events viewer explicitly said "cant_go" to
  if (card.myRsvpStatus === "cant_go") {
    score -= 35;
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return {
    card,
    organicScore: clamped,
    reasons: reasons.slice(0, 2),
  };
}

export function evaluateCampaignAudienceMatch(
  campaign: PromotionCampaignDto,
  card: EventCardDto,
  profile: ComputedViewerProfile,
  surface: DiscoverySurface,
  viewerCenter?: { lat: number; lng: number },
): { eligible: boolean; auctionScore: number } {
  // Only public events may be promoted
  if (card.visibility !== "public" || card.status !== "published") {
    return { eligible: false, auctionScore: 0 };
  }

  // Placement match (map "friends" or "event_detail" conservatively to discover if needed)
  const placementKey: CampaignPlacement | null =
    surface === "discover" || surface === "landing" || surface === "map" || surface === "calendar"
      ? surface
      : null;
  if (placementKey && !campaign.targetPlacements.includes(placementKey)) {
    return { eligible: false, auctionScore: 0 };
  }

  // Geo radius targeting check (if both campaign radius & viewer center exist)
  if (campaign.targetRadiusKm !== null && viewerCenter) {
    const dist = haversineKm(viewerCenter.lat, viewerCenter.lng, card.latitude, card.longitude);
    if (dist > campaign.targetRadiusKm) {
      return { eligible: false, auctionScore: 0 };
    }
  }

  // City targeting check (if viewer has a homeCity and campaign specifies one)
  if (campaign.targetCity && profile.homeCity) {
    const targetNorm = campaign.targetCity.trim().toLowerCase();
    const userNorm = profile.homeCity.trim().toLowerCase();
    if (targetNorm && userNorm && !userNorm.includes(targetNorm) && !targetNorm.includes(userNorm)) {
      return { eligible: false, auctionScore: 0 };
    }
  }

  // Audience interest alignment (0.35 baseline for cold-start or broad match, up to 1.0 for direct interest hit)
  const effectiveCategories =
    campaign.targetCategories.length > 0 ? campaign.targetCategories : [card.category];

  let interestMatch = profile.dto.isColdStart ? 0.6 : 0.3;
  if (!profile.dto.isColdStart) {
    const bestCatAffinity = Math.max(
      0,
      ...effectiveCategories.map((c) => profile.dto.categoryScores[c] ?? 0),
    );
    interestMatch = Math.max(interestMatch, 0.35 + bestCatAffinity * 0.65);
  }

  // Neighborhood match boost
  let neighborhoodBoost = 1.0;
  if (campaign.targetNeighborhoods.length > 0) {
    const matchedHood = campaign.targetNeighborhoods.some(
      (h) => (profile.neighborhoodWeights.get(h.trim().toLowerCase()) ?? 0) > 0,
    );
    if (matchedHood) neighborhoodBoost = 1.2;
  }

  // Pacing factor: favor campaigns that still have room under their maxImpressions cap
  let pacingFactor = 1.0;
  if (campaign.maxImpressions !== null && campaign.maxImpressions > 0) {
    const deliveredRatio = campaign.impressionsCount / campaign.maxImpressions;
    pacingFactor = Math.max(0.4, 1 - deliveredRatio * 0.45);
  }

  const auctionScore = campaign.priorityWeight * interestMatch * neighborhoodBoost * pacingFactor * 100;
  return { eligible: true, auctionScore };
}

/**
 * Ranks organic events and fairly blends eligible promoted events into curated
 * slots while preserving category diversity and avoiding spammy density.
 */
export async function rankAndBlendDiscoveryEvents(
  db: AppDb,
  params: {
    cards: EventCardDto[];
    viewerUserId: string | null;
    anonId: string | null;
    friendIds: Set<string>;
    sort: DiscoverySort;
    surface: DiscoverySurface;
    center?: { lat: number; lng: number };
    limit: number;
    now?: Date;
  },
): Promise<{ events: EventCardDto[]; meta: DiscoveryMetaDto }> {
  const now = params.now ?? new Date();
  const profile = await computeViewerInterestProfile(
    db,
    params.viewerUserId,
    params.anonId,
    now,
  );

  // Filter out events the viewer explicitly dismissed
  const visibleCards = params.cards.filter((c) => !profile.dismissedEventIds.has(c.id));
  if (visibleCards.length === 0) {
    return {
      events: [],
      meta: {
        personalized: !profile.dto.isColdStart,
        sort: params.sort,
        promotedCount: 0,
        topCategories: profile.dto.topCategories,
      },
    };
  }

  const activeCampaignsByEvent = await getDeliverableCampaigns(
    db,
    visibleCards.map((c) => c.id),
    now,
  );

  // Score every organic card
  const scored = visibleCards.map((card) => {
    const res = scoreEventCardForViewer(card, profile, params.friendIds, now);
    const activeCmp = activeCampaignsByEvent.get(card.id);
    const campaignEval = activeCmp
      ? evaluateCampaignAudienceMatch(activeCmp.dto, card, profile, params.surface, params.center)
      : null;

    const promotion =
      activeCmp && campaignEval?.eligible
        ? {
            campaignId: activeCmp.dto.id,
            tier: activeCmp.dto.tier,
            tagline: activeCmp.dto.tagline,
            isPromoted: true as const,
          }
        : null;

    const matchReasons: MatchReasonCode[] = promotion
      ? (["promoted", ...res.reasons.filter((r) => r !== "promoted")].slice(0, 2) as MatchReasonCode[])
      : res.reasons;

    return {
      card: {
        ...card,
        relevanceScore: res.organicScore,
        matchReasons,
        promotion,
      },
      organicScore: res.organicScore,
      campaignAuctionScore: campaignEval?.eligible ? campaignEval.auctionScore : 0,
      tier: activeCmp?.dto.tier ?? null,
    };
  });

  // Non-recommended sorts keep deterministic ordering while still attaching promotion badges & scores!
  if (params.sort === "soonest") {
    scored.sort(
      (a, b) => new Date(a.card.startsAt).getTime() - new Date(b.card.startsAt).getTime(),
    );
    const finalList = scored.slice(0, params.limit).map((s) => s.card);
    return {
      events: finalList,
      meta: {
        personalized: !profile.dto.isColdStart,
        sort: params.sort,
        promotedCount: finalList.filter((e) => Boolean(e.promotion)).length,
        topCategories: profile.dto.topCategories,
      },
    };
  }

  if (params.sort === "nearby") {
    scored.sort((a, b) => {
      const da = a.card.distanceKm ?? 99999;
      const dbDist = b.card.distanceKm ?? 99999;
      if (da !== dbDist) return da - dbDist;
      return b.organicScore - a.organicScore;
    });
    const finalList = scored.slice(0, params.limit).map((s) => s.card);
    return {
      events: finalList,
      meta: {
        personalized: !profile.dto.isColdStart,
        sort: params.sort,
        promotedCount: finalList.filter((e) => Boolean(e.promotion)).length,
        topCategories: profile.dto.topCategories,
      },
    };
  }

  if (params.sort === "popular") {
    scored.sort((a, b) => {
      if (b.card.goingCount !== a.card.goingCount) return b.card.goingCount - a.card.goingCount;
      return b.organicScore - a.organicScore;
    });
    const finalList = scored.slice(0, params.limit).map((s) => s.card);
    return {
      events: finalList,
      meta: {
        personalized: !profile.dto.isColdStart,
        sort: params.sort,
        promotedCount: finalList.filter((e) => Boolean(e.promotion)).length,
        topCategories: profile.dto.topCategories,
      },
    };
  }

  // --- "recommended" mode: relevance + diversity + fair promoted slot blending ---
  const promotedPool = scored
    .filter((s) => Boolean(s.card.promotion))
    .sort((a, b) => b.campaignAuctionScore + b.organicScore * 0.4 - (a.campaignAuctionScore + a.organicScore * 0.4));

  const organicPool = scored
    .filter((s) => !s.card.promotion)
    .sort((a, b) => {
      if (b.organicScore !== a.organicScore) return b.organicScore - a.organicScore;
      return new Date(a.card.startsAt).getTime() - new Date(b.card.startsAt).getTime();
    });

  // Gentle diversity pass on organic pool: avoid 3 consecutive events of the exact same category when alternatives exist
  const diversifiedOrganic: typeof organicPool = [];
  const remainingOrganic = [...organicPool];
  while (remainingOrganic.length > 0) {
    const lastTwoSame =
      diversifiedOrganic.length >= 2 &&
      diversifiedOrganic[diversifiedOrganic.length - 1]!.card.category ===
        diversifiedOrganic[diversifiedOrganic.length - 2]!.card.category;
    const avoidCat = lastTwoSame
      ? diversifiedOrganic[diversifiedOrganic.length - 1]!.card.category
      : null;

    let pickIdx = 0;
    if (avoidCat) {
      const altIdx = remainingOrganic.findIndex(
        (item, idx) => idx < 5 && item.card.category !== avoidCat,
      );
      if (altIdx > 0) pickIdx = altIdx;
    }
    diversifiedOrganic.push(remainingOrganic.splice(pickIdx, 1)[0]!);
  }

  // Blend promoted items into curated positions without overwhelming organic results:
  // - featured_takeover or landing surface: slot 0 if top promoted is high tier
  // - otherwise: slot 1, then every 4th slot (5, 9, ...), max ~35% of returned feed
  const maxPromotedSlots = Math.max(
    promotedPool.length > 0 ? 1 : 0,
    Math.ceil(Math.min(params.limit, scored.length) * 0.35),
  );
  const selectedPromoted = promotedPool.slice(0, maxPromotedSlots);

  const promotedSlotIndices: number[] = [];
  if (selectedPromoted.length > 0) {
    const firstIsTakeover =
      selectedPromoted[0]!.tier === "featured_takeover" || params.surface === "landing";
    promotedSlotIndices.push(firstIsTakeover ? 0 : Math.min(1, diversifiedOrganic.length));
    let nextSlot = firstIsTakeover ? 3 : 5;
    for (let i = 1; i < selectedPromoted.length; i++) {
      promotedSlotIndices.push(nextSlot);
      nextSlot += 4;
    }
  }

  const finalList: EventCardDto[] = [];
  let orgIdx = 0;
  let promoIdx = 0;
  const totalTarget = Math.min(params.limit, diversifiedOrganic.length + selectedPromoted.length);

  for (let pos = 0; pos < totalTarget; pos++) {
    if (
      promoIdx < selectedPromoted.length &&
      (promotedSlotIndices[promoIdx] === pos || orgIdx >= diversifiedOrganic.length)
    ) {
      finalList.push(selectedPromoted[promoIdx]!.card);
      promoIdx += 1;
    } else if (orgIdx < diversifiedOrganic.length) {
      finalList.push(diversifiedOrganic[orgIdx]!.card);
      orgIdx += 1;
    }
  }

  // Any remaining promoted events beyond maxPromotedSlots fall back into the tail if space permits
  const leftoverPromoted = promotedPool.slice(maxPromotedSlots);
  for (const item of leftoverPromoted) {
    if (finalList.length >= params.limit) break;
    finalList.push(item.card);
  }

  return {
    events: finalList,
    meta: {
      personalized: !profile.dto.isColdStart,
      sort: params.sort,
      promotedCount: finalList.filter((e) => Boolean(e.promotion)).length,
      topCategories: profile.dto.topCategories,
    },
  };
}
