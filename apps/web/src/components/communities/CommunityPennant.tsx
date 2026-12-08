import * as React from "react";
import { getCommunityAccent } from "@festita/design-tokens";
import { getCommunityMonogram } from "@festita/shared";
import { useResolveMediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

export type PennantSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<PennantSize, string> = {
  xs: "h-[18px] w-[14px] text-[7px]",
  sm: "h-[29px] w-[22px] text-[9px]",
  md: "h-[68px] w-[52px] text-[20px]",
  lg: "h-[112px] w-[84px] text-[30px]",
  xl: "h-[188px] w-[142px] text-[52px]",
};

export interface CommunityPennantProps {
  name: string;
  accent?: string | null;
  avatarUrl?: string | null;
  size?: PennantSize;
  className?: string;
}

/**
 * The Festita community signature (*flâmula*): every community wears a pennant
 * with a cut-out bottom and top hanging sleeve, while people stay round avatars.
 */
export function CommunityPennant({
  name,
  accent,
  avatarUrl,
  size = "md",
  className,
}: CommunityPennantProps) {
  const palette = getCommunityAccent(accent);
  const resolvedAvatar = useResolveMediaUrl(avatarUrl);
  const monogram = getCommunityMonogram(name);
  const showSleeve = size !== "xs" && size !== "sm";

  return (
    <span
      role="img"
      aria-label={name}
      style={{
        backgroundColor: palette.accent,
        color: palette.onAccent,
        clipPath: "polygon(0 0, 100% 0, 100% 100%, 50% 79%, 0 100%)",
      }}
      className={cn(
        "relative inline-grid shrink-0 select-none place-items-center overflow-hidden font-display font-extrabold tracking-[-0.02em]",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {resolvedAvatar ? (
        <img
          src={resolvedAvatar}
          alt={name}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <span className="pb-[18%] leading-none">{monogram}</span>
      )}
      {showSleeve && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[11%] bg-black/18"
        />
      )}
    </span>
  );
}
