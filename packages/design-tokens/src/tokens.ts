export const festitaColors = {
  light: {
    canvas: "#F5F6F8",
    surface: "#FFFFFF",
    surfaceMuted: "#ECEFF3",
    ink: "#12141A",
    graphite: "#525C6C",
    fiesta: "#E84225",
    fiestaHover: "#D1361B",
    fiestaTint: "#FDECE8",
    fiestaDeep: "#A6250E",
    marigold: "#F5B301",
    marigoldTint: "#FEF6DB",
    marigoldInk: "#5C4200",
    verdigris: "#0D8A6A",
    verdigrisTint: "#E3F6F0",
    verdigrisDeep: "#095F49",
    crimson: "#C92A2A",
    crimsonTint: "#FDECEC",
    hairline: "#DCE1E8",
    hairlineStrong: "#12141A",
  },
  dark: {
    canvas: "#0E1117",
    surface: "#161B24",
    surfaceMuted: "#1F2633",
    ink: "#F5F6F8",
    graphite: "#94A0B4",
    fiesta: "#FF5C3D",
    fiestaHover: "#FF7156",
    fiestaTint: "#351B18",
    fiestaDeep: "#FFB4A6",
    marigold: "#FFCA2C",
    marigoldTint: "#332910",
    marigoldInk: "#FFE28A",
    verdigris: "#22C49A",
    verdigrisTint: "#102E27",
    verdigrisDeep: "#80EBD0",
    crimson: "#F04438",
    crimsonTint: "#351618",
    hairline: "#273040",
    hairlineStrong: "#F5F6F8",
  },
} as const;

export const festitaTypography = {
  displayFamily: "Bricolage Grotesque",
  bodyFamily: "Plus Jakarta Sans",
  displayStack: '"Bricolage Grotesque", system-ui, -apple-system, sans-serif',
  bodyStack: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
  tracking: {
    wordmark: "-0.04em",
    display: "-0.025em",
    heading: "-0.018em",
    normal: "0em",
  },
} as const;

export const festitaRadii = {
  control: 6,
  poster: 10,
  ticket: 16,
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
  pressLight: "2px 2px 0px #12141A",
  pressLightLg: "4px 4px 0px #12141A",
  pressDark: "2px 2px 0px #000000",
  pressDarkLg: "4px 4px 0px #000000",
} as const;

export const festitaMapStyles = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
  openFreeMapLiberty: "https://tiles.openfreemap.org/styles/liberty",
  openFreeMapPositron: "https://tiles.openfreemap.org/styles/positron",
} as const;

export type FestitaColorMode = keyof typeof festitaColors;
