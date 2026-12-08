export const festitaColors = {
  light: {
    canvas: "#F8F6F1",
    surface: "#FFFFFF",
    surfaceMuted: "#EFECE4",
    stage: "#0B1F1E",
    stageElevated: "#122E2C",
    stageInk: "#F8F6F1",
    stageMuted: "#9AB5B0",
    ink: "#0B1F1E",
    graphite: "#556461",
    fiesta: "#F22E5B",
    fiestaHover: "#D9214D",
    fiestaTint: "#FDE8EE",
    fiestaDeep: "#9F1537",
    marigold: "#FFB800",
    marigoldTint: "#FFF6D6",
    marigoldInk: "#664600",
    verdigris: "#12B886",
    verdigrisTint: "#E3F9F2",
    verdigrisDeep: "#0A6E50",
    crimson: "#D92D20",
    crimsonTint: "#FEECEB",
    hairline: "#E5E0D5",
    hairlineStrong: "#0B1F1E",
    /** Your own chat bubbles: pine green, a step lighter than the stage so it reads as colour. */
    chatMine: "#1D4A44",
    chatMineInk: "#F8F6F1",
    chatMineMuted: "#A9C6C1",
  },
  dark: {
    canvas: "#071413",
    surface: "#0E2220",
    surfaceMuted: "#15302D",
    stage: "#050F0E",
    stageElevated: "#0D201E",
    stageInk: "#F8F6F1",
    stageMuted: "#8AA6A1",
    ink: "#F8F6F1",
    graphite: "#9AB5B0",
    fiesta: "#FF4772",
    fiestaHover: "#FF5E84",
    fiestaTint: "#381420",
    fiestaDeep: "#FFB3C5",
    marigold: "#FFCA2C",
    marigoldTint: "#33280B",
    marigoldInk: "#FFE28A",
    verdigris: "#25D39F",
    verdigrisTint: "#0D2E25",
    verdigrisDeep: "#80EBD0",
    crimson: "#F04438",
    crimsonTint: "#351618",
    hairline: "#1E3A37",
    hairlineStrong: "#2E5450",
    chatMine: "#1F4A45",
    chatMineInk: "#F8F6F1",
    chatMineMuted: "#A9C6C1",
  },
} as const;

export const festitaTypography = {
  // Web and native both use the platform system font (SF Pro / Roboto / Segoe UI).
  displayFamily: "System",
  bodyFamily: "System",
  displayStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  bodyStack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  tracking: {
    wordmark: "-0.04em",
    display: "-0.03em",
    heading: "-0.02em",
    normal: "0em",
  },
} as const;

export const festitaRadii = {
  control: 10,
  poster: 16,
  ticket: 20,
  pill: 9999,
} as const;

export const festitaSpacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  "2xl": 32,
  "3xl": 48,
} as const;

export const festitaShadows = {
  cardLight: "0 2px 10px rgba(11, 31, 30, 0.05), 0 1px 2px rgba(11, 31, 30, 0.04)",
  ticketLight: "0 14px 36px rgba(11, 31, 30, 0.12), 0 2px 6px rgba(11, 31, 30, 0.05)",
  cardDark: "0 4px 16px rgba(0, 0, 0, 0.32)",
  ticketDark: "0 16px 40px rgba(0, 0, 0, 0.45)",
} as const;

export const festitaMapStyles = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
  openFreeMapLiberty: "https://tiles.openfreemap.org/styles/liberty",
  openFreeMapPositron: "https://tiles.openfreemap.org/styles/positron",
} as const;

export type FestitaColorMode = keyof typeof festitaColors;
