FROM node:24-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    MIGRATIONS_DIR=/app/migrations
COPY --from=build /app/.output ./.output
COPY --from=build /app/server/db/migrations ./migrations
EXPOSE 3000
# Secrets (DATABASE_URL, DASHBOARD_PASSWORD, NUXT_APP_SECRET) live in a mounted file, not in the compose file.
CMD ["node", "--env-file-if-exists=/config/secrets.env", ".output/server/index.mjs"]
