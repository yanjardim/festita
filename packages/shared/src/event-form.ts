import { z } from "zod";
import { EVENT_CATEGORIES, EVENT_VISIBILITIES, type CreateEventInput } from "./schemas";
import {
  isValidTicketPrice,
  parsePriceInputToCents,
  REFUND_POLICIES,
  TICKETING_MODES,
} from "./payments";

/**
 * Shared rules for the "create event" form, used by the web and mobile screens.
 * Values are the form's own shape (strings for free text and money, Dates for times),
 * so both apps can bind inputs directly and get the same validation messages.
 */

export const EVENT_FORM_LIMITS = {
  title: 120,
  venue: 120,
  neighborhood: 120,
  address: 240,
  accessInstructions: 500,
  description: 4000,
  capacity: 100_000,
  bringLabel: 100,
  bringQuantity: 40,
} as const;

export interface EventFormMessages {
  titleRequired: string;
  titleShort: string;
  startsRequired: string;
  startsPast: string;
  endsBeforeStart: string;
  venueRequired: string;
  neighborhoodRequired: string;
  tooLong: (max: number) => string;
  capacityInvalid: string;
  priceInvalid: string;
}

export function createEventFormSchema(m: EventFormMessages) {
  return z
    .object({
      title: z
        .string()
        .trim()
        .min(1, m.titleRequired)
        .min(3, m.titleShort)
        .max(EVENT_FORM_LIMITS.title, m.tooLong(EVENT_FORM_LIMITS.title)),
      description: z.string().trim().max(EVENT_FORM_LIMITS.description, m.tooLong(EVENT_FORM_LIMITS.description)),
      category: z.enum(EVENT_CATEGORIES),
      coverPreset: z.string(),
      coverUrl: z.string().nullable(),
      startsAt: z.date().nullable(),
      endsAt: z.date().nullable(),
      venueName: z
        .string()
        .trim()
        .min(1, m.venueRequired)
        .max(EVENT_FORM_LIMITS.venue, m.tooLong(EVENT_FORM_LIMITS.venue)),
      neighborhood: z
        .string()
        .trim()
        .min(1, m.neighborhoodRequired)
        .max(EVENT_FORM_LIMITS.neighborhood, m.tooLong(EVENT_FORM_LIMITS.neighborhood)),
      address: z.string().trim().max(EVENT_FORM_LIMITS.address, m.tooLong(EVENT_FORM_LIMITS.address)),
      accessInstructions: z
        .string()
        .trim()
        .max(EVENT_FORM_LIMITS.accessInstructions, m.tooLong(EVENT_FORM_LIMITS.accessInstructions)),
      revealAddressOnRsvp: z.boolean(),
      discussionEnabled: z.boolean(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      visibility: z.enum(EVENT_VISIBILITIES),
      communityId: z.string().nullable().optional(),
      capacity: z.string(),
      admission: z.enum(TICKETING_MODES),
      price: z.string(),
      refundPolicy: z.enum(REFUND_POLICIES),
      bringItems: z.array(
        z.object({
          label: z.string().trim().max(EVENT_FORM_LIMITS.bringLabel, m.tooLong(EVENT_FORM_LIMITS.bringLabel)),
          quantity: z
            .string()
            .trim()
            .max(EVENT_FORM_LIMITS.bringQuantity, m.tooLong(EVENT_FORM_LIMITS.bringQuantity)),
        }),
      ),
    })
    .superRefine((v, ctx) => {
      if (!v.startsAt) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["startsAt"], message: m.startsRequired });
      } else if (v.startsAt.getTime() < Date.now()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["startsAt"], message: m.startsPast });
      }

      if (v.endsAt && v.startsAt && v.endsAt.getTime() <= v.startsAt.getTime()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["endsAt"], message: m.endsBeforeStart });
      }

      const capacity = v.capacity.trim();
      if (capacity) {
        const n = Number(capacity);
        if (!/^\d+$/.test(capacity) || n < 1 || n > EVENT_FORM_LIMITS.capacity) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["capacity"], message: m.capacityInvalid });
        }
      }

      if (v.admission === "paid" && !isValidTicketPrice(parsePriceInputToCents(v.price))) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["price"], message: m.priceInvalid });
      }
    });
}

export type EventFormValues = z.input<ReturnType<typeof createEventFormSchema>>;

/** Maps validated form values to the create-event request body. */
export function toCreateEventRequest(v: EventFormValues, timezone: string): CreateEventInput {
  if (!v.startsAt) throw new Error("Event form was submitted without a start time");
  const priceCents = parsePriceInputToCents(v.price);
  const paid = v.admission === "paid" && isValidTicketPrice(priceCents);
  return {
    title: v.title.trim(),
    description: v.description.trim(),
    category: v.category,
    coverUrl: v.coverUrl,
    coverPreset: v.coverPreset,
    startsAt: v.startsAt.toISOString(),
    endsAt: v.endsAt ? v.endsAt.toISOString() : null,
    timezone,
    venueName: v.venueName.trim(),
    address: v.address.trim(),
    neighborhood: v.neighborhood.trim(),
    accessInstructions: v.accessInstructions.trim() || null,
    revealAddressOnRsvp: v.revealAddressOnRsvp,
    discussionEnabled: v.discussionEnabled,
    latitude: v.latitude,
    longitude: v.longitude,
    visibility: v.visibility,
    communityId: v.communityId ?? null,
    capacity: v.capacity.trim() ? Number(v.capacity.trim()) : null,
    cohostIds: [],
    initialBringItems: v.bringItems
      .filter((i) => i.label.trim())
      .map((i) => ({ label: i.label.trim(), quantity: i.quantity.trim() || "1" })),
    inviteUserIds: [],
    inviteCircleIds: [],
    ticketing: paid ? { priceCents: priceCents!, currency: "BRL", refundPolicy: v.refundPolicy } : null,
  };
}

/** Reads the first message of a field's errors (form errors may be issue objects or strings). */
export function formErrorMessage(errors: readonly unknown[] | undefined): string | null {
  const first = errors?.[0];
  if (!first) return null;
  if (typeof first === "string") return first;
  if (typeof first === "object" && "message" in first && typeof first.message === "string") {
    return first.message;
  }
  return null;
}
