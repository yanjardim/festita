export const COMMUNITY_ACCENT_IDS = [
  "hibisco",
  "urucum",
  "maracuja",
  "jade",
  "mar",
  "anil",
  "acai",
  "ipe",
] as const;

export type CommunityAccentId = (typeof COMMUNITY_ACCENT_IDS)[number];

export interface CommunityAccentPalette {
  id: CommunityAccentId;
  label: string;
  /** Primary accent fill (pennant, primary CTA on community header, poll bars). */
  accent: string;
  /** High-contrast foreground printed directly on `accent`. */
  onAccent: string;
  /** Soft tint background for light mode (pinned notice, role badge, active reaction). */
  tint: string;
  /** Deep legible ink printed on `tint` in light mode. */
  ink: string;
  /** Soft dark tint background for dark mode. */
  darkTint: string;
  /** Bright legible ink printed on `darkTint` in dark mode. */
  darkInk: string;
}

export const festitaCommunityAccents: Record<CommunityAccentId, CommunityAccentPalette> = {
  hibisco: {
    id: "hibisco",
    label: "Hibisco",
    accent: "#D41948",
    onAccent: "#FFFFFF",
    tint: "#FDE8EE",
    ink: "#9F1537",
    darkTint: "#3A1320",
    darkInk: "#FFA8BF",
  },
  urucum: {
    id: "urucum",
    label: "Urucum",
    accent: "#E8622A",
    onAccent: "#0B1F1E",
    tint: "#FDEBE2",
    ink: "#8F3410",
    darkTint: "#3B1E11",
    darkInk: "#FFB997",
  },
  maracuja: {
    id: "maracuja",
    label: "Maracujá",
    accent: "#FFB800",
    onAccent: "#0B1F1E",
    tint: "#FFF6D6",
    ink: "#664600",
    darkTint: "#33280B",
    darkInk: "#FFE28A",
  },
  jade: {
    id: "jade",
    label: "Jade",
    accent: "#12B886",
    onAccent: "#0B1F1E",
    tint: "#E3F9F2",
    ink: "#0A6B4E",
    darkTint: "#0D2E25",
    darkInk: "#80EBD0",
  },
  mar: {
    id: "mar",
    label: "Mar",
    accent: "#0A7FA8",
    onAccent: "#FFFFFF",
    tint: "#E2F3F9",
    ink: "#075A77",
    darkTint: "#0D2936",
    darkInk: "#8BD8F4",
  },
  anil: {
    id: "anil",
    label: "Anil",
    accent: "#3442C9",
    onAccent: "#FFFFFF",
    tint: "#E9EBFB",
    ink: "#26309A",
    darkTint: "#181D46",
    darkInk: "#B4BCFF",
  },
  acai: {
    id: "acai",
    label: "Açaí",
    accent: "#5B2A86",
    onAccent: "#FFFFFF",
    tint: "#F0E8F7",
    ink: "#4A1F70",
    darkTint: "#28153B",
    darkInk: "#D9B8F7",
  },
  ipe: {
    id: "ipe",
    label: "Ipê",
    accent: "#B23A8E",
    onAccent: "#FFFFFF",
    tint: "#F8E7F3",
    ink: "#8A2A6D",
    darkTint: "#36152D",
    darkInk: "#F3B0DF",
  },
};

export const festitaCommunityAccentList: readonly CommunityAccentPalette[] = COMMUNITY_ACCENT_IDS.map(
  (id) => festitaCommunityAccents[id],
);

export function getCommunityAccent(id?: string | null): CommunityAccentPalette {
  if (id && id in festitaCommunityAccents) {
    return festitaCommunityAccents[id as CommunityAccentId];
  }
  return festitaCommunityAccents.hibisco;
}
