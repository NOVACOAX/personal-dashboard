FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
# Reference data (GeoNames towns, openGym exercise names). Its own layer, so rebuilds reuse the download.
COPY scripts/build-data.ts ./scripts/build-data.ts
RUN DATA_DIR=/app/data pnpm tsx scripts/build-data.ts
COPY . .
RUN pnpm build

FROM node:24-slim
WORKDIR /app
# adb reads the TV's app usage (server/lib/adb.ts); its key lives in the mounted ADB_HOME so the TV's
# "Always allow" survives new images.
RUN apt-get update && apt-get install -y --no-install-recommends adb && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=3000 \
    MIGRATIONS_DIR=/app/migrations \
    DATA_DIR=/app/data \
    ADB_HOME=/data/adb
COPY --from=build /app/.output ./.output
COPY --from=build /app/server/db/migrations ./migrations
COPY --from=build /app/data ./data
EXPOSE 3000
# Secrets (DATABASE_URL, DASHBOARD_PASSWORD, NUXT_APP_SECRET) live in a mounted file, not in the compose file.
CMD ["node", "--env-file-if-exists=/config/secrets.env", ".output/server/index.mjs"]
