FROM node:24-alpine AS deps
WORKDIR /app
ENV NODE_USE_ENV_PROXY=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY services/memory-hub/package.json services/memory-hub/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm --filter @paperbridge/memory-hub install --frozen-lockfile

FROM deps AS build
COPY packages/contracts/tsconfig.json packages/contracts/
COPY packages/contracts/build.mjs packages/contracts/
COPY packages/contracts/src packages/contracts/src
COPY services/memory-hub/tsconfig.json services/memory-hub/
COPY services/memory-hub/src services/memory-hub/src
COPY services/memory-hub/migrations services/memory-hub/migrations
RUN pnpm --filter @paperbridge/memory-hub build

FROM deps AS prod-deps
WORKDIR /production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY services/memory-hub/package.json services/memory-hub/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm --filter @paperbridge/memory-hub install --offline --prod --frozen-lockfile

FROM node:24-alpine
WORKDIR /app/services/memory-hub
COPY --from=prod-deps /production/node_modules /app/node_modules
COPY --from=prod-deps /production/services/memory-hub/node_modules ./node_modules
COPY --from=build /app/packages/contracts/dist /app/packages/contracts/dist
COPY --from=build /app/packages/contracts/package.json /app/packages/contracts/package.json
COPY --from=deps /app/services/memory-hub/package.json ./
COPY --from=build /app/services/memory-hub/dist ./dist
COPY --from=build /app/services/memory-hub/migrations ./migrations
USER node
CMD ["node", "dist/server.js"]
