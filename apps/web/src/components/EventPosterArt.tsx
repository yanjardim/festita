import { getCoverPreset } from "@festita/design-tokens";
import { cn } from "@/lib/utils";

export function EventPosterArt({
  coverUrl,
  coverPreset,
  title,
  className,
}: {
  coverUrl?: string | null;
  coverPreset?: string | null;
  title: string;
  className?: string;
}) {
  if (coverUrl) {
    return (
      <img
        src={coverUrl}
        alt={title}
        className={cn("h-full w-full object-cover", className)}
      />
    );
  }

  const preset = getCoverPreset(coverPreset);

  return (
    <div
      className={cn("relative h-full w-full overflow-hidden", className)}
      style={{ backgroundColor: preset.bg }}
      aria-label={title}
    >
      <svg
        viewBox="0 0 400 240"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        aria-hidden="true"
      >
        {preset.pattern === "sunburst" && (
          <>
            <circle cx="320" cy="48" r="94" fill={preset.accent} />
            <circle cx="320" cy="48" r="44" fill={preset.secondary} />
            <path d="M0 190 Q140 130 280 185 T400 170 L400 240 L0 240 Z" fill={preset.secondary} opacity="0.22" />
            <circle cx="64" cy="182" r="24" fill={preset.accent} opacity="0.85" />
          </>
        )}
        {preset.pattern === "arch" && (
          <>
            <path d="M40 240 L40 100 A80 80 0 0 1 200 100 L200 240 Z" fill={preset.secondary} opacity="0.22" />
            <path d="M220 240 L220 120 A70 70 0 0 1 360 120 L360 240 Z" fill={preset.accent} />
            <circle cx="120" cy="76" r="22" fill={preset.accent} />
          </>
        )}
        {preset.pattern === "stripes" && (
          <>
            <rect x="0" y="34" width="400" height="24" fill={preset.accent} opacity="0.88" />
            <rect x="0" y="76" width="400" height="10" fill={preset.secondary} opacity="0.85" />
            <circle cx="310" cy="166" r="56" fill={preset.accent} />
            <circle cx="310" cy="166" r="18" fill={preset.bg} />
          </>
        )}
        {preset.pattern === "confetti" && (
          <>
            <rect x="28" y="28" width="54" height="54" rx="8" fill={preset.accent} transform="rotate(-12 55 55)" />
            <circle cx="318" cy="74" r="44" fill={preset.secondary} />
            <polygon points="180,140 230,210 130,210" fill={preset.accent} />
            <circle cx="290" cy="186" r="18" fill={preset.accent} />
          </>
        )}
        {preset.pattern === "grid" && (
          <>
            <g stroke={preset.ink} strokeOpacity="0.12" strokeWidth="1.5">
              <line x1="80" y1="0" x2="80" y2="240" />
              <line x1="160" y1="0" x2="160" y2="240" />
              <line x1="240" y1="0" x2="240" y2="240" />
              <line x1="320" y1="0" x2="320" y2="240" />
              <line x1="0" y1="60" x2="400" y2="60" />
              <line x1="0" y1="120" x2="400" y2="120" />
              <line x1="0" y1="180" x2="400" y2="180" />
            </g>
            <circle cx="280" cy="120" r="62" fill={preset.accent} />
            <rect x="44" y="88" width="96" height="96" rx="12" fill={preset.secondary} />
          </>
        )}
        {preset.pattern === "wave" && (
          <>
            <path d="M0 140 Q100 80 200 140 T400 140 L400 240 L0 240 Z" fill={preset.secondary} opacity="0.45" />
            <path d="M0 182 Q120 132 240 182 T400 176 L400 240 L0 240 Z" fill={preset.accent} />
            <circle cx="88" cy="68" r="32" fill={preset.accent} />
          </>
        )}
      </svg>
    </div>
  );
}
