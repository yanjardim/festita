import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  CAMPAIGN_PLACEMENTS,
  CAMPAIGN_TIER_CONFIGS,
  EVENT_CATEGORIES,
  type CampaignAnalyticsDto,
  type CampaignBillingModel,
  type CampaignPaymentStatus,
  type CampaignPlacement,
  type CampaignStatus,
  type CampaignTier,
  type CreateCampaignInput,
  type EventCategory,
  type PromotionCampaignDto,
  type SignalPlatform,
  type UpdateCampaignInput,
} from "@festita/shared";
import type { AppDb } from "../db/client.js";
import {
  campaignLedgerEvents,
  events,
  promotionCampaigns,
} from "../db/schema.js";
import { newId } from "../lib/auth.js";
import type { PaymentsService } from "../payments/service.js";

function parseJsonStringArray<T extends string>(raw: string | null | undefined, allowed?: readonly T[]): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const allowedSet = allowed ? new Set<string>(allowed) : null;
    const out: T[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && (!allowedSet || allowedSet.has(item))) {
        out.push(item as T);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function toPromotionCampaignDto(
  row: typeof promotionCampaigns.$inferSelect,
  eventMeta?: { slug: string; title: string },
): PromotionCampaignDto {
  const impressions = row.impressionsCount;
  const clicks = row.clicksCount;
  const rsvps = row.rsvpsCount;
  const ctr = impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0;
  const rsvpRate = clicks > 0 ? Number(((rsvps / clicks) * 100).toFixed(2)) : 0;

  return {
    id: row.id,
    eventId: row.eventId,
    eventSlug: eventMeta?.slug,
    eventTitle: eventMeta?.title,
    ownerId: row.ownerId,
    name: row.name,
    tagline: row.tagline,
    status: row.status as CampaignStatus,
    tier: row.tier as CampaignTier,
    billingModel: row.billingModel as CampaignBillingModel,
    targetCategories: parseJsonStringArray<EventCategory>(row.targetCategoriesJson, EVENT_CATEGORIES),
    targetNeighborhoods: parseJsonStringArray<string>(row.targetNeighborhoodsJson),
    targetCity: row.targetCity,
    targetRadiusKm: row.targetRadiusKm,
    targetPlacements: parseJsonStringArray<CampaignPlacement>(
      row.targetPlacementsJson,
      CAMPAIGN_PLACEMENTS,
    ),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    priorityWeight: row.priorityWeight,
    maxImpressions: row.maxImpressions,
    dailyImpressionCap: row.dailyImpressionCap,
    currency: row.currency,
    budgetCents: row.budgetCents,
    spentCents: row.spentCents,
    paymentStatus: row.paymentStatus as CampaignPaymentStatus,
    paymentProvider: row.paymentProvider,
    externalCheckoutId: row.externalCheckoutId,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    impressionsCount: impressions,
    clicksCount: clicks,
    rsvpsCount: rsvps,
    ctr,
    rsvpRate,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function createSelfServeCampaign(
  db: AppDb,
  payments: PaymentsService,
  eventRow: typeof events.$inferSelect,
  ownerId: string,
  input: CreateCampaignInput,
): Promise<PromotionCampaignDto> {
  const tierConfig = CAMPAIGN_TIER_CONFIGS[input.tier];
  const now = new Date();
  const startsAt = input.startsAt ? new Date(input.startsAt) : now;
  const defaultEnd = new Date(
    Math.max(
      startsAt.getTime() + tierConfig.defaultDurationDays * 24 * 60 * 60 * 1000,
      eventRow.startsAt.getTime(),
    ),
  );
  const endsAt = input.endsAt ? new Date(input.endsAt) : defaultEnd;

  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new Error("Campaign end time must be after start time.");
  }

  const campaignId = newId("cmp");
  const budgetCents = input.budgetCents ?? tierConfig.priceCents;
  const placements =
    input.targetPlacements && input.targetPlacements.length > 0
      ? input.targetPlacements
      : tierConfig.defaultPlacements;

  // Promotions are paid to Festita itself (no split). Until a real provider is wired into the
  // promote panel, an immediate activation is recorded as a demo credit in the payments ledger.
  const payment = input.activateImmediately
    ? await payments.recordPlatformCredit({
        purpose: "promotion",
        referenceId: campaignId,
        payerUserId: ownerId,
        amountCents: budgetCents,
        currency: input.currency,
        metadata: { tier: input.tier, eventId: eventRow.id, billingModel: input.billingModel },
      })
    : null;
  const checkout = {
    provider: payment?.provider ?? payments.activeProvider.id,
    externalCheckoutId: payment?.id ?? null,
    externalPaymentRef: payment?.id ?? null,
    paymentStatus: (payment ? "demo_credited" : "unpaid") as CampaignPaymentStatus,
    resultingCampaignStatus: (payment ? "active" : "draft") as CampaignStatus,
    paidAt: payment?.succeededAt ?? null,
  };

  const [inserted] = await db
    .insert(promotionCampaigns)
    .values({
      id: campaignId,
      eventId: eventRow.id,
      ownerId,
      name: input.name ?? `${eventRow.title} — ${input.tier}`,
      tagline: input.tagline ?? null,
      status: checkout.resultingCampaignStatus,
      tier: input.tier,
      billingModel: input.billingModel,
      targetCategoriesJson: JSON.stringify(input.targetCategories ?? []),
      targetNeighborhoodsJson: JSON.stringify(input.targetNeighborhoods ?? []),
      targetCity: input.targetCity ?? null,
      targetRadiusKm: input.targetRadiusKm ?? null,
      targetPlacementsJson: JSON.stringify(placements),
      startsAt,
      endsAt,
      priorityWeight: tierConfig.priorityWeight,
      maxImpressions: input.maxImpressions ?? tierConfig.defaultMaxImpressions,
      dailyImpressionCap: input.dailyImpressionCap ?? tierConfig.defaultDailyCap,
      currency: input.currency,
      budgetCents,
      spentCents: 0,
      paymentStatus: checkout.paymentStatus,
      paymentProvider: checkout.provider,
      externalCheckoutId: checkout.externalCheckoutId,
      externalPaymentRef: checkout.externalPaymentRef,
      paidAt: checkout.paidAt,
    })
    .returning();

  await db.insert(campaignLedgerEvents).values({
    id: newId("led"),
    campaignId,
    eventId: eventRow.id,
    kind: "billing_checkout_created",
    viewerKey: ownerId,
    amountCents: budgetCents,
    metadataJson: JSON.stringify({
      provider: checkout.provider,
      checkoutId: checkout.externalCheckoutId,
      tier: input.tier,
    }),
  });

  if (checkout.paymentStatus === "paid" || checkout.paymentStatus === "demo_credited") {
    await db.insert(campaignLedgerEvents).values({
      id: newId("led"),
      campaignId,
      eventId: eventRow.id,
      kind: "billing_paid",
      viewerKey: ownerId,
      amountCents: budgetCents,
      metadataJson: JSON.stringify({
        provider: checkout.provider,
        paymentRef: checkout.externalPaymentRef,
        paymentStatus: checkout.paymentStatus,
      }),
    });
  }

  return toPromotionCampaignDto(inserted!, { slug: eventRow.slug, title: eventRow.title });
}

export async function updateSelfServeCampaign(
  db: AppDb,
  campaignRow: typeof promotionCampaigns.$inferSelect,
  input: UpdateCampaignInput,
  actorUserId: string,
): Promise<PromotionCampaignDto> {
  const updates: Partial<typeof promotionCampaigns.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.name !== undefined) updates.name = input.name;
  if (input.tagline !== undefined) updates.tagline = input.tagline;
  if (input.status !== undefined) updates.status = input.status;
  if (input.targetCategories !== undefined) {
    updates.targetCategoriesJson = JSON.stringify(input.targetCategories);
  }
  if (input.targetNeighborhoods !== undefined) {
    updates.targetNeighborhoodsJson = JSON.stringify(input.targetNeighborhoods);
  }
  if (input.targetCity !== undefined) updates.targetCity = input.targetCity;
  if (input.targetRadiusKm !== undefined) updates.targetRadiusKm = input.targetRadiusKm;
  if (input.targetPlacements !== undefined) {
    updates.targetPlacementsJson = JSON.stringify(input.targetPlacements);
  }
  if (input.endsAt !== undefined) {
    const nextEnd = new Date(input.endsAt);
    if (nextEnd.getTime() <= campaignRow.startsAt.getTime()) {
      throw new Error("Campaign end time must be after start time.");
    }
    updates.endsAt = nextEnd;
  }
  if (input.maxImpressions !== undefined) updates.maxImpressions = input.maxImpressions;
  if (input.dailyImpressionCap !== undefined) updates.dailyImpressionCap = input.dailyImpressionCap;

  const [updated] = await db
    .update(promotionCampaigns)
    .set(updates)
    .where(eq(promotionCampaigns.id, campaignRow.id))
    .returning();

  if (input.status !== undefined && input.status !== campaignRow.status) {
    await db.insert(campaignLedgerEvents).values({
      id: newId("led"),
      campaignId: campaignRow.id,
      eventId: campaignRow.eventId,
      kind: "status_changed",
      viewerKey: actorUserId,
      metadataJson: JSON.stringify({ from: campaignRow.status, to: input.status }),
    });
  }

  const [evt] = await db
    .select({ slug: events.slug, title: events.title })
    .from(events)
    .where(eq(events.id, campaignRow.eventId))
    .limit(1);

  return toPromotionCampaignDto(updated!, evt);
}

/**
 * Fetches active campaigns eligible for delivery right now, respecting
 * start/end schedule, maxImpressions cap, and today's dailyImpressionCap.
 */
export async function getDeliverableCampaigns(
  db: AppDb,
  eventIds: string[],
  now = new Date(),
): Promise<Map<string, { row: typeof promotionCampaigns.$inferSelect; dto: PromotionCampaignDto; todayImpressions: number }>> {
  const result = new Map<
    string,
    { row: typeof promotionCampaigns.$inferSelect; dto: PromotionCampaignDto; todayImpressions: number }
  >();
  if (eventIds.length === 0) return result;

  const rows = await db
    .select()
    .from(promotionCampaigns)
    .where(
      and(
        eq(promotionCampaigns.status, "active"),
        inArray(promotionCampaigns.eventId, eventIds),
        lte(promotionCampaigns.startsAt, now),
        gte(promotionCampaigns.endsAt, now),
      ),
    );

  if (rows.length === 0) return result;

  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);

  const campaignIds = rows.map((r) => r.id);
  const todayLedger = await db
    .select({
      campaignId: campaignLedgerEvents.campaignId,
      total: sql<number>`count(*)::int`,
    })
    .from(campaignLedgerEvents)
    .where(
      and(
        inArray(campaignLedgerEvents.campaignId, campaignIds),
        eq(campaignLedgerEvents.kind, "impression"),
        gte(campaignLedgerEvents.createdAt, startOfDay),
      ),
    )
    .groupBy(campaignLedgerEvents.campaignId);

  const todayMap = new Map(todayLedger.map((r) => [r.campaignId, Number(r.total ?? 0)]));

  for (const row of rows) {
    if (row.maxImpressions !== null && row.impressionsCount >= row.maxImpressions) {
      continue;
    }
    const todayCount = todayMap.get(row.id) ?? 0;
    if (row.dailyImpressionCap !== null && todayCount >= row.dailyImpressionCap) {
      continue;
    }

    const dto = toPromotionCampaignDto(row);
    const existing = result.get(row.eventId);
    if (!existing || dto.priorityWeight > existing.dto.priorityWeight) {
      result.set(row.eventId, { row, dto, todayImpressions: todayCount });
    }
  }

  return result;
}

