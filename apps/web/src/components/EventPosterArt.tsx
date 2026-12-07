import * as React from "react";
import { getCoverPreset } from "@festita/design-tokens";
import { useResolveMediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

export function EventPosterArt({
  coverUrl,
  coverPreset,
  title,
  className,
  priority = false,
  width,
  height,
}: {
  coverUrl?: string | null;
  coverPreset?: string | null;
  title: string;
  className?: string;
  priority?: boolean;
  width?: number;
  height?: number;
}) {
  const uid = React.useId().replace(/:/g, "");
  const resolvedCover = useResolveMediaUrl(coverUrl);
  if (resolvedCover) {
    return (
      <img
        src={resolvedCover}
        alt={title}
        width={width ?? 800}
        height={height ?? 450}
        loading={priority ? "eager" : "lazy"}
        decoding={priority ? "sync" : "async"}
        fetchPriority={priority ? "high" : "auto"}
        className={cn("h-full w-full object-cover", className)}
      />
    );
  }

  const preset = getCoverPreset(coverPreset);
  const gradId = `festita-grad-${preset.id}-${uid}`;
  const glowId = `festita-glow-${preset.id}-${uid}`;

  return (
    <div
      className={cn("relative h-full w-full overflow-hidden", className)}
      style={{
        background: `linear-gradient(135deg, ${preset.bg} 0%, ${preset.bgEnd} 100%)`,
      }}
      role="img"
      aria-label={title}
    >
      <svg
        viewBox="0 0 400 240"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={gradId} cx="76%" cy="24%" r="65%">
            <stop offset="0%" stopColor={preset.accent} stopOpacity="0.65" />
            <stop offset="55%" stopColor={preset.secondary} stopOpacity="0.22" />
            <stop offset="100%" stopColor={preset.bg} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={glowId} cx="20%" cy="82%" r="55%">
            <stop offset="0%" stopColor={preset.secondary} stopOpacity="0.45" />
            <stop offset="100%" stopColor={preset.bg} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="400" height="240" fill={`url(#${gradId})`} />
        <rect width="400" height="240" fill={`url(#${glowId})`} />

        {/* Warm festive string-light bokeh & atmospheric hospitality motifs */}
        {preset.pattern === "sunburst" && (
          <>
            <path d="M-10 42 Q200 96 410 34" stroke={preset.accent} strokeOpacity="0.35" strokeWidth="1.5" fill="none" />
            <circle cx="72" cy="56" r="14" fill={preset.accent} opacity="0.24" />
            <circle cx="72" cy="56" r="5" fill="#FFF7D6" opacity="0.88" />
            <circle cx="195" cy="68" r="18" fill={preset.accent} opacity="0.22" />
            <circle cx="195" cy="68" r="6" fill="#FFF7D6" opacity="0.92" />
            <circle cx="322" cy="52" r="22" fill={preset.accent} opacity="0.26" />
            <circle cx="322" cy="52" r="7" fill="#FFF7D6" opacity="0.95" />
            <circle cx="338" cy="182" r="58" fill={preset.secondary} opacity="0.28" />
          </>
        )}

        {preset.pattern === "arch" && (
          <>
            <path d="M52 240 L52 104 A68 68 0 0 1 188 104 L188 240 Z" fill="#FFFFFF" opacity="0.08" />
            <path d="M214 240 L214 126 A64 64 0 0 1 342 126 L342 240 Z" fill={preset.secondary} opacity="0.22" />
            <circle cx="290" cy="58" r="24" fill={preset.accent} opacity="0.35" />
            <circle cx="290" cy="58" r="9" fill="#FFF7D6" opacity="0.9" />
          </>
        )}

        {preset.pattern === "stripes" && (
          <>
            <circle cx="304" cy="128" r="74" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="1.5" fill="none" />
            <circle cx="304" cy="128" r="54" stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1.5" fill="none" />
            <circle cx="304" cy="128" r="34" fill={preset.accent} opacity="0.82" />
            <circle cx="304" cy="128" r="9" fill={preset.bg} />
            <circle cx="88" cy="68" r="16" fill={preset.secondary} opacity="0.35" />
            <circle cx="88" cy="68" r="5" fill="#FFF7D6" opacity="0.9" />
          </>
        )}

        {preset.pattern === "confetti" && (
          <>
            <circle cx="84" cy="54" r="24" fill={preset.accent} opacity="0.26" />
            <circle cx="84" cy="54" r="8" fill="#FFF7D6" opacity="0.92" />
            <circle cx="212" cy="40" r="18" fill={preset.accent} opacity="0.22" />
            <circle cx="212" cy="40" r="6" fill="#FFF7D6" opacity="0.88" />
            <circle cx="328" cy="76" r="28" fill={preset.secondary} opacity="0.32" />
            <circle cx="328" cy="76" r="9" fill="#FFF7D6" opacity="0.92" />
            <circle cx="146" cy="176" r="42" fill={preset.accent} opacity="0.16" />
          </>
        )}

        {preset.pattern === "grid" && (
          <>
            <circle cx="116" cy="164" r="62" fill={preset.secondary} opacity="0.22" />
            <circle cx="292" cy="72" r="44" fill={preset.accent} opacity="0.28" />
            <circle cx="292" cy="72" r="11" fill="#FFF7D6" opacity="0.92" />
            <path d="M0 198 Q130 156 260 192 T400 176 L400 240 L0 240 Z" fill="#FFFFFF" opacity="0.06" />
          </>
        )}

        {preset.pattern === "wave" && (
          <>
            <path d="M0 150 Q110 100 220 148 T400 134 L400 240 L0 240 Z" fill={preset.secondary} opacity="0.25" />
            <path d="M0 186 Q130 146 250 186 T400 174 L400 240 L0 240 Z" fill={preset.accent} opacity="0.18" />
            <circle cx="96" cy="64" r="26" fill={preset.accent} opacity="0.3" />
            <circle cx="96" cy="64" r="8" fill="#FFF7D6" opacity="0.9" />
          </>
        )}
      </svg>
    </div>
  );
}
