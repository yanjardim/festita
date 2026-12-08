import { and, count, eq } from "drizzle-orm";
import { buildCommunitySearchText, buildEventSearchText, type EventCategory } from "@festita/shared";
import { hashPassword } from "better-auth/crypto";
import type { AppDb } from "./client.js";
import { createDatabase } from "./client.js";
import {
  accounts,
  communities,
  communityMembers,
  communityPollOptions,
  communityPollVotes,
  communityPostReactions,
  communityPostReplies,
  communityPosts,
  eventBringItems,
  eventBroadcasts,
  eventCommentReactions,
  eventComments,
  eventPollOptions,
  eventPolls,
  eventPollVotes,
  events,
  friendCircleMembers,
  friendCircles,
  friendships,
  promotionCampaigns,
  rsvps,
  userInterests,
  users,
} from "./schema.js";
import { generateOpaqueToken } from "../lib/auth.js";

const DEMO_AVATARS: Record<string, string> = {
  usr_marina: "/avatars/marina.jpg",
  usr_lucas: "/avatars/lucas.jpg",
  usr_camila: "/avatars/camila.jpg",
  usr_rafael: "/avatars/rafael.jpg",
};

function offsetFromNow(days: number, hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export async function ensureDemoBetterAuthAndAvatars(db: AppDb): Promise<void> {
  let cachedHash: string | null = null;

  for (const [userId, avatarPath] of Object.entries(DEMO_AVATARS)) {
    const [existingUser] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!existingUser) continue;

    if (!existingUser.avatarUrl || !existingUser.image || !existingUser.name) {
      await db
        .update(users)
        .set({
          name: existingUser.name || existingUser.displayName,
          avatarUrl: existingUser.avatarUrl ?? avatarPath,
          image: existingUser.image ?? existingUser.avatarUrl ?? avatarPath,
          emailVerified: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId));
    }

    const [existingAccount] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "credential")))
      .limit(1);

    if (!existingAccount) {
      cachedHash ??= await hashPassword("festita1234");
      await db.insert(accounts).values({
        id: `acc_${existingUser.handle}`,
        accountId: userId,
        providerId: "credential",
        userId,
        password: cachedHash,
      });
    }
  }

  await ensureDemoPromotionsAndInterests(db);
  await ensureDemoCommunities(db);
}

export async function ensureDemoPromotionsAndInterests(db: AppDb): Promise<void> {
  const demoInterestSeed = [
    {
      userId: "usr_marina",
      categories: ["music", "food_drink", "culture"],
      neighborhoods: ["Pinheiros", "Vila Madalena", "Bexiga"],
      timeSlots: ["weekday_evening", "weekend_night"],
    },
    {
      userId: "usr_lucas",
      categories: ["food_drink", "music"],
      neighborhoods: ["Vila Madalena", "Liberdade"],
      timeSlots: ["weekend_night", "weekday_evening"],
    },
    {
      userId: "usr_camila",
      categories: ["sports", "culture", "outdoors"],
      neighborhoods: ["Ibirapuera", "Santa Cecília"],
      timeSlots: ["weekend_day"],
    },
    {
      userId: "usr_rafael",
      categories: ["tech", "outdoors", "sports"],
      neighborhoods: ["Jardins", "Alto de Pinheiros"],
      timeSlots: ["weekday_evening", "weekend_day"],
    },
  ];

  for (const item of demoInterestSeed) {
    const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, item.userId)).limit(1);
    if (!u) continue;
    await db
      .insert(userInterests)
      .values({
        userId: item.userId,
        categoriesJson: JSON.stringify(item.categories),
        neighborhoodsJson: JSON.stringify(item.neighborhoods),
        timeSlotsJson: JSON.stringify(item.timeSlots),
      })
      .onConflictDoNothing({ target: userInterests.userId });
  }

  const existingCampaigns = await db.select({ total: count() }).from(promotionCampaigns);
  if ((existingCampaigns[0]?.total ?? 0) > 0) return;

  const now = new Date();
  const demoCampaigns = [
    {
      id: "cmp_demo_vinyl",
      eventId: "evt_vinyl",
      ownerId: "usr_marina",
      name: "Pinheiros Sunset Vinyl Spotlight",
      tagline: "Welcome drink + vinyl open decks on the terrace",
      status: "active",
      tier: "city_spotlight",
      billingModel: "flat_package",
      targetCategoriesJson: JSON.stringify(["music", "food_drink"]),
      targetNeighborhoodsJson: JSON.stringify(["Pinheiros", "Vila Madalena"]),
      targetCity: "São Paulo",
      targetRadiusKm: 15,
      targetPlacementsJson: JSON.stringify(["discover", "landing", "map", "calendar"]),
      startsAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      endsAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      priorityWeight: 1.75,
      maxImpressions: 7500,
      dailyImpressionCap: 1200,
      currency: "BRL",
      budgetCents: 12900,
      spentCents: 0,
      paymentStatus: "demo_credited",
      paymentProvider: "self_serve_demo",
      externalCheckoutId: "chk_demo_vinyl_01",
      externalPaymentRef: "pay_demo_vinyl_01",
      paidAt: now,
      impressionsCount: 248,
      clicksCount: 41,
      rsvpsCount: 7,
    },
    {
      id: "cmp_demo_builders",
      eventId: "evt_indie_builders",
      ownerId: "usr_rafael",
      name: "Paulista Indie Builders Local Boost",
      tagline: "Live 5-min product demos — zero pitch decks",
      status: "active",
      tier: "boost_local",
      billingModel: "flat_package",
      targetCategoriesJson: JSON.stringify(["tech", "culture"]),
      targetNeighborhoodsJson: JSON.stringify(["Jardins", "Pinheiros"]),
      targetCity: "São Paulo",
      targetRadiusKm: 12,
      targetPlacementsJson: JSON.stringify(["discover", "map", "calendar"]),
      startsAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      endsAt: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      priorityWeight: 1.25,
      maxImpressions: 1200,
      dailyImpressionCap: 400,
      currency: "BRL",
      budgetCents: 4900,
      spentCents: 0,
      paymentStatus: "demo_credited",
      paymentProvider: "self_serve_demo",
      externalCheckoutId: "chk_demo_builders_01",
      externalPaymentRef: "pay_demo_builders_01",
      paidAt: now,
      impressionsCount: 132,
      clicksCount: 19,
      rsvpsCount: 4,
    },
  ];

  for (const cmp of demoCampaigns) {
    const [evt] = await db.select({ id: events.id }).from(events).where(eq(events.id, cmp.eventId)).limit(1);
    const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.id, cmp.ownerId)).limit(1);
    if (!evt || !owner) continue;
    await db
      .insert(promotionCampaigns)
      .values(cmp)
      .onConflictDoNothing({ target: promotionCampaigns.id });
  }
}

