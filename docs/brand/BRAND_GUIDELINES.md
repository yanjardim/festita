# Festita Brand Guidelines

> **For designers, engineers, and subagents:** Every screen on Web (`apps/web`) and Mobile (`apps/mobile`) must follow this brand book verbatim. Do not ship stock shadcn/ui zinc defaults, AI-template warm-cream/terracotta themes, or corporate SaaS copy.

---

## PART 1 — BRAND FOUNDATION

### Brand Essence
- **Name:** **Festita** (*"little fiesta / mini celebration"*)
- **Tagline (Primary):** *Real plans, off the group chat.*
- **Tagline (Secondary):** *See who's in. See what's on.*
- **Mission:** Give anyone a faster, warmer way to gather people in person — turning messy group-chat back-and-forth into one clear page, one live map pin, and one synced calendar entry.
- **Vision:** Become the default map and calendar of real-life social culture in every city — built on low-friction hosting, genuine local discovery, and calm, ad-free coordination.
- **Personality:** Joyful · Direct · Tactile · Warm · Local
- **Positioning Statement:** For socially active people who outgrew Facebook and are tired of planning in WhatsApp groups, Festita is the social events platform that pairs two-tap friend coordination with live neighborhood map discovery — because real-life plans deserve one clear place, not a buried chat message.

---

## PART 2 — VISUAL IDENTITY

### Logo & Mark
- **Primary Mark:** The **Festita Pin-Spark** — a bold map-pin silhouette enclosing a crisp 4-point celebration spark cutout (exported as React/SVG in `@festita/design-tokens`).
- **Wordmark:** Lowercase **`festita`** in **Bricolage Grotesque 800**, tight tracking (`-0.04em`), paired with the Pin-Spark icon in `Fiesta Vermilion (#E84225)`.
- **Clear Space:** Minimum `8px` around the mark in navigation bars; minimum icon size `20px`.
- **Incorrect Usage:** Never stretch, add blurry drop shadows, use unapproved neon gradients, or place the vermilion mark directly on vermilion backgrounds without a white/ink container.

### Color Palette (`@festita/design-tokens`)

| Token | Light Mode | Dark Mode | Role & Usage |
| :--- | :--- | :--- | :--- |
| `canvas` (`--background`) | `#F5F6F8` | `#0E1117` | Primary page background (daylight architectural paper) |
| `surface` (`--card`) | `#FFFFFF` | `#161B24` | Event sheets, ticket RSVP dock, popovers, dialogs |
| `surfaceMuted` (`--muted`) | `#ECEFF3` | `#1F2633` | Subtle filter chips, secondary fills, input tracks |
| `ink` (`--foreground`) | `#12141A` | `#F5F6F8` | Headlines, body text, tactile `1.5px` ticket frames |
| `graphite` (`--muted-foreground`) | `#525C6C` | `#94A0B4` | Dates, neighborhoods, helper copy |
| `fiesta` (`--primary`) | `#E84225` | `#FF5C3D` | **Signature brand color** — primary CTAs, active map pins, brand stamp |
| `marigold` (`--accent`) | `#F5B301` | `#FFCA2C` | Live "Tonight" badges, "Friends going" dot, "Maybe" status, active pin halo |
| `verdigris` (`--going`) | `#0D8A6A` | `#22C49A` | Confirmed "Going" state, claimed bring-list checkmarks, check-in stamp |
| `crimson` (`--destructive`) | `#C92A2A` | `#F04438` | Cancel event, remove item, destructive warnings |
| `hairline` (`--border`) | `#DCE1E8` | `#273040` | Crisp 1px structural dividers |

**Contrast Rules:**
- White `#FFFFFF` on `fiesta #E84225` passes WCAG AA for large/bold UI text and buttons (`14px+ bold`). For small text badges, pair `ink #12141A` on `marigold #F5B301` or `fiestaTint #FDECE8` with deep vermilion text `#B92C14`.
- Never use default Tailwind blue (`#2563EB`) or Facebook blue anywhere in Festita.

### Typography
- **Display & Headings:** **Bricolage Grotesque** (`600`, `700`, `800`), tracking `-0.025em`, **sentence case everywhere**.
- **Body & UI Controls:** **Plus Jakarta Sans** (`400`, `500`, `600`, `700`), with `font-variant-numeric: tabular-nums` on all dates, times, distances, and guest counts.
- **Line Lengths:** Keep event descriptions and comments `< 72ch` for comfortable reading.
- **Strict Typographic Don'ts (`$frontend-design`):**
  - Never use ALL-CAPS tracked-out eyebrows above headings.
  - Never glue `→` arrows onto buttons or links.
  - Never use monospace fonts for small UI labels or timestamps.
  - Never join metadata with middle dots (`A · B · C`); use clean spatial spacing or crisp icons.
  - Never italicize or recolor a single word inside a headline.

### Brand-Engineered `shadcn/ui` & `mapcn` Rules
- **Intentional Radius Hierarchy:**
  - Buttons, pills, badges: `6px` (`--radius-sm`)
  - Inputs, event poster thumbnails: `10px` (`--radius-md`)
  - Sticky Ticket RSVP Dock, dialogs, sheets, map popovers: `16px` (`--radius-lg`)
- **Tactile Ticket Geometry:**
  - Primary brand buttons & key Ticket Dock cards use crisp `1.5px solid var(--ink)` borders and a subtle hard print-press offset shadow (`2px 2px 0 var(--ink)`) rather than blurry generic `shadow-md`.
  - The sticky RSVP Ticket Dock includes a dashed ticket-stub divider separating RSVP actions from Calendar & Share actions.
- **Map Styling (`mapcn` on Web, `@maplibre/maplibre-react-native` on Mobile):**
  - Free vector basemap (CARTO Positron/Dark Matter or OpenFreeMap Liberty) — zero API keys required.
  - Custom Festita Pin-Spark markers: `ink` pill pins for regular events, pulsing `fiesta` pin with `marigold` halo when hovered/selected, and a `marigold` dot when friends are going.
  - Hovering or tapping an event in the feed pans and pulses its pin on the map (our one signature interaction; no gratuitous scroll fade-up waterfalls).

---

## PART 3 — VERBAL IDENTITY & VOICE

- **Voice Essence:** *Festita sounds like the sharpest, warmest friend in the group chat — upbeat, clear, and completely allergic to fluff.*
- **Vocabulary:**
  - **Use:** *Plans, drop a link, I'm in, maybe, can't go, bring list, circle, tonight, nearby, host, co-host, run it back, save to calendar, spots left.*
  - **Avoid:** *Attendee engagement, leverage, seamless, unlock, submit, register your interest, curated ecosystem, revolutionary, oops.*
- **Action-Feedback Symmetry:**
  - Button `Create event` → Toast `Event created`
  - Button `Save to calendar` → Toast `Saved to calendar`
  - Button `Copy invite link` → Toast `Invite link copied`
  - Button `Claim item` → Toast `Item claimed`
- **Errors & Empty States:**
  - Never apologize or be vague. State what happened and the next step:
    - *"Couldn't save your event. Check the start and end time, then try again."*
    - *"Quiet around here right now. Zoom out on the map or host the first plan."*
