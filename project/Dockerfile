FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app
# Synthetic build-only placeholders (never real credentials; runtime overrides via compose.yaml)
ARG BUILD_DATABASE_URL="postgresql://build_placeholder:placeholder@127.0.0.1:5432/build_only"
ENV DATABASE_URL=${BUILD_DATABASE_URL}
ENV BETTER_AUTH_SECRET="build-placeholder-not-a-real-secret-000000"
ENV BETTER_AUTH_URL="http://127.0.0.1:3000"
ENV BUILD_SKIP_DB_PRERENDER="1"
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run db:generate && npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV TZ=UTC
LABEL org.opencontainers.image.title="StokVault" \
      org.opencontainers.image.version="sec-0.3"
LABEL org.opencontainers.image.title="StokVault" \
      org.opencontainers.image.version="sec-0.2"
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs --home-dir /app nextjs
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
