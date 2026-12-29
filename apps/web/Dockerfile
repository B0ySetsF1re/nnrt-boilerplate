# Build from the repository root: docker build -f apps/web/Dockerfile .
# The standalone output includes native packages, so build on the platform that runs it.
# A new workspace package needs its package.json copied below, in both Dockerfiles. A public/ folder,
# if apps/web gets one, has to be copied into the last stage: the standalone output leaves it out.

FROM node:26-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN npm run build:contracts && npm run build -w @repo/web

FROM node:26-alpine
# HOSTNAME: Docker sets it to the container id, and the server would listen on that address only.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static apps/web/.next/static
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
