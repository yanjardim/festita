export interface CoverPreset {
  id: string;
  label: string;
  bg: string;
  accent: string;
  secondary: string;
  ink: string;
  pattern: "sunburst" | "stripes" | "confetti" | "arch" | "grid" | "wave";
}

export const festitaCoverPresets: readonly CoverPreset[] = [
  {
    id: "sunset-poster",
    label: "Sunset poster",
    bg: "#E84225",
    accent: "#F5B301",
    secondary: "#12141A",
    ink: "#FFFFFF",
    pattern: "sunburst",
  },
  {
    id: "lagoon-ticket",
    label: "Lagoon press",
    bg: "#0D8A6A",
    accent: "#F5B301",
    secondary: "#E3F6F0",
    ink: "#FFFFFF",
    pattern: "arch",
  },
  {
    id: "midnight-vinyl",
    label: "Midnight vinyl",
    bg: "#12141A",
    accent: "#FF5C3D",
    secondary: "#FFCA2C",
    ink: "#F5F6F8",
    pattern: "stripes",
  },
  {
    id: "marigold-block",
    label: "Marigold street",
    bg: "#F5B301",
    accent: "#E84225",
    secondary: "#12141A",
    ink: "#12141A",
    pattern: "confetti",
  },
  {
    id: "chalk-gallery",
    label: "Chalk gallery",
    bg: "#ECEFF3",
    accent: "#E84225",
    secondary: "#0D8A6A",
    ink: "#12141A",
    pattern: "grid",
  },
  {
    id: "terrace-wave",
    label: "Terrace evening",
    bg: "#1B2A41",
    accent: "#F5B301",
    secondary: "#22C49A",
    ink: "#F5F6F8",
    pattern: "wave",
  },
] as const;

export function getCoverPreset(id?: string | null): CoverPreset {
  return festitaCoverPresets.find((preset) => preset.id === id) ?? festitaCoverPresets[0]!;
}
