/**
 * Renders an {@link OgCardModel} to a 1200×630 PNG: satori lays the card out as SVG (glyphs
 * become paths, using the bundled Roboto files), then resvg rasterizes it.
 *
 * The look mirrors the web poster (`apps/web/src/components/EventPosterArt.tsx`): the event's
 * cover preset gradient and pattern up top, and a porcelain die-cut ticket stub below with
 * the Festita mark — the brand's "perforated ticket pass" and "date seal" signatures.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import sharp from "sharp";
import {
  FESTITA_LOGO_ARCH_PATH,
  FESTITA_LOGO_COLORS,
  FESTITA_LOGO_CROSS_LEFT_PATH,
  FESTITA_LOGO_CROSS_RIGHT_PATH,
  FESTITA_LOGO_SPARK_PATH,
  FESTITA_LOGO_STEM_PATH,
  festitaColors,
  type CoverPreset,
} from "@festita/design-tokens";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  type CommunityOgCard,
  type EventOgCard,
  type OgCardModel,
} from "./card-model.js";

const FONTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../assets/fonts");

const PINE = FESTITA_LOGO_COLORS.pine;
const PORCELAIN = FESTITA_LOGO_COLORS.porcelain;
const HIBISCUS = FESTITA_LOGO_COLORS.hibiscus;
const MARIGOLD = FESTITA_LOGO_COLORS.marigold;
const GRAPHITE = festitaColors.light.graphite;
const CRIMSON = festitaColors.light.crimson;

const POSTER_HEIGHT = 482;
const STUB_HEIGHT = OG_IMAGE_HEIGHT - POSTER_HEIGHT;
const GUTTER = 72;

/** pt-BR copy. Voice: the warmest friend in the group chat (docs/brand/BRAND_STRATEGY.md). */
export const OG_COPY = {
  eventFooter: "Bora? Confirme em dois toques.",
  cancelledFooter: "Esse plano foi cancelado.",
  cancelledStamp: "Cancelado",
  communityFooter: "Veja os próximos planos.",
  genericHeadline: "Planos reais, fora do grupo de WhatsApp.",
  genericFooter: "Veja quem vai. Veja o que rola.",
} as const;

type FontWeight = 500 | 700 | 800;
type SatoriFont = { name: string; data: Buffer; weight: FontWeight; style: "normal" };

let fontsPromise: Promise<SatoriFont[]> | null = null;

function loadFonts(): Promise<SatoriFont[]> {
  fontsPromise ??= Promise.all(
    (
      [
        ["Roboto-Medium.ttf", 500],
        ["Roboto-Bold.ttf", 700],
        ["Roboto-ExtraBold.ttf", 800],
      ] as const
    ).map(async ([file, weight]) => ({
      name: "Roboto",
      data: await readFile(path.join(FONTS_DIR, file)),
      weight,
      style: "normal" as const,
    })),
  ).catch((err) => {
    fontsPromise = null;
    throw err;
  });
  return fontsPromise;
}

// --- tiny element builder (satori takes React-like element objects; no JSX needed) ----------

type Style = Record<string, string | number>;
interface Node {
  type: string;
  props: Record<string, unknown> & { style?: Style; children?: Child | Child[] };
}
type Child = Node | string | null | false;

function h(type: string, props: Record<string, unknown> & { style?: Style }, ...children: Child[]): Node {
  const kids = children.filter((c): c is Node | string => c !== null && c !== false);
  return { type, props: { ...props, children: kids.length === 1 ? kids[0] : kids } };
}

