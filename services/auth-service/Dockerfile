# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,id=vietsage-auth-npm,target=/root/.npm \
    npm ci --include=dev

COPY prisma ./prisma
RUN npx prisma generate

FROM deps AS builder

ARG NODE_MAX_OLD_SPACE_SIZE=4096
COPY . .
RUN NODE_OPTIONS="--max-old-space-size=${NODE_MAX_OLD_SPACE_SIZE}" npm run build

FROM node:22-alpine AS prod-deps

WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,id=vietsage-auth-npm,target=/root/.npm \
    npm ci --omit=dev && npm install prisma@7.9.1 --no-save

COPY --from=deps /app/node_modules/.prisma ./node_modules/.prisma

FROM node:22-alpine AS runtime

WORKDIR /app
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && mkdir -p /app/uploads \
    && chown node:node /app/uploads
ARG RELEASE_SHA
ENV RELEASE_SHA=${RELEASE_SHA}
ENV NODE_ENV=production
ENV PORT=8080

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/prisma.config.ts ./prisma.config.ts

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health/ready',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
