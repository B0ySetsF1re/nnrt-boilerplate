# Build from the repository root: docker build -f apps/api/Dockerfile .
# Native modules (sharp, bcrypt) are installed on the same image that runs them.

FROM node:26-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

# No install scripts in either install: the native packages ship ready-built binaries, and nothing
# may run husky or report to anyone.
FROM base AS build
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN npm run build:contracts && npm run build -w @repo/api
# Source maps carry the sources, and types aren't run.
RUN find apps/api/dist packages/contracts/dist -name '*.map' -delete -o -name '*.d.ts' -delete

FROM base AS deps
# TypeScript is an optional peer of @nestjs/swagger, for its build plugin, so --omit=dev leaves it.
RUN npm ci --ignore-scripts --omit=dev --workspace=@repo/api \
  && rm -rf node_modules/typescript node_modules/.bin/tsc node_modules/.bin/tsserver \
  && mkdir -p apps/api/node_modules

# The certificates that RDS servers are signed with, from AWS. Fails the build unless the download
# succeeds and holds certificates.
FROM node:26-alpine AS certs
RUN node --input-type=module -e "\
  import { X509Certificate } from 'node:crypto'; \
  import { mkdirSync, writeFileSync } from 'node:fs'; \
  const url = 'https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem'; \
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) }); \
  if (!response.ok) throw new Error(url + ' answered ' + response.status); \
  const pem = await response.text(); \
  const blocks = pem.match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g) ?? []; \
  const begun = pem.split('-----BEGIN CERTIFICATE-----').length - 1; \
  if (blocks.length === 0) throw new Error('No certificates at ' + url); \
  if (blocks.length !== begun) throw new Error('A certificate is cut short at ' + url); \
  for (const block of blocks) new X509Certificate(block); \
  mkdirSync('/certs'); \
  writeFileSync('/certs/rds.pem', pem); \
  console.log(blocks.length + ' certificates');"

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/apps/api/node_modules apps/api/node_modules
COPY --from=deps /app/apps/api/package.json apps/api/
COPY --from=deps /app/packages/contracts/package.json packages/contracts/
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=certs /certs/rds.pem certs/rds.pem
# The one folder the app may write to, for STORE_DRIVER=local with STORE_DEST=/static/. A volume
# mounted here takes over its owner.
RUN mkdir apps/api/static && chown node:node apps/api/static
WORKDIR /app/apps/api
USER node
EXPOSE 8080
CMD ["node", "dist/main.js"]
