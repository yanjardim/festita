import { z } from "zod";
import type { UserSummary } from "./schemas";

// --- Trust & safety: platform reports, blocking, moderation -------------------

/**
 * What can be reported to Festita. Event chat messages and event wall comments are the same
 * rows (the event page previews the chat), so `event_comment` is accepted and stored as
 * `event_chat_message`.
 */
export const REPORT_TARGET_TYPES = [
  "user",
  "event",
  "event_chat_message",
  "event_comment",
  "community",
  "community_post",
  "community_reply",
] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = [
  "spam",
  "harassment",
  "hate",
  "sexual",
  "violence",
  "illegal",
  "impersonation",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_RESOLUTIONS = ["content_removed", "user_suspended", "no_violation", "other"] as const;
export type ReportResolution = (typeof REPORT_RESOLUTIONS)[number];

/** Target types whose content an admin can take down (a person is suspended instead). */
export const REMOVABLE_REPORT_TARGET_TYPES = [
  "event",
  "event_chat_message",
  "event_comment",
  "community",
  "community_post",
  "community_reply",
] as const satisfies readonly ReportTargetType[];
export type RemovableReportTargetType = (typeof REMOVABLE_REPORT_TARGET_TYPES)[number];

/** Folds aliases so one piece of content always has one target type. */
export function canonicalReportTargetType(type: ReportTargetType): Exclude<ReportTargetType, "event_comment"> {
  return type === "event_comment" ? "event_chat_message" : type;
}

const idSchema = z.string().trim().min(1).max(120);

export const createReportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: idSchema,
  reason: z.enum(REPORT_REASONS),
  details: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type CreateReportInput = z.input<typeof createReportSchema>;

export const adminReportsQuerySchema = z.object({
  status: z.enum([...REPORT_STATUSES, "all"]).default("open"),
  targetType: z.enum(REPORT_TARGET_TYPES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AdminReportsQuery = z.input<typeof adminReportsQuerySchema>;

export const updateReportSchema = z.object({
  status: z.enum(["resolved", "dismissed"]),
  resolution: z.enum(REPORT_RESOLUTIONS).optional(),
  moderatorNote: z.string().trim().max(1000).optional(),
});
export type UpdateReportInput = z.infer<typeof updateReportSchema>;

export const removeContentSchema = z.object({
  targetType: z.enum(REMOVABLE_REPORT_TARGET_TYPES),
  targetId: idSchema,
  reportId: idSchema.optional(),
  moderatorNote: z.string().trim().max(1000).optional(),
});
export type RemoveContentInput = z.infer<typeof removeContentSchema>;

export const suspendUserSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  reportId: idSchema.optional(),
});
export type SuspendUserInput = z.infer<typeof suspendUserSchema>;

// --- DTOs --------------------------------------------------------------------

export interface ReportReceiptDto {
  id: string;
  status: ReportStatus;
  createdAt: string;
}

export interface CreateReportResponse {
  report: ReportReceiptDto;
  /** True when the same person already had an open report on this content. */
  deduped: boolean;
}

export interface BlockedUserDto {
  user: UserSummary;
  createdAt: string;
}

/** The reported content as an admin sees it, inline in the queue. */
export interface ReportTargetPreviewDto {
  type: Exclude<ReportTargetType, "event_comment">;
  id: string;
  /** False when the content was deleted for good (by its author or a cascade). */
  exists: boolean;
  /** Soft-deleted, archived, or taken down by an admin. */
  removed: boolean;
  /** Event title, community name, thread title or the person's name. */
  title: string | null;
  /** The message, reply, post body, description or bio. */
  excerpt: string | null;
  /** Where the content lives (event or community name) when that is not the title. */
  context: string | null;
  author: (UserSummary & { suspended: boolean }) | null;
  /** Web path to open the content in its place. */
  linkPath: string | null;
}

export interface AdminReportDto {
  id: string;
  targetType: Exclude<ReportTargetType, "event_comment">;
  targetId: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  resolution: ReportResolution | null;
  moderatorNote: string | null;
  reporter: UserSummary | null;
  resolvedBy: UserSummary | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  target: ReportTargetPreviewDto;
  /** Open reports on the same content, this one included. */
  openReportsOnTarget: number;
}

export interface AdminReportsResponse {
  reports: AdminReportDto[];
  counts: Record<ReportStatus, number>;
}