/**
 * Records an idempotent campaign delivery or conversion event in the ledger
 * and increments the denormalized counter only if the dedupeKey is new.
 */
export async function recordCampaignAttribution(
  db: AppDb,
  params: {
    campaignId: string;
    eventId: string;
    kind: "impression" | "click" | "rsvp_conversion";
    viewerKey: string;
    surface?: string;
    platform?: string;
    now?: Date;
  },
): Promise<boolean> {
  const now = params.now ?? new Date();
  const hourBucket = now.toISOString().slice(0, 13); // YYYY-MM-DDTHH
  const dedupeKey =
    params.kind === "rsvp_conversion"
      ? `rsvp:${params.campaignId}:${params.viewerKey}`
      : `${params.kind}:${params.campaignId}:${params.viewerKey}:${hourBucket}`;

  try {
    const inserted = await db
      .insert(campaignLedgerEvents)
      .values({
        id: newId("led"),
        campaignId: params.campaignId,
        eventId: params.eventId,
        kind: params.kind,
        viewerKey: params.viewerKey,
        surface: params.surface ?? "discover",
        platform: params.platform ?? "web",
        amountCents: 0,
        dedupeKey,
      })
      .onConflictDoNothing({ target: campaignLedgerEvents.dedupeKey })
      .returning();

    if (inserted.length === 0) return false;

    if (params.kind === "impression") {
      await db
        .update(promotionCampaigns)
        .set({
          impressionsCount: sql`${promotionCampaigns.impressionsCount} + 1`,
          updatedAt: now,
        })
        .where(eq(promotionCampaigns.id, params.campaignId));
    } else if (params.kind === "click") {
      await db
        .update(promotionCampaigns)
        .set({
          clicksCount: sql`${promotionCampaigns.clicksCount} + 1`,
          updatedAt: now,
        })
        .where(eq(promotionCampaigns.id, params.campaignId));
    } else if (params.kind === "rsvp_conversion") {
      await db
        .update(promotionCampaigns)
        .set({
          rsvpsCount: sql`${promotionCampaigns.rsvpsCount} + 1`,
          updatedAt: now,
        })
        .where(eq(promotionCampaigns.id, params.campaignId));
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Attributes an RSVP to an active promotion campaign on the event (preferring
 * the campaign that delivered an impression/click to this viewer within the
 * last 7 days, falling back to the event's active campaign).
 */
export async function attributeRsvpToActiveCampaign(
  db: AppDb,
  eventId: string,
  viewerKey: string,
  platform = "web",
): Promise<boolean> {
  const now = new Date();
  const activeRows = await db
    .select()
    .from(promotionCampaigns)
    .where(
      and(
        eq(promotionCampaigns.eventId, eventId),
        eq(promotionCampaigns.status, "active"),
        lte(promotionCampaigns.startsAt, now),
        gte(promotionCampaigns.endsAt, now),
      ),
    )
    .orderBy(desc(promotionCampaigns.priorityWeight));

  if (activeRows.length === 0) return false;

  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const recentTouch = await db
    .select({ campaignId: campaignLedgerEvents.campaignId })
    .from(campaignLedgerEvents)
    .where(
      and(
        eq(campaignLedgerEvents.eventId, eventId),
        eq(campaignLedgerEvents.viewerKey, viewerKey),
        inArray(campaignLedgerEvents.kind, ["impression", "click"]),
        gte(campaignLedgerEvents.createdAt, sevenDaysAgo),
      ),
    )
    .orderBy(desc(campaignLedgerEvents.createdAt))
    .limit(1);

  const chosenCampaignId = recentTouch[0]?.campaignId ?? activeRows[0]!.id;
  return recordCampaignAttribution(db, {
    campaignId: chosenCampaignId,
    eventId,
    kind: "rsvp_conversion",
    viewerKey,
    surface: "event_detail",
    platform,
    now,
  });
}

export async function getCampaignAnalytics(
  db: AppDb,
  campaignRow: typeof promotionCampaigns.$inferSelect,
): Promise<CampaignAnalyticsDto> {
  const [evt] = await db
    .select({ slug: events.slug, title: events.title })
    .from(events)
    .where(eq(events.id, campaignRow.eventId))
    .limit(1);

  const ledger = await db
    .select()
    .from(campaignLedgerEvents)
    .where(
      and(
        eq(campaignLedgerEvents.campaignId, campaignRow.id),
        inArray(campaignLedgerEvents.kind, ["impression", "click", "rsvp_conversion"]),
      ),
    );

  const dailyMap = new Map<string, { impressions: number; clicks: number; rsvps: number }>();
  const byPlatform: Record<SignalPlatform, { impressions: number; clicks: number; rsvps: number }> = {
    web: { impressions: 0, clicks: 0, rsvps: 0 },
    ios: { impressions: 0, clicks: 0, rsvps: 0 },
    android: { impressions: 0, clicks: 0, rsvps: 0 },
  };

  for (const row of ledger) {
    const day = row.createdAt.toISOString().slice(0, 10);
    const bucket = dailyMap.get(day) ?? { impressions: 0, clicks: 0, rsvps: 0 };
    const plat: SignalPlatform =
      row.platform === "ios" || row.platform === "android" ? row.platform : "web";

    if (row.kind === "impression") {
      bucket.impressions += 1;
      byPlatform[plat].impressions += 1;
    } else if (row.kind === "click") {
      bucket.clicks += 1;
      byPlatform[plat].clicks += 1;
    } else if (row.kind === "rsvp_conversion") {
      bucket.rsvps += 1;
      byPlatform[plat].rsvps += 1;
    }
    dailyMap.set(day, bucket);
  }

  const daily = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, stats]) => ({ day, ...stats }));

  const dto = toPromotionCampaignDto(campaignRow, evt);
  const estimatedReachRemaining =
    dto.maxImpressions !== null ? Math.max(0, dto.maxImpressions - dto.impressionsCount) : null;

  return {
    campaign: dto,
    daily,
    byPlatform,
    estimatedReachRemaining,
  };
}
