# One image for the api, the jobs worker and the migration runner (deploy/).
# The web app runs on Vercel, so by default only the api and its workspace
# dependencies are built (BUILD_FILTER). deploy/self-hosted/ builds
# everything ("@jbi/*") for the older layout with the web app on the VPS.
# Dev dependencies stay in the image: the migration runner and the user CLI
# run through tsx. Smaller per-service images are a later optimisation.

FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.34.6 --activate
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile
COPY . .
ARG BUILD_FILTER=@jbi/api...
# Only for a web build (self-hosted): NEXT_PUBLIC_* values are baked into the
# browser bundle, and the schema needs an api URL at build time.
ARG NEXT_PUBLIC_SITE_URL=https://agriome.org
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
RUN API_URL=http://api:4000 pnpm --filter "$BUILD_FILTER" build

FROM node:22-alpine
RUN corepack enable && corepack prepare pnpm@10.34.6 --activate && apk add --no-cache tini
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
ENV NODE_ENV=production
USER node
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/api/dist/main.js"]
