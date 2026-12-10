# Fonts for generated link-preview images

Static Roboto instances (Medium 500, Bold 700, ExtraBold 800), used by `src/og/render.ts`.
The brand typeface is the platform system font (SF Pro / Roboto / Segoe UI, see
`docs/brand/BRAND_GUIDELINES.md`); Roboto is the open one of the three, and it is what Android
users see in the app.

- Source: Google Fonts static TTF instances of Roboto (googlefonts/roboto-classic).
- License: SIL Open Font License 1.1, see `OFL.txt`.

The files ship in the API image via `COPY apps/api` in `apps/api/Dockerfile`; nothing is
fetched at runtime.
