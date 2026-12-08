# Multi-stage Dockerfile for Festita Web (TanStack Start + Nitro SSR, Dokploy-ready, build context: repo root)
FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.26.0 --activate
WORKDIR /app

FROM base AS builder
ARG VITE_PUBLIC_API_URL=http://localhost:4000
ENV VITE_PUBLIC_API_URL=$VITE_PUBLIC_API_URL
# Public contact addresses baked into the browser bundle (the server also reads PUBLIC_* at runtime).
ARG VITE_PUBLIC_SUPPORT_EMAIL=suporte@festita.com
ENV VITE_PUBLIC_SUPPORT_EMAIL=$VITE_PUBLIC_SUPPORT_EMAIL
ARG VITE_PUBLIC_PRIVACY_EMAIL=privacidade@festita.com
ENV VITE_PUBLIC_PRIVACY_EMAIL=$VITE_PUBLIC_PRIVACY_EMAIL

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/design-tokens/package.json ./packages/design-tokens/
COPY packages/shared/package.json ./packages/shared/
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/i18n/package.json ./packages/i18n/
COPY apps/web/package.json ./apps/web/
RUN pnpm install --filter @festita/web... --frozen-lockfile

COPY packages/design-tokens ./packages/design-tokens
COPY packages/shared ./packages/shared
COPY packages/api-client ./packages/api-client
COPY packages/i18n ./packages/i18n
COPY apps/web ./apps/web

RUN pnpm --filter @festita/web build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/apps/web/.output ./.output
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", ".output/server/index.mjs"]