export async function seedIfEmpty(db: AppDb): Promise<boolean> {
  const existing = await db.select({ total: count() }).from(users);
  if ((existing[0]?.total ?? 0) > 0) return false;

  const demoPass = await hashPassword("festita1234");

  const demoUsers = [
    {
      id: "usr_marina",
      name: "Marina Costa",
      email: "marina@festita.com",
      emailVerified: true,
      image: DEMO_AVATARS.usr_marina,
      handle: "marina",
      displayName: "Marina Costa",
      passwordHash: null,
      avatarUrl: DEMO_AVATARS.usr_marina,
      bio: "Hosting rooftop vinyl nights, Sunday runs, and spontaneous pasta dinners.",
      homeCity: "São Paulo",
      calendarToken: "cal_marina_demo_token_2026",
    },
    {
      id: "usr_lucas",
      name: "Lucas Ferreira",
      email: "lucas@festita.com",
      emailVerified: true,
      image: DEMO_AVATARS.usr_lucas,
      handle: "lucas",
      displayName: "Lucas Ferreira",
      passwordHash: null,
      avatarUrl: DEMO_AVATARS.usr_lucas,
      bio: "Records, natural wine, and neighborhood street food.",
      homeCity: "São Paulo",
      calendarToken: "cal_lucas_demo_token_2026",
    },
    {
      id: "usr_camila",
      name: "Camila Rocha",
      email: "camila@festita.com",
      emailVerified: true,
      image: DEMO_AVATARS.usr_camila,
      handle: "camila",
      displayName: "Camila Rocha",
      passwordHash: null,
      avatarUrl: DEMO_AVATARS.usr_camila,
      bio: "Always organizing the table so nobody else has to.",
      homeCity: "São Paulo",
      calendarToken: "cal_camila_demo_token_2026",
    },
    {
      id: "usr_rafael",
      name: "Rafael Mendes",
      email: "rafael@festita.com",
      emailVerified: true,
      image: DEMO_AVATARS.usr_rafael,
      handle: "rafael",
      displayName: "Rafael Mendes",
      passwordHash: null,
      avatarUrl: DEMO_AVATARS.usr_rafael,
      bio: "If it's on my calendar, I'm there.",
      homeCity: "São Paulo",
      calendarToken: "cal_rafael_demo_token_2026",
    },
  ];

  await db.insert(users).values(demoUsers);

  await db.insert(accounts).values(
    demoUsers.map((u) => ({
      id: `acc_${u.handle}`,
      accountId: u.id,
      providerId: "credential",
      userId: u.id,
      password: demoPass,
    })),
  );

  await db.insert(friendships).values([
    { id: "fr_1", requesterId: "usr_marina", addresseeId: "usr_lucas", status: "accepted" },
    { id: "fr_2", requesterId: "usr_marina", addresseeId: "usr_camila", status: "accepted" },
    { id: "fr_3", requesterId: "usr_marina", addresseeId: "usr_rafael", status: "accepted" },
    { id: "fr_4", requesterId: "usr_lucas", addresseeId: "usr_camila", status: "accepted" },
  ]);

  await db.insert(friendCircles).values([
    { id: "cir_friday", ownerId: "usr_marina", name: "Friday Crew" },
    { id: "cir_runners", ownerId: "usr_marina", name: "Sunday Runners" },
  ]);

  await db.insert(friendCircleMembers).values([
    { circleId: "cir_friday", memberUserId: "usr_lucas" },
    { circleId: "cir_friday", memberUserId: "usr_camila" },
    { circleId: "cir_friday", memberUserId: "usr_rafael" },
    { circleId: "cir_runners", memberUserId: "usr_camila" },
    { circleId: "cir_runners", memberUserId: "usr_rafael" },
  ]);

  const seededEvents = [
    {
      id: "evt_vinyl",
      slug: "rooftop-vinyl-natural-wine-p7k2",
      hostId: "usr_marina",
      title: "Rooftop vinyl & natural wine",
      description:
        "Bring one record you want spun before midnight. We have two turntables, string lights, and chilled pét-nat waiting on the terrace.",
      category: "music",
      coverUrl: null,
      coverPreset: "sunset-poster",
      startsAt: offsetFromNow(0, 20, 0),
      endsAt: offsetFromNow(1, 0, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Terraço Pinheiros",
      address: "Rua dos Pinheiros, 612 — Rooftop B",
      neighborhood: "Pinheiros",
      accessInstructions: "Buzz 14B and tell the doorman you're with Marina's Festita.",
      revealAddressOnRsvp: true,
      latitude: -23.5665,
      longitude: -46.6918,
      visibility: "public",
      capacity: 28,
      status: "published",
    },
    {
      id: "evt_run",
      slug: "sunday-morning-8k-coffee-r4m9",
      hostId: "usr_camila",
      title: "Sunday morning 8k & iced espresso",
      description:
        "Easy conversational pace (5:45–6:15/km) around the park loop, followed by pão de queijo and iced filter coffee across the street.",
      category: "sports",
      coverUrl: null,
      coverPreset: "lagoon-ticket",
      startsAt: offsetFromNow(1, 8, 30),
      endsAt: offsetFromNow(1, 10, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Ibirapuera Gate 3",
      address: "Av. Pedro Álvares Cabral, Portão 3",
      neighborhood: "Ibirapuera",
      accessInstructions: "Meet by the bike rental kiosk 10 minutes before warm-up.",
      revealAddressOnRsvp: false,
      latitude: -23.5874,
      longitude: -46.6576,
      visibility: "public",
      capacity: null,
      status: "published",
    },
    {
      id: "evt_dumplings",
      slug: "backyard-dumpling-fold-d2x8",
      hostId: "usr_lucas",
      title: "Backyard dumpling folding night",
      description:
        "We're making 120 pork-and-chive and shiitake-tofu dumplings from scratch. Zero experience needed — just show up hungry.",
      category: "food_drink",
      coverUrl: null,
      coverPreset: "marigold-block",
      startsAt: offsetFromNow(2, 19, 30),
      endsAt: offsetFromNow(2, 23, 0),
      timezone: "America/Sao_Paulo",
      venueName: "Casa Aspicuelta",
      address: "Rua Aspicuelta, 318 — Vila Madalena",
      neighborhood: "Vila Madalena",
      accessInstructions: "Green iron gate next to the corner bakery.",
      revealAddressOnRsvp: false,
      latitude: -23.5558,
      longitude: -46.6904,
      visibility: "public",
      capacity: 6,
      status: "published",
    },
    {
      id: "evt_samba",
      slug: "bexiga-courtyard-samba-circle-s9k1",
      hostId: "usr_marina",
      title: "Bexiga courtyard samba circle",
      description:
        "Acoustic roda de samba under the mango tree. Percussionists welcome, cold beers in the cooler, and homemade caldinho de feijão.",
      category: "music",
      coverUrl: null,
      coverPreset: "midnight-vinyl",
      startsAt: offsetFromNow(1, 16, 0),
      endsAt: offsetFromNow(1, 21, 0),
      timezone: "America/Sao_Paulo",
      venueName: "Quintal Treze de Maio",
      address: "Rua Treze de Maio, 442 — Bela Vista",
      neighborhood: "Bexiga",
      accessInstructions: null,
      revealAddressOnRsvp: false,
      latitude: -23.5579,
      longitude: -46.6478,
      visibility: "public",
      capacity: 50,
      status: "published",
    },
    {
      id: "evt_gallery",
      slug: "risograph-poster-open-studio-g6n3",
      hostId: "usr_camila",
      title: "Risograph print & zine open studio",
      description:
        "Pull a two-color poster on the studio press, flip through local indie zines, and grab a drink on the sidewalk afterward.",
      category: "culture",
      coverUrl: null,
      coverPreset: "chalk-gallery",
      startsAt: offsetFromNow(3, 18, 30),
      endsAt: offsetFromNow(3, 21, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Prensa Santa Cecília",
      address: "Rua Jaguaribe, 210 — Santa Cecília",
      neighborhood: "Santa Cecília",
      accessInstructions: null,
      revealAddressOnRsvp: false,
      latitude: -23.5418,
      longitude: -46.6525,
      visibility: "public",
      capacity: 30,
      status: "published",
    },
    {
      id: "evt_picnic",
      slug: "golden-hour-picnic-sketchbook-p3v5",
      hostId: "usr_rafael",
      title: "Golden hour picnic & sketchbook swap",
      description:
        "Low-key afternoon on the lawn. Bring a blanket, a sketchbook or a novel, and something easy to share.",
      category: "outdoors",
      coverUrl: null,
      coverPreset: "terrace-wave",
      startsAt: offsetFromNow(4, 16, 30),
      endsAt: offsetFromNow(4, 19, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Praça Pôr do Sol",
      address: "Praça Coronel Custódio Fernandes Pinheiro",
      neighborhood: "Alto de Pinheiros",
      accessInstructions: "Look for the red striped picnic blanket near the top slope.",
      revealAddressOnRsvp: false,
      latitude: -23.5529,
      longitude: -46.7026,
      visibility: "public",
      capacity: null,
      status: "published",
    },
    {
      id: "evt_ramen",
      slug: "liberdade-late-night-ramen-crawl-l8w4",
      hostId: "usr_lucas",
      title: "Liberdade late-night ramen & karaoke",
      description:
        "Starting with steaming shoyu bowls, then walking two blocks to a private karaoke booth for 90s hits.",
      category: "food_drink",
      coverUrl: null,
      coverPreset: "sunset-poster",
      startsAt: offsetFromNow(5, 20, 0),
      endsAt: offsetFromNow(6, 0, 0),
      timezone: "America/Sao_Paulo",
      venueName: "Rua Thomaz Gonzaga Corner",
      address: "Rua Thomaz Gonzaga, 72 — Liberdade",
      neighborhood: "Liberdade",
      accessInstructions: null,
      revealAddressOnRsvp: false,
      latitude: -23.5566,
      longitude: -46.6345,
      visibility: "public",
      capacity: 14,
      status: "published",
    },
    {
      id: "evt_indie_builders",
      slug: "paulista-indie-builders-demo-night-t5j7",
      hostId: "usr_rafael",
      title: "Indie builders & side-project demo night",
      description:
        "Five-minute live demos of things you actually shipped this month — apps, hardware, synths, weird scripts. Zero pitch decks.",
      category: "tech",
      coverUrl: null,
      coverPreset: "midnight-vinyl",
      startsAt: offsetFromNow(6, 19, 0),
      endsAt: offsetFromNow(6, 22, 0),
      timezone: "America/Sao_Paulo",
      venueName: "Galpão Paulista",
      address: "Alameda Santos, 1140 — Jardins",
      neighborhood: "Jardins",
      accessInstructions: "Side courtyard entrance; elevator to 3rd floor.",
      revealAddressOnRsvp: false,
      latitude: -23.5637,
      longitude: -46.6542,
      visibility: "public",
      capacity: 45,
      status: "published",
    },
  ];

  const hostById = new Map(demoUsers.map((u) => [u.id, u]));
  await db.insert(events).values(
    seededEvents.map((evt) => {
      const host = hostById.get(evt.hostId);
      return {
        ...evt,
        searchText: buildEventSearchText({
          title: evt.title,
          venueName: evt.venueName,
          neighborhood: evt.neighborhood,
          description: evt.description,
          category: evt.category as EventCategory,
          hostDisplayName: host?.displayName ?? null,
          hostHandle: host?.handle ?? null,
        }),
      };
    }),
  );

  await db.insert(rsvps).values([
    {
      id: "rsvp_1",
      eventId: "evt_vinyl",
      userId: "usr_marina",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_2",
      eventId: "evt_vinyl",
      userId: "usr_lucas",
      status: "going",
      plusOnes: 1,
      note: "Bringing two Jorge Ben LPs",
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_3",
      eventId: "evt_vinyl",
      userId: "usr_camila",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_4",
      eventId: "evt_vinyl",
      userId: "usr_rafael",
      status: "maybe",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_5",
      eventId: "evt_run",
      userId: "usr_camila",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_6",
      eventId: "evt_run",
      userId: "usr_marina",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_7",
      eventId: "evt_run",
      userId: "usr_rafael",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_8",
      eventId: "evt_dumplings",
      userId: "usr_lucas",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_9",
      eventId: "evt_dumplings",
      userId: "usr_marina",
      status: "going",
      plusOnes: 1,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_10",
      eventId: "evt_samba",
      userId: "usr_marina",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_11",
      eventId: "evt_samba",
      userId: "usr_lucas",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_12",
      eventId: "evt_samba",
      userId: "usr_camila",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_13",
      eventId: "evt_gallery",
      userId: "usr_camila",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_14",
      eventId: "evt_gallery",
      userId: "usr_marina",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_15",
      eventId: "evt_picnic",
      userId: "usr_rafael",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_16",
      eventId: "evt_picnic",
      userId: "usr_camila",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_17",
      eventId: "evt_ramen",
      userId: "usr_lucas",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_18",
      eventId: "evt_ramen",
      userId: "usr_rafael",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_19",
      eventId: "evt_indie_builders",
      userId: "usr_rafael",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
    {
      id: "rsvp_20",
      eventId: "evt_indie_builders",
      userId: "usr_marina",
      status: "going",
      plusOnes: 0,
      checkInToken: generateOpaqueToken(12),
    },
  ]);

  await db.insert(eventBroadcasts).values([
    {
      id: "bc_1",
      eventId: "evt_vinyl",
      authorId: "usr_marina",
      message: "Sunset looks clear tonight — rooftop bar opens right at 20:00. Light jacket recommended after 22:30.",
      pinned: true,
    },
    {
      id: "bc_2",
      eventId: "evt_run",
      authorId: "usr_camila",
      message: "We'll do a 5-minute dynamic stretch at Gate 3 before heading out on the inner loop.",
      pinned: true,
    },
  ]);

  await db.insert(eventPolls).values([
    {
      id: "poll_vinyl_1",
      eventId: "evt_vinyl",
      authorId: "usr_marina",
      question: "What snacks should we order around 21:30?",
      allowMultiple: false,
    },
  ]);

  await db.insert(eventPollOptions).values([
    { id: "popt_1", pollId: "poll_vinyl_1", label: "Sourdough pizza & olives", sortOrder: 0 },
    { id: "popt_2", pollId: "poll_vinyl_1", label: "Tacos & guac", sortOrder: 1 },
    { id: "popt_3", pollId: "poll_vinyl_1", label: "Cheese & focaccia board", sortOrder: 2 },
  ]);

  await db.insert(eventPollVotes).values([
    { pollId: "poll_vinyl_1", optionId: "popt_1", userId: "usr_marina" },
    { pollId: "poll_vinyl_1", optionId: "popt_1", userId: "usr_lucas" },
    { pollId: "poll_vinyl_1", optionId: "popt_3", userId: "usr_camila" },
  ]);

  await db.insert(eventBringItems).values([
    {
      id: "bi_1",
      eventId: "evt_vinyl",
      label: "Bags of ice",
      quantity: "2 bags",
      claimedByUserId: "usr_lucas",
      claimedByName: "Lucas Ferreira",
    },
    {
      id: "bi_2",
      eventId: "evt_vinyl",
      label: "Sparkling water & limes",
      quantity: "6-pack",
      claimedByUserId: null,
      claimedByName: null,
    },
    {
      id: "bi_3",
      eventId: "evt_vinyl",
      label: "Reusable cups",
      quantity: "20",
      claimedByUserId: "usr_camila",
      claimedByName: "Camila Rocha",
    },
    {
      id: "bi_4",
      eventId: "evt_dumplings",
      label: "Chili crisp & soy sauce",
      quantity: "2 jars",
      claimedByUserId: null,
      claimedByName: null,
    },
  ]);

  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
  await db.insert(eventComments).values([
    {
      id: "cmt_1",
      eventId: "evt_vinyl",
      authorId: "usr_lucas",
      guestName: null,
      body: "Bringing a couple of 70s MPB records and some chilled orange wine.",
      createdAt: minutesAgo(300),
    },
    {
      id: "cmt_2",
      eventId: "evt_vinyl",
      authorId: "usr_camila",
      guestName: null,
      body: "Can't wait! Is there bike parking inside the building?",
      createdAt: minutesAgo(140),
    },
    {
      id: "cmt_2_r1",
      eventId: "evt_vinyl",
      authorId: "usr_marina",
      guestName: null,
      parentId: "cmt_2",
      body: "Yes! There's a rack by the side gate. Ring 41 and I'll buzz you in.",
      createdAt: minutesAgo(95),
    },
    {
      id: "cmt_2_r2",
      eventId: "evt_vinyl",
      authorId: "usr_rafael",
      guestName: null,
      parentId: "cmt_2_r1",
      body: "Riding over too, I can bring a spare lock.",
      createdAt: minutesAgo(40),
    },
  ]);

  await db.insert(eventCommentReactions).values([
    { commentId: "cmt_1", userId: "usr_marina", emoji: "🔥" },
    { commentId: "cmt_1", userId: "usr_camila", emoji: "🔥" },
    { commentId: "cmt_2_r1", userId: "usr_camila", emoji: "🙌" },
    { commentId: "cmt_2_r2", userId: "usr_marina", emoji: "❤️" },
  ]);

  await ensureDemoPromotionsAndInterests(db);
  await ensureDemoCommunities(db);

  return true;
}

export async function ensureDemoCommunities(db: AppDb): Promise<void> {
  const existingComms = await db.select({ total: count() }).from(communities);
  if ((existingComms[0]?.total ?? 0) > 0) return;

  const [marina] = await db.select({ id: users.id }).from(users).where(eq(users.id, "usr_marina")).limit(1);
  if (!marina) return;

  const demoCommunities = [
    {
      id: "com_corre_minhocao",
      slug: "corre-minhocao",
      name: "Corre Minhocão",
      tagline: "Clube de corrida no centro de São Paulo",
      description:
        "Corremos juntos pelo centro de São Paulo desde 2019. Todos os ritmos são bem-vindos, ninguém fica pra trás. Treinos toda terça à noite e longões no domingo.",
      rules:
        "1. Respeite todos os ritmos e grupos de pace.\n2. Chegue 10 minutos antes para o aquecimento.\n3. Cuide do espaço público e recolha seu lixo.",
      linksJson: JSON.stringify([
        { label: "Strava do clube", url: "https://strava.com" },
        { label: "Instagram", url: "https://instagram.com" },
      ]),
      category: "sports",
      homeCity: "São Paulo",
      homeLatitude: -23.5453,
      homeLongitude: -46.6479,
      visibility: "public",
      postingMode: "all_members",
      accent: "anil",
      coverPreset: "midnight-vinyl",
      ownerId: "usr_camila",
    },
    {
      id: "com_roda_bixiga",
      slug: "roda-de-samba-bixiga",
      name: "Roda de Samba do Bixiga",
      tagline: "Samba de raiz, partideiros e encontros de sexta",
      description:
        "Roda aberta toda sexta na Bela Vista com repertório clássico de samba e choro. Traga seu instrumento ou venha cantar junto.",
      rules: "1. Respeito na roda e com a vizinhança.\n2. Todos os instrumentos são bem-vindos.",
      linksJson: JSON.stringify([{ label: "Repertório", url: "https://festita.com" }]),
      category: "music",
      homeCity: "São Paulo",
      homeLatitude: -23.5567,
      homeLongitude: -46.6458,
      visibility: "public",
      postingMode: "all_members",
      accent: "urucum",
      coverPreset: "sunset-poster",
      ownerId: "usr_marina",
    },
    {
      id: "com_clube_livro",
      slug: "clube-do-livro-vila",
      name: "Clube do Livro da Vila",
      tagline: "Leitura coletiva de literatura brasileira contemporânea",
      description:
        "Um livro por mês, encontros presenciais em livrarias e cafés de Pinheiros e Vila Madalena. Entrada mediante aprovação para manter as mesas acolhedoras.",
      rules: "1. Sem spoilers dos capítulos ainda não combinados.\n2. Escuta respeitosa em todas as discussões.",
      linksJson: JSON.stringify([]),
      category: "culture",
      homeCity: "São Paulo",
      homeLatitude: -23.5579,
      homeLongitude: -46.6915,
      visibility: "approval",
      postingMode: "all_members",
      accent: "acai",
      coverPreset: "chalk-gallery",
      ownerId: "usr_lucas",
    },
    {
      id: "com_pedal_noturno",
      slug: "pedal-noturno-sp",
      name: "Pedal Noturno SP",
      tagline: "Turma fechada de pedal urbano pelas ciclovias de SP",
      description: "Saídas semanais de bike pela Paulista e Faria Lima com apoio mecânico coletivo.",
      rules: "Capacete e luzes dianteira/traseira obrigatórios.",
      linksJson: JSON.stringify([]),
      category: "sports",
      homeCity: "São Paulo",
      homeLatitude: -23.5614,
      homeLongitude: -46.6559,
      visibility: "invite_only",
      postingMode: "all_members",
      accent: "jade",
      coverPreset: "lagoon-ticket",
      ownerId: "usr_rafael",
    },
  ];

  for (const c of demoCommunities) {
    await db
      .insert(communities)
      .values({
        ...c,
        searchText: buildCommunitySearchText({
          name: c.name,
          slug: c.slug,
          tagline: c.tagline,
          description: c.description,
          category: c.category as EventCategory,
          homeCity: c.homeCity,
        }),
      })
      .onConflictDoNothing({ target: communities.id });
  }

  const pastSeen = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const memberSeeds = [
    // Corre Minhocão
    { communityId: "com_corre_minhocao", userId: "usr_camila", role: "owner", lastSeenAt: new Date() },
    { communityId: "com_corre_minhocao", userId: "usr_marina", role: "admin", lastSeenAt: pastSeen },
    { communityId: "com_corre_minhocao", userId: "usr_rafael", role: "moderator", lastSeenAt: pastSeen },
    { communityId: "com_corre_minhocao", userId: "usr_lucas", role: "member", lastSeenAt: pastSeen },
    // Roda de Samba
    { communityId: "com_roda_bixiga", userId: "usr_marina", role: "owner", lastSeenAt: new Date() },
    { communityId: "com_roda_bixiga", userId: "usr_lucas", role: "admin", lastSeenAt: pastSeen },
    { communityId: "com_roda_bixiga", userId: "usr_camila", role: "member", lastSeenAt: pastSeen },
    // Clube do Livro (approval — marina not a member yet so demo can test request flow)
    { communityId: "com_clube_livro", userId: "usr_lucas", role: "owner", lastSeenAt: new Date() },
    { communityId: "com_clube_livro", userId: "usr_camila", role: "moderator", lastSeenAt: pastSeen },
    // Pedal Noturno (invite-only)
    { communityId: "com_pedal_noturno", userId: "usr_rafael", role: "owner", lastSeenAt: new Date() },
    { communityId: "com_pedal_noturno", userId: "usr_camila", role: "member", lastSeenAt: pastSeen },
  ];

  for (const m of memberSeeds) {
    await db.insert(communityMembers).values(m).onConflictDoNothing();
  }

  // Community-hosted upcoming events
  const demoCommunityEvents = [
    {
      id: "evt_com_longao",
      slug: "longao-de-domingo-15km",
      hostId: "usr_camila",
      communityId: "com_corre_minhocao",
      title: "Longão de domingo, 15 km",
      description:
        "Saída pontual da Praça Roosevelt com grupos de pace de 5:00 a 7:00. Hidratação no km 7 e café coletivo na chegada.",
      category: "sports",
      coverPreset: "midnight-vinyl",
      startsAt: offsetFromNow(3, 7, 0),
      endsAt: offsetFromNow(3, 9, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Praça Roosevelt",
      address: "Praça Franklin Roosevelt, Consolação, São Paulo",
      neighborhood: "Centro",
      latitude: -23.5489,
      longitude: -46.6464,
      visibility: "public",
      capacity: 120,
      status: "published",
    },
    {
      id: "evt_com_tiros",
      slug: "treino-de-tiros-terca",
      hostId: "usr_marina",
      communityId: "com_corre_minhocao",
      title: "Treino de tiros na Roosevelt",
      description: "Aquecimento de 2 km + 8x400m com recuperação ativa.",
      category: "sports",
      coverPreset: "terrace-wave",
      startsAt: offsetFromNow(5, 19, 30),
      endsAt: offsetFromNow(5, 21, 0),
      timezone: "America/Sao_Paulo",
      venueName: "Praça Roosevelt",
      address: "Praça Franklin Roosevelt, Consolação, São Paulo",
      neighborhood: "Centro",
      latitude: -23.5489,
      longitude: -46.6464,
      visibility: "public",
      capacity: 80,
      status: "published",
    },
    {
      id: "evt_com_samba_sexta",
      slug: "roda-de-sexta-treze-de-maio",
      hostId: "usr_marina",
      communityId: "com_roda_bixiga",
      title: "Roda de sexta na Treze de Maio",
      description: "Samba de mesa aberto com repertório de fim de ano. Chegue cedo para pegar lugar perto da roda.",
      category: "music",
      coverPreset: "sunset-poster",
      startsAt: offsetFromNow(2, 20, 0),
      endsAt: offsetFromNow(2, 23, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Bar do Zé",
      address: "Rua Treze de Maio, 412, Bela Vista, São Paulo",
      neighborhood: "Bela Vista",
      latitude: -23.5567,
      longitude: -46.6458,
      visibility: "public",
      capacity: 150,
      status: "published",
    },
    {
      id: "evt_com_torto_arado",
      slug: "clube-livro-torto-arado",
      hostId: "usr_lucas",
      communityId: "com_clube_livro",
      title: "\"Torto Arado\", últimos capítulos",
      description: "Encontro aberto para novos leitores conhecerem o clube e debater o desfecho do livro.",
      category: "culture",
      coverPreset: "chalk-gallery",
      startsAt: offsetFromNow(6, 19, 30),
      endsAt: offsetFromNow(6, 21, 30),
      timezone: "America/Sao_Paulo",
      venueName: "Livraria da Vila",
      address: "Rua Fradique Coutinho, 915, Vila Madalena, São Paulo",
      neighborhood: "Vila Madalena",
      latitude: -23.5579,
      longitude: -46.6915,
      visibility: "public",
      capacity: 30,
      status: "published",
    },
  ];

  const commNameMap = new Map(demoCommunities.map((c) => [c.id, c.name]));
  for (const evt of demoCommunityEvents) {
    await db
      .insert(events)
      .values({
        ...evt,
        searchText: buildEventSearchText({
          title: evt.title,
          venueName: evt.venueName,
          neighborhood: evt.neighborhood,
          description: evt.description,
          category: evt.category as EventCategory,
          communityName: commNameMap.get(evt.communityId) ?? null,
        }),
      })
      .onConflictDoNothing({ target: events.id });
    await db
      .insert(rsvps)
      .values({
        id: `rsvp_${evt.id}_host`,
        eventId: evt.id,
        userId: evt.hostId,
        status: "going",
        plusOnes: 0,
        checkInToken: generateOpaqueToken(12),
      })
      .onConflictDoNothing({ target: rsvps.id });
  }

  // Demo community feed posts (announcement, poll, threads)
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
  await db
    .insert(communityPosts)
    .values([
      {
        id: "cpost_corre_notice",
        communityId: "com_corre_minhocao",
        authorId: "usr_camila",
        type: "announcement",
        title: "Treino de terça mudou para a Praça Roosevelt",
        body: "Enquanto o Minhocão estiver em manutenção, a saída das terças é na Praça Roosevelt às 19h30. Mesmo ritmo, mesmos grupos de pace.",
        pinned: true,
        locked: false,
        lastActivityAt: hoursAgo(24),
        createdAt: hoursAgo(24),
      },
      {
        id: "cpost_corre_poll",
        communityId: "com_corre_minhocao",
        authorId: "usr_rafael",
        type: "poll",
        title: "Qual distância no longão de dezembro?",
        body: "Vamos fechar o percurso junto com o pessoal da hidratação.",
        pinned: false,
        locked: false,
        pollAllowMultiple: false,
        pollClosesAt: offsetFromNow(2, 20, 0),
        pollHideResults: false,
        lastActivityAt: hoursAgo(4),
        createdAt: hoursAgo(5),
      },
      {
        id: "cpost_corre_bike",
        communityId: "com_corre_minhocao",
        authorId: "usr_lucas",
        type: "thread",
        title: "Alguém vai de bike até a largada de domingo?",
        body: "Saio da Vila Mariana por volta das 6h15. Dá pra irmos juntos e deixar as bikes no bicicletário da praça. @marina topa?",
        pinned: false,
        locked: false,
        lastActivityAt: hoursAgo(1),
        createdAt: hoursAgo(2),
      },
      {
        id: "cpost_samba_notice",
        communityId: "com_roda_bixiga",
        authorId: "usr_marina",
        type: "announcement",
        title: "Repertório de dezembro no ar",
        body: "Lista com as 32 músicas da roda de fim de ano. Quem toca cavaco, olha os tons novos antes de sexta!",
        pinned: true,
        locked: false,
        lastActivityAt: hoursAgo(12),
        createdAt: hoursAgo(12),
      },
    ])
    .onConflictDoNothing({ target: communityPosts.id });

  await db
    .insert(communityPollOptions)
    .values([
      { id: "cpopt_10k", postId: "cpost_corre_poll", label: "10 km", sortOrder: 0 },
      { id: "cpopt_15k", postId: "cpost_corre_poll", label: "15 km", sortOrder: 1 },
      { id: "cpopt_21k", postId: "cpost_corre_poll", label: "21 km, meia completa", sortOrder: 2 },
    ])
    .onConflictDoNothing({ target: communityPollOptions.id });

  await db
    .insert(communityPollVotes)
    .values([
      { postId: "cpost_corre_poll", optionId: "cpopt_15k", userId: "usr_camila" },
      { postId: "cpost_corre_poll", optionId: "cpopt_15k", userId: "usr_marina" },
      { postId: "cpost_corre_poll", optionId: "cpopt_21k", userId: "usr_rafael" },
    ])
    .onConflictDoNothing();

  await db
    .insert(communityPostReplies)
    .values([
      {
        id: "crep_corre_1",
        postId: "cpost_corre_bike",
        communityId: "com_corre_minhocao",
        authorId: "usr_marina",
        body: "Topo demais! Te encontro na esquina da Vergueiro às 6h20.",
        createdAt: hoursAgo(1),
      },
    ])
    .onConflictDoNothing({ target: communityPostReplies.id });

  await db
    .insert(communityPostReactions)
    .values([
      { postId: "cpost_corre_poll", userId: "usr_marina", emoji: "🔥" },
      { postId: "cpost_corre_poll", userId: "usr_camila", emoji: "🙌" },
      { postId: "cpost_corre_bike", userId: "usr_camila", emoji: "👍" },
    ])
    .onConflictDoNothing();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bundle = await createDatabase();
  const seeded = await seedIfEmpty(bundle.db);
  console.log(seeded ? "Seeded Festita demo data." : "Database already has users; skipped seed.");
  await bundle.close();
}
