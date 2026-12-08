# Festita Brand Guidelines — *Selo & Velvet + Pinch Twist `f`*

## 1. Brand Mark — Pinch Twist `f`

The Festita mark is a pure 2D flat geometric monogram: a lowercase **`f`** formed from sculpted twisted balloon tubes pinching cleanly into a 4-way center twist, paired with a crisp 4-point Sunlit Marigold celebration spark.

### Master Vector & Icon Assets (`docs/brand/logos/`)
| File | Use |
|---|---|
| `festita-symbol-color.svg` | Primary icon mark (Electric Hibiscus `#F22E5B` + Sunlit Marigold `#FFB800`) |
| `festita-symbol-small.svg` | Dedicated `16px` / favicon simplified cut (spark omitted for maximum clarity) |
| `festita-symbol-black.svg` | Single-color print / monochrome light surfaces |
| `festita-symbol-white.svg` | Single-color reversed on Electric Hibiscus or photography |
| `festita-symbol-mono.svg` | Mono Electric Hibiscus tint |
| `festita-lockup-horizontal-light.svg` / `.png` | Light backgrounds (symbol + lowercase `festita` in `#0B1F1E`) |
| `festita-lockup-horizontal-dark.svg` / `.png` | Dark Pine-Teal backgrounds (symbol + lowercase `festita` in `#F8F6F1`) |
| `festita-lockup-stacked.svg` | Splash screens, vertical posters, social cards |
| `apps/mobile/assets/icon.png` | `1024×1024` iOS / Expo app icon on Deep Midnight Pine-Teal (`#0B1F1E`) |
| `apps/mobile/assets/adaptive-icon.png` | Android adaptive foreground (`#0B1F1E` background) |
| `apps/web/public/favicon.svg` | Browser tab icon (`#0B1F1E` rounded tile) |

### Clear Space & Minimum Size
- **Clear space:** At least `1×` the height of the Marigold crossbar puff (`16%` of icon box) on all four sides.
- **Minimum size:** `24px` for the full symbol with spark; `16px` using `festita-symbol-small.svg`.
- **Do not:** Add 3D gradients, bevels, outlines, drop-shadows, or end-knot tips to the flat mark; never stretch or recolor the Pinch Twist `f` into low-contrast combinations.

---

## 2. Color System — *Selo & Velvet*

| Role | Token | Light Hex | Dark Hex | Usage |
|---|---|---|---|---|
| Hospitality Stage | `--stage` | `#0B1F1E` | `#050F0E` | Top navbar, hero stage, app icon background |
| Porcelain Canvas | `--background` | `#F8F6F1` | `#071413` | Main discovery canvas & content background |
| Ticket Paper | `--card` | `#FFFFFF` | `#0E2220` | Event cards, VIP passes, modals, map popups |
| Champagne Muted | `--secondary` | `#EFECE4` | `#15302D` | Filter pills, subtle dividers, secondary chips |
| Primary Ink | `--foreground` | `#0B1F1E` | `#F8F6F1` | Headlines and body copy |
| Electric Hibiscus | `--primary` | `#F22E5B` | `#FF4772` | Primary CTAs (`Create event`, `RSVP Going`), active pins |
| Sunlit Marigold | `--accent` | `#FFB800` | `#FFCA2C` | Featured date seals, friend highlights, logo spark |
| Tonic Jade | `--going` | `#12B886` | `#25D39F` | Confirmed Going state, Live Tonight pills |

---

## 3. Typography

- **Everything (web and native):** the platform system font — SF Pro on Apple devices, Roboto on Android, Segoe UI on Windows (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`). Web matches the native app exactly and downloads no font files.
- **Hierarchy comes from weight and tracking:** headlines `800` with `-0.03em` tracking, wordmark `800` with `-0.045em`, body `400`–`600`, tabular numbers for dates and counts.

---

## 4. Signature UI Craft

- **Nocturnal Stage → Sunlit Canvas:** Deep Pine-Teal (`#0B1F1E`) hospitality band at top with subtle warm string-light bokeh glow transitioning cleanly into warm Porcelain Linen (`#F8F6F1`) below.
- **Die-Cut Perforated Ticket Passes:** Featured event hero and RSVP docks feature crisp dashed perforations and semicircular die-cut punch notches.
- **Date Seals & Map Pins:** Circular Porcelain/Marigold date badges on posters paired with Deep Pine-Teal and Electric Hibiscus pill pins on the MapLibre (`mapcn`) discovery map.
- **Zero Brutalist Clutter:** Soft editorial shadows (`--shadow-card`, `--shadow-ticket`) and hairline borders (`#E5E0D5`) — never thick black comic outlines.