function box(style: Style, ...children: Child[]): Node {
  return h("div", { style: { display: "flex", ...style } }, ...children);
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function img(src: string, width: number, height: number, style: Style = {}): Node {
  return h("img", { src, width, height, style: { width, height, ...style } });
}

function rgba(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

// --- brand pieces ----------------------------------------------------------------------------

function markSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 6 72 82">
    <path fill="${HIBISCUS}" d="${FESTITA_LOGO_ARCH_PATH}"/>
    <path fill="${HIBISCUS}" d="${FESTITA_LOGO_STEM_PATH}"/>
    <path fill="${MARIGOLD}" d="${FESTITA_LOGO_CROSS_LEFT_PATH}"/>
    <path fill="${MARIGOLD}" d="${FESTITA_LOGO_CROSS_RIGHT_PATH}"/>
    <path fill="${MARIGOLD}" d="${FESTITA_LOGO_SPARK_PATH}"/>
  </svg>`;
}

function pinSvg(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
    <path fill="${color}" d="M12 2a7.5 7.5 0 0 0-7.5 7.5c0 5.3 6.2 11.6 6.9 12.2a.9.9 0 0 0 1.2 0c.7-.6 6.9-6.9 6.9-12.2A7.5 7.5 0 0 0 12 2Zm0 10.3a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6Z"/>
  </svg>`;
}

/** The web poster's gradient, glows and pattern (EventPosterArt.tsx), as one SVG. */
function posterSvg(preset: CoverPreset): string {
  const { bg, bgEnd, accent, secondary } = preset;
  const bulb = "#FFF7D6";
  const patterns: Record<CoverPreset["pattern"], string> = {
    sunburst: `
      <path d="M-10 42 Q200 96 410 34" stroke="${accent}" stroke-opacity="0.35" stroke-width="1.5" fill="none"/>
      <circle cx="72" cy="56" r="14" fill="${accent}" opacity="0.24"/><circle cx="72" cy="56" r="5" fill="${bulb}" opacity="0.88"/>
      <circle cx="195" cy="68" r="18" fill="${accent}" opacity="0.22"/><circle cx="195" cy="68" r="6" fill="${bulb}" opacity="0.92"/>
      <circle cx="322" cy="52" r="22" fill="${accent}" opacity="0.26"/><circle cx="322" cy="52" r="7" fill="${bulb}" opacity="0.95"/>
      <circle cx="338" cy="182" r="58" fill="${secondary}" opacity="0.28"/>`,
    arch: `
      <path d="M52 240 L52 104 A68 68 0 0 1 188 104 L188 240 Z" fill="#FFFFFF" opacity="0.08"/>
      <path d="M214 240 L214 126 A64 64 0 0 1 342 126 L342 240 Z" fill="${secondary}" opacity="0.22"/>
      <circle cx="290" cy="58" r="24" fill="${accent}" opacity="0.35"/><circle cx="290" cy="58" r="9" fill="${bulb}" opacity="0.9"/>`,
    stripes: `
      <circle cx="304" cy="128" r="74" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="1.5" fill="none"/>
      <circle cx="304" cy="128" r="54" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="1.5" fill="none"/>
      <circle cx="304" cy="128" r="34" fill="${accent}" opacity="0.82"/><circle cx="304" cy="128" r="9" fill="${bg}"/>
      <circle cx="88" cy="68" r="16" fill="${secondary}" opacity="0.35"/><circle cx="88" cy="68" r="5" fill="${bulb}" opacity="0.9"/>`,
    confetti: `
      <circle cx="84" cy="54" r="24" fill="${accent}" opacity="0.26"/><circle cx="84" cy="54" r="8" fill="${bulb}" opacity="0.92"/>
      <circle cx="212" cy="40" r="18" fill="${accent}" opacity="0.22"/><circle cx="212" cy="40" r="6" fill="${bulb}" opacity="0.88"/>
      <circle cx="328" cy="76" r="28" fill="${secondary}" opacity="0.32"/><circle cx="328" cy="76" r="9" fill="${bulb}" opacity="0.92"/>
      <circle cx="146" cy="176" r="42" fill="${accent}" opacity="0.16"/>`,
    grid: `
      <circle cx="116" cy="164" r="62" fill="${secondary}" opacity="0.22"/>
      <circle cx="292" cy="72" r="44" fill="${accent}" opacity="0.28"/><circle cx="292" cy="72" r="11" fill="${bulb}" opacity="0.92"/>
      <path d="M0 198 Q130 156 260 192 T400 176 L400 240 L0 240 Z" fill="#FFFFFF" opacity="0.06"/>`,
    wave: `
      <path d="M0 150 Q110 100 220 148 T400 134 L400 240 L0 240 Z" fill="${secondary}" opacity="0.25"/>
      <path d="M0 186 Q130 146 250 186 T400 174 L400 240 L0 240 Z" fill="${accent}" opacity="0.18"/>
      <circle cx="96" cy="64" r="26" fill="${accent}" opacity="0.3"/><circle cx="96" cy="64" r="8" fill="${bulb}" opacity="0.9"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice">
    <defs>
      <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${bgEnd}"/>
      </linearGradient>
      <radialGradient id="glowA" cx="76%" cy="24%" r="65%">
        <stop offset="0" stop-color="${accent}" stop-opacity="0.65"/>
        <stop offset="0.55" stop-color="${secondary}" stop-opacity="0.22"/>
        <stop offset="1" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="glowB" cx="20%" cy="82%" r="55%">
        <stop offset="0" stop-color="${secondary}" stop-opacity="0.45"/>
        <stop offset="1" stop-color="${bg}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect x="-200" y="-200" width="800" height="640" fill="url(#base)"/>
    <rect width="400" height="240" fill="url(#glowA)"/>
    <rect width="400" height="240" fill="url(#glowB)"/>
    ${patterns[preset.pattern] ?? ""}
  </svg>`;
}

/** The generic card's stage: Pine-Teal with the hospitality glows of the default OG image. */
function stageSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 ${POSTER_HEIGHT}">
    <rect width="1200" height="${POSTER_HEIGHT}" fill="${PINE}"/>
    <circle cx="1040" cy="70" r="260" fill="${HIBISCUS}" opacity="0.16"/>
    <circle cx="150" cy="${POSTER_HEIGHT + 40}" r="220" fill="${MARIGOLD}" opacity="0.10"/>
    <circle cx="880" cy="300" r="5" fill="#FFF7D6" opacity="0.7"/>
    <circle cx="1010" cy="250" r="7" fill="#FFF7D6" opacity="0.85"/>
    <circle cx="1120" cy="320" r="4" fill="#FFF7D6" opacity="0.6"/>
  </svg>`;
}

function posterLayer(preset: CoverPreset): Node {
  return box(
    { position: "absolute", left: 0, top: 0, width: OG_IMAGE_WIDTH, height: POSTER_HEIGHT },
    img(svgDataUri(posterSvg(preset)), OG_IMAGE_WIDTH, POSTER_HEIGHT),
    // Keep the left (text) side calm and legible over the brighter pattern on the right.
    box({
      position: "absolute",
      left: 0,
      top: 0,
      width: OG_IMAGE_WIDTH,
      height: POSTER_HEIGHT,
      backgroundImage: `linear-gradient(90deg, ${rgba(preset.bg, 0.86)} 0%, ${rgba(preset.bg, 0.55)} 50%, ${rgba(preset.bg, 0)} 82%)`,
    }),
  );
}

function wordmark(size: number): Node {
  return box(
    { alignItems: "center", gap: Math.round(size * 0.22) },
    img(svgDataUri(markSvg()), Math.round(size * 1.12), Math.round(size * 1.28)),
    box(
      { fontSize: size, fontWeight: 800, letterSpacing: -0.045 * size, color: PINE, lineHeight: 1, paddingBottom: size * 0.1 },
      "festita",
    ),
  );
}

/** The die-cut ticket stub: perforation, two punch notches, wordmark and a short line. */
function ticketStub(footer: string, footerColor: string = PINE): Node {
  const notch = 26;
  return box(
    {
      position: "absolute",
      left: 0,
      top: POSTER_HEIGHT,
      width: OG_IMAGE_WIDTH,
      height: STUB_HEIGHT,
      backgroundColor: PORCELAIN,
      alignItems: "center",
      justifyContent: "space-between",
      paddingLeft: GUTTER,
      paddingRight: GUTTER,
    },
    box({
      position: "absolute",
      left: notch + 18,
      top: 0,
      width: OG_IMAGE_WIDTH - 2 * (notch + 18),
      height: 0,
      borderTop: `3px dashed ${rgba(PINE, 0.28)}`,
    }),
    box({ position: "absolute", left: -notch, top: -notch, width: notch * 2, height: notch * 2, borderRadius: notch, backgroundColor: PINE }),
    box({ position: "absolute", right: -notch, top: -notch, width: notch * 2, height: notch * 2, borderRadius: notch, backgroundColor: PINE }),
    wordmark(54),
    box({ fontSize: 32, fontWeight: 700, color: footerColor, letterSpacing: -0.3 }, footer),
  );
}

function titleSize(text: string): number {
  if (text.length <= 24) return 80;
  if (text.length <= 44) return 68;
  if (text.length <= 64) return 58;
  return 50;
}

function title(text: string, color: string, maxWidth: number): Node {
  const size = titleSize(text);
  return h(
    "div",
    {
      style: {
        display: "block",
        maxWidth,
        fontSize: size,
        fontWeight: 800,
        lineHeight: 1.06,
        letterSpacing: -0.03 * size,
        color,
        lineClamp: 3,
      },
    },
    text,
  );
}

function metaLine(text: string, color: string, icon?: string): Node {
  return box(
    { alignItems: "center", gap: 12, fontSize: 32, fontWeight: 500, color, lineHeight: 1.2 },
    icon ? img(svgDataUri(icon), 30, 30) : null,
    box({ maxWidth: 760 }, text),
  );
}

function dateSeal(seal: EventOgCard["seal"], preset: CoverPreset): Node {
  const size = 176;
  return box(
    {
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      width: size,
      height: size,
      flexShrink: 0,
      borderRadius: size / 2,
      backgroundColor: preset.accent,
      color: PINE,
      border: `5px solid ${rgba(PORCELAIN, 0.9)}`,
    },
    box({ fontSize: 26, fontWeight: 700, lineHeight: 1 }, seal.weekday),
    box({ fontSize: 76, fontWeight: 800, lineHeight: 1, letterSpacing: -3, marginTop: 2, marginBottom: 2 }, seal.day),
    box({ fontSize: 26, fontWeight: 700, lineHeight: 1 }, seal.month),
  );
}

function cancelledStamp(): Node {
  return box(
    {
      position: "absolute",
      top: 44,
      right: 56,
      paddingLeft: 26,
      paddingRight: 26,
      paddingTop: 10,
      paddingBottom: 12,
      borderRadius: 14,
      border: `5px solid ${CRIMSON}`,
      backgroundColor: PORCELAIN,
      color: CRIMSON,
      fontSize: 42,
      fontWeight: 800,
      letterSpacing: -0.5,
      transform: "rotate(-6deg)",
    },
    OG_COPY.cancelledStamp,
  );
}

function frame(...children: Child[]): Node {
  return box(
    {
      position: "relative",
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      backgroundColor: PINE,
      fontFamily: "Roboto",
      overflow: "hidden",
    },
    ...children,
  );
}

function eventCard(card: EventOgCard): Node {
  const { preset } = card;
  return frame(
    posterLayer(preset),
    box(
      {
        position: "absolute",
        left: GUTTER,
        top: 0,
        width: OG_IMAGE_WIDTH - GUTTER * 2,
        height: POSTER_HEIGHT,
        alignItems: "center",
        gap: 48,
      },
      dateSeal(card.seal, preset),
      box(
        { flexDirection: "column", gap: 22, flexGrow: 1, flexShrink: 1 },
        title(card.title, preset.ink, 780),
        box(
          { flexDirection: "column", gap: 8 },
          metaLine(card.when, rgba(preset.ink, 0.92)),
          card.place ? metaLine(card.place, rgba(preset.ink, 0.92), pinSvg(preset.accent)) : null,
        ),
      ),
    ),
    card.cancelled ? cancelledStamp() : null,
    ticketStub(card.cancelled ? OG_COPY.cancelledFooter : OG_COPY.eventFooter, card.cancelled ? CRIMSON : PINE),
  );
}

function communityCard(card: CommunityOgCard): Node {
  const { preset, accent } = card;
  const initial = card.name.trim().charAt(0).toUpperCase() || "f";
  return frame(
    posterLayer(preset),
    box(
      {
        position: "absolute",
        left: GUTTER,
        top: 0,
        width: OG_IMAGE_WIDTH - GUTTER * 2,
        height: POSTER_HEIGHT,
        alignItems: "center",
        gap: 48,
      },
      box(
        {
          width: 176,
          height: 176,
          flexShrink: 0,
          borderRadius: 40,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: accent.accent,
          color: accent.onAccent,
          border: `5px solid ${rgba(PORCELAIN, 0.9)}`,
          fontSize: 96,
          fontWeight: 800,
        },
        initial,
      ),
      box(
        { flexDirection: "column", gap: 20, flexGrow: 1, flexShrink: 1 },
        title(card.name, preset.ink, 780),
        card.tagline ? metaLine(card.tagline, rgba(preset.ink, 0.92)) : null,
        card.place ? metaLine(card.place, rgba(preset.ink, 0.92), pinSvg(preset.accent)) : null,
      ),
    ),
    ticketStub(OG_COPY.communityFooter),
  );
}

function genericCard(): Node {
  return frame(
    box(
      { position: "absolute", left: 0, top: 0 },
      img(svgDataUri(stageSvg()), OG_IMAGE_WIDTH, POSTER_HEIGHT),
    ),
    box(
      {
        position: "absolute",
        left: GUTTER,
        top: 0,
        height: POSTER_HEIGHT,
        alignItems: "center",
        gap: 56,
      },
      img(svgDataUri(markSvg()), 196, 224),
      box(
        { maxWidth: 720, fontSize: 72, fontWeight: 800, lineHeight: 1.06, letterSpacing: -2.2, color: PORCELAIN },
        OG_COPY.genericHeadline,
      ),
    ),
    ticketStub(OG_COPY.genericFooter, GRAPHITE),
  );
}

function cardTree(card: OgCardModel): Node {
  switch (card.kind) {
    case "event":
      return eventCard(card);
    case "community":
      return communityCard(card);
    case "generic":
      return genericCard();
  }
}

/**
 * Lay out and rasterize a card (~250–400 ms on a cache miss; callers cache the result).
 *
 * resvg's truecolor PNG of a gradient poster is ~300 KB, the size at which WhatsApp starts
 * skipping link-preview images, so it is re-encoded as a dithered 256-colour palette PNG
 * (~80–100 KB, visually identical) with sharp, which the API already ships for uploads.
 */
export async function renderOgCardPng(card: OgCardModel): Promise<Uint8Array<ArrayBuffer>> {
  const svg = await satori(cardTree(card) as Parameters<typeof satori>[0], {
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
    fonts: await loadFonts(),
  });
  const truecolor = new Resvg(svg, {
    fitTo: { mode: "width", value: OG_IMAGE_WIDTH },
    font: { loadSystemFonts: false },
  })
    .render()
    .asPng();
  const png = await sharp(truecolor)
    .png({ palette: true, quality: 100, dither: 1, effort: 7, compressionLevel: 9 })
    .toBuffer();
  return Uint8Array.from(png);
}
