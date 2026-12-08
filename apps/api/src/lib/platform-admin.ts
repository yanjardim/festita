/**
 * Platform admins (Festita staff who review reports) are listed by email in
 * PLATFORM_ADMIN_EMAILS, comma-separated. Emails compare case-insensitively.
 */
export function parsePlatformAdminEmails(raw: string | Iterable<string> | undefined | null): Set<string> {
  const values = typeof raw === "string" ? raw.split(",") : raw ? [...raw] : [];
  return new Set(values.map((v) => v.trim().toLowerCase()).filter((v) => v.includes("@")));
}

export interface PlatformAdminPolicy {
  emails: ReadonlySet<string>;
  /**
   * When true, the account's email must be verified too. On in production: otherwise anyone
   * could sign up with an admin address nobody has registered yet and inherit admin rights.
   */
  requireVerifiedEmail: boolean;
}

export function createPlatformAdminPolicy(options: {
  emails?: string | Iterable<string> | null;
  requireVerifiedEmail?: boolean;
}): PlatformAdminPolicy {
  return {
    emails: parsePlatformAdminEmails(options.emails ?? process.env.PLATFORM_ADMIN_EMAILS),
    requireVerifiedEmail: options.requireVerifiedEmail ?? process.env.NODE_ENV === "production",
  };
}

export function isPlatformAdmin(
  policy: PlatformAdminPolicy,
  user: { email: string; emailVerified?: boolean | null; suspendedAt?: Date | null } | null | undefined,
): boolean {
  if (!user || user.suspendedAt) return false;
  if (!policy.emails.has(user.email.trim().toLowerCase())) return false;
  return !policy.requireVerifiedEmail || user.emailVerified === true;
}
