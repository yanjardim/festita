export interface CoverPreset {
  id: string;
  label: string;
  bg: string;
  bgEnd: string;
  accent: string;
  secondary: string;
  ink: string;
  pattern: "sunburst" | "stripes" | "confetti" | "arch" | "grid" | "wave";
}

export const festitaCoverPresets: readonly CoverPreset[] = [
  {
    id: "sunset-poster",
    label: "Rooftop spritz",
    bg: "#1F1324",
    bgEnd: "#9E1B42",
    accent: "#FFB800",
    secondary: "#F22E5B",
    ink: "#FFF8F2",
    pattern: "sunburst",
  },
  {
    id: "lagoon-ticket",
    label: "Botanical courtyard",
    bg: "#0B2421",
    bgEnd: "#145345",
    accent: "#FFB800",
    secondary: "#25D39F",
    ink: "#F8F6F1",
    pattern: "arch",
  },
  {
    id: "midnight-vinyl",
    label: "Midnight vinyl",
    bg: "#0B1B1D",
    bgEnd: "#1D2C3A",
    accent: "#F22E5B",
    secondary: "#FFB800",
    ink: "#F8F6F1",
    pattern: "stripes",
  },
  {
    id: "marigold-block",
    label: "Golden string lights",
    bg: "#4A220B",
    bgEnd: "#B85B0A",
    accent: "#FFD147",
    secondary: "#F22E5B",
    ink: "#FFF9EE",
    pattern: "confetti",
  },
  {
    id: "chalk-gallery",
    label: "Velvet supper",
    bg: "#261420",
    bgEnd: "#5A1F38",
    accent: "#FFB800",
    secondary: "#F58FA8",
    ink: "#FFF7F4",
    pattern: "grid",
  },
  {
    id: "terrace-wave",
    label: "Riviera dusk",
    bg: "#0F1E3A",
    bgEnd: "#1F4B5C",
    accent: "#FFB800",
    secondary: "#12B886",
    ink: "#F8F6F1",
    pattern: "wave",
  },
] as const;

export function getCoverPreset(id?: string | null): CoverPreset {
  return festitaCoverPresets.find((preset) => preset.id === id) ?? festitaCoverPresets[0]!;
}
