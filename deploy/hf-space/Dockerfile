# The api as a Hugging Face Docker Space (deploy/DEPLOY_FREE.md). The same
# build as Dockerfile.api; the Space's build context is the repository's
# api, shared and db packages, copied by .github/workflows/hf-space.yml.
#
# Spaces route the public URL to app_port 7860 (README.md) and run the
# container as user 1000, which the node image's "node" user is. On start
# the migrations run, then the api (with the scheduled jobs when
# RUN_WORKER_IN_PROCESS=true). Every setting is a Space secret.

FROM node:22-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.34.6 --activate
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile --filter "@jbi/api..." --filter "@jbi/db..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY apps/api apps/api
RUN pnpm --filter "@jbi/api..." build

FROM node:22-alpine
RUN apk add --no-cache tini
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
ENV NODE_ENV=production
ENV PORT=7860
ENV NODE_OPTIONS=--max-old-space-size=1024
# uid 1000, as Spaces require.
USER node
EXPOSE 7860
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "cd /repo/packages/db && node_modules/.bin/tsx src/cli.ts && cd /repo && exec node apps/api/dist/main.js"]
