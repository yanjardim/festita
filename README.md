# Festita

> **Real plans, off the group chat.**

Festita is a fast, scalable, cross-platform social events platform (**Backend + Web + iOS/Android Mobile**) designed to replace messy WhatsApp event threads and outdated Facebook Events.

---

## What's Inside

| Workspace | Stack | Purpose |
| :--- | :--- | :--- |
| `apps/api` | **Hono** (Node 22) + **Drizzle ORM** + **PostgreSQL/PostGIS** *(zero-setup embedded `@electric-sql/pglite` locally)* | Fast REST + SSE realtime API, auth, geospatial map queries, capacity waitlists, `.ics` & `webcal://` calendar feeds, uploads |
| `apps/web` | **TanStack Start** (Vite + TanStack Router + TanStack Query + React 19 SSR) + Festita-branded **shadcn/ui** + **`mapcn`** (MapLibre GL JS) | Fast SSR web app with WhatsApp/iMessage Open Graph event previews and interactive city map |
| `apps/mobile` | **Expo** (React Native + Expo Router) + **React Native Reusables** + **`@maplibre/maplibre-react-native`** + `expo-calendar` | Cross-platform iOS & Android app with native calendar sync, GPS nearby map, and native share sheet |
| `packages/design-tokens` | Shared CSS custom properties + TS/RN palette, typography, Pin-Spark SVG mark, poster presets | Single source of truth keeping Web & Mobile 100% on-brand |
| `packages/shared` | Zod schemas, DTOs, RFC 5545 `.ics` builder, Google/Outlook calendar URLs, Haversine & bbox geo math | Shared domain logic & validation |
| `packages/api-client` | Typed fetch client with automatic 401 token refresh | Shared API client for Web & Mobile |

Brand guidelines and strategy live in:
- [`.agents/brand-context.md`](.agents/brand-context.md)
- [`docs/brand/BRAND_GUIDELINES.md`](docs/brand/BRAND_GUIDELINES.md)
- [`docs/brand/BRAND_STRATEGY.md`](docs/brand/BRAND_STRATEGY.md)

---

## Features Built & Ready

- **Accounts & Social Graph:** Email/password auth (`scrypt` + rotating JWT/refresh tokens), `@handles`, friendships, and reusable **Friend Circles** (e.g., *Friday Crew*, *Sunday Runners*) for 1-tap invites.
- **Discovery & Live Map (`mapcn` / MapLibre):** Free vector city maps (no API keys required), time filters (*Tonight*, *This weekend*, *This week*), category filters, "Search this area" bounding-box reload, GPS "Near me", and "Friends going" indicators.
- **Zero-Friction Guest RSVP:** Share `/e/<slug>` in WhatsApp or scan its QR code — guests can RSVP (`I'm in` / `Maybe` / `Can't go`, `+1` guests) without creating an account. If they register later with the same email, past RSVPs attach automatically.
- **Reveal-on-RSVP Privacy:** Hosts can hide the exact street address, door code, and precise coordinates until guests confirm *I'm in* (enforced server-side).
- **Capacity & Auto-Waitlist:** Optional seat cap places overflow RSVPs onto an ordered waitlist and automatically promotes the next guest when someone cancels.
- **Structured Event Hub (Live SSE):** Pinned Host Broadcasts, Interactive Polls with live vote bars, Potluck Bring List with 1-tap claim/unclaim, Discussion Wall, and **"Run it back"** 1-tap event cloning.
- **First-Class Calendar Integration:** 1-click Google Calendar, Apple Calendar / Outlook `.ics` downloads, native `expo-calendar` insertion on Mobile, and a **live personal `webcal://` subscription feed** per user.

---

## Quick Start (Works Straight Away Locally — Zero Docker Needed)

```bash
pnpm install
pnpm dev
```

That starts:
- **API:** `http://localhost:4000` (auto-creates embedded PGlite PostgreSQL in `apps/api/.data/pgdata` and seeds realistic demo events on first boot; production never seeds unless `AUTO_SEED=true`)
- **Web:** `http://localhost:3000`

