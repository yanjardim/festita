# Multi-stage Dockerfile for Festita API (Dokploy-ready, build context: repo root)
FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.26.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/design-tokens/package.json ./packages/design-tokens/
COPY packages/api-client/package.json ./packages/api-client/
COPY apps/api/package.json ./apps/api/
RUN pnpm install --filter @festita/api... --frozen-lockfile

FROM deps AS runner
ENV NODE_ENV=production
ENV PORT=4000
ENV UPLOADS_DIR=/app/uploads

COPY packages/shared ./packages/shared
# Brand palette, poster presets and the logo paths for generated link-preview images.
COPY packages/design-tokens ./packages/design-tokens
# Includes apps/api/assets/fonts (Roboto, OFL): link-preview cards never fetch fonts at runtime.
# @resvg/resvg-js ships a prebuilt glibc binary (@resvg/resvg-js-linux-x64-gnu / -arm64-gnu)
# that pnpm installs above, so node:22-slim needs no build tools.
COPY apps/api ./apps/api
RUN mkdir -p /app/uploads

WORKDIR /app/apps/api
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["pnpm", "start"]
