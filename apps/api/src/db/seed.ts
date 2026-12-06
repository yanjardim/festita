import { and, count, eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import type { AppDb } from "./client.js";
import { createDatabase } from "./client.js";
import {
  accounts,
  eventBringItems,
  eventBroadcasts,
  eventComments,
  eventPollOptions,
  eventPolls,
  eventPollVotes,
  events,
  friendCircleMembers,
  friendCircles,
  friendships,
  rsvps,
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

  await db.insert(events).values(seededEvents);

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

  await db.insert(eventComments).values([
    {
      id: "cmt_1",
      eventId: "evt_vinyl",
      authorId: "usr_lucas",
      guestName: null,
      body: "Bringing a couple of 70s MPB records and some chilled orange wine.",
    },
    {
      id: "cmt_2",
      eventId: "evt_vinyl",
      authorId: "usr_camila",
      guestName: null,
      body: "Can't wait! Is there bike parking inside the building?",
    },
  ]);

  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const bundle = await createDatabase();
  const seeded = await seedIfEmpty(bundle.db);
  console.log(seeded ? "Seeded Festita demo data." : "Database already has users; skipped seed.");
  await bundle.close();
}