### Demo Accounts (Seeded Automatically)
- **Email:** `marina@festita.com` · **Password:** `festita1234` *(or click "Try demo account" on `/auth`)*
- Additional seeded friends: `lucas@festita.com`, `camila@festita.com`, `rafael@festita.com` (same password)

### Running the Mobile App (iOS & Android)
```bash
pnpm dev:mobile
```
- Runs directly in **Expo Go** (with graceful nearby pins view) or build a custom dev client for full native OpenGL MapLibre vector tiles:
  ```bash
  cd apps/mobile
  npx expo run:ios      # or npx expo run:android
  ```
- For production iOS/Android store builds: `eas build --platform all --profile production` (configured in `apps/mobile/eas.json`).

---

## Verification Commands

```bash
pnpm typecheck   # Strict TypeScript check across all 6 workspaces
pnpm test        # Vitest unit & integration tests (shared, api-client, api, mobile)
pnpm build       # Full production build including TanStack Start + Nitro SSR bundle
```

---

## Database Migrations

The API schema is managed by versioned migrations in `apps/api/src/db/migrations/`. They are applied automatically on boot (set `MIGRATE_ON_BOOT=false` to run them as a separate release step instead).

```bash
pnpm --filter @festita/api db:migrate          # apply pending migrations
pnpm --filter @festita/api db:migrate:status   # show applied / pending
```

To change the schema, add a new numbered migration. Never edit one that has shipped. See [`docs/database.md`](docs/database.md).

---

## Deploying to Dokploy (5 Minutes)

Festita ships with a production multi-stage **`docker-compose.yml`** (`postgis/postgis:17-3.5-alpine` + `apps/api/Dockerfile` + `apps/web/Dockerfile`).

1. Push this repository to GitHub/GitLab.
2. In **Dokploy**, open your Project → **Create Service → Compose**.
3. Connect your repository, set Compose Path to `./docker-compose.yml`.
4. Copy values from [`.env.example`](.env.example) into Dokploy's **Environment** tab:
   - **Required:** `JWT_SECRET` (`openssl rand -hex 32`) and `POSTGRES_PASSWORD` (`openssl rand -hex 24`). Compose refuses to deploy without them, and the API refuses to start in production with a missing, short (< 32 chars) or placeholder secret, or with the example database password.
   - Set `PUBLIC_WEB_URL=https://festita.com`, `PUBLIC_API_URL=https://api.festita.com`, and `VITE_PUBLIC_API_URL=https://api.festita.com`.
   - Set `PUBLIC_SUPPORT_EMAIL` (default `suporte@festita.com`) and `PUBLIC_PRIVACY_EMAIL` (default `privacidade@festita.com`) to inboxes someone reads. They appear on `/contato`, the privacy policy and the terms; the privacy address is the LGPD data-protection officer (encarregado) contact. Changing them needs a web rebuild, because the browser bundle gets them at build time.
   - Leave `AUTO_SEED=false`: demo accounts use the public password `festita1234`. Set it to `true` only for a throwaway staging database.
   - Keep `TRUST_PROXY=true` so rate limits see real client IPs through Traefik. The compose file publishes the API and web ports on `127.0.0.1` only, so nobody can bypass Traefik and fake `X-Forwarded-For`. If you change `API_BIND` to expose the API directly, firewall it or set `TRUST_PROXY=false`.
   - Optional: set `GEOCODING_CONTACT` to an email you read (sent to OpenStreetMap services), tune `RATE_LIMIT_*`, or point `NOMINATIM_URL` / `PHOTON_URL` at self-hosted instances.
5. Under Dokploy **Domains**:
   - Point `festita.com` → service `web`, container port `3000` (HTTPS auto-enabled via Traefik).
   - Point `api.festita.com` → service `api`, container port `4000` (HTTPS auto-enabled via Traefik).
6. Click **Deploy**. Postgres starts with healthchecks, the API auto-applies schema & indexes on boot, and TanStack Start serves SSR + Open Graph previews immediately.
