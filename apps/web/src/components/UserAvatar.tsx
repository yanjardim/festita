import * as React from "react";
import { useResolveMediaUrl } from "@/lib/media";
import { cn, getInitials } from "@/lib/utils";

const SIZE_CLASSES = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-6 w-6 text-[10px]",
  md: "h-7 w-7 text-xs",
  lg: "h-9 w-9 text-xs",
  xl: "h-12 w-12 text-sm",
} as const;

const SIZE_PX = {
  xs: 20,
  sm: 24,
  md: 28,
  lg: 36,
  xl: 48,
} as const;

const TONE_CLASSES = {
  marigold: "bg-[var(--accent)] text-[var(--accent-foreground)]",
  going: "bg-[var(--going)] text-[var(--going-foreground)]",
  neutral: "bg-[var(--secondary)] text-[var(--foreground)]",
} as const;

export interface UserAvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  tone?: keyof typeof TONE_CLASSES;
  className?: string;
}

export function UserAvatar({
  name,
  avatarUrl,
  size = "md",
  tone = "marigold",
  className,
}: UserAvatarProps) {
  const resolved = useResolveMediaUrl(avatarUrl);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (resolved && !failed) {
    const px = SIZE_PX[size];
    return (
      <img
        src={resolved}
        alt={name}
        width={px}
        height={px}
        decoding="async"
        onError={() => setFailed(true)}
        className={cn(
          "shrink-0 rounded-full bg-[var(--secondary)] object-cover",
          SIZE_CLASSES[size],
          className,
        )}
      />
    );
  }

  return (
    <span
      aria-label={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-extrabold",
        SIZE_CLASSES[size],
        TONE_CLASSES[tone],
        className,
      )}
    >
      {getInitials(name)}
    </span>
  );
}

export interface AvatarStackUser {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface AvatarStackProps {
  users: AvatarStackUser[];
  totalCount?: number;
  max?: number;
  size?: "xs" | "sm" | "md";
  ringClassName?: string;
  className?: string;
}

export function AvatarStack({
  users,
  totalCount,
  max = 4,
  size = "sm",
  ringClassName = "ring-2 ring-[var(--card)]",
  className,
}: AvatarStackProps) {
  if (users.length === 0) return null;
  const shown = users.slice(0, max);
  const extra = Math.max(0, (totalCount ?? users.length) - shown.length);

  return (
    <div className={cn("inline-flex items-center -space-x-2", className)}>
      {shown.map((u) => (
        <UserAvatar
          key={u.id}
          name={u.displayName}
          avatarUrl={u.avatarUrl}
          size={size}
          className={ringClassName}
        />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            "inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--secondary)] font-bold text-[var(--foreground)] tabular-nums",
            SIZE_CLASSES[size],
            ringClassName,
          )}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
