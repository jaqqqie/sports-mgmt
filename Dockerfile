# The API image (staging deploy; docs/staging.md). Build from the repo root: `docker build -t sm-api .`
# Stage 1 installs the API's workspace and bundles it with esbuild (apps/api/build.mjs): @sm/* packages are compiled
# in, npm dependencies stay external. Stage 2 installs only the API's production dependencies and runs the bundle.

FROM node:22.23.5-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
# Manifests first, so the install layer is cached until a dependency changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/test-authenticator/package.json packages/test-authenticator/
RUN pnpm install --frozen-lockfile --filter "@sm/api..."
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter @sm/api build

FROM node:22.23.5-slim AS run
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NODE_ENV=production PORT=8787
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/test-authenticator/package.json packages/test-authenticator/
RUN pnpm install --frozen-lockfile --prod --filter "@sm/api..." && pnpm store prune
COPY --from=build /repo/apps/api/dist apps/api/dist
USER node
WORKDIR /repo/apps/api
EXPOSE 8787
CMD ["node", "dist/index.js"]
