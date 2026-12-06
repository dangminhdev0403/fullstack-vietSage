# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS builder

WORKDIR /app
ARG NEXT_PUBLIC_REQUEST_REALTIME_ENABLED=true
ENV NEXT_PUBLIC_REQUEST_REALTIME_ENABLED=$NEXT_PUBLIC_REQUEST_REALTIME_ENABLED
ARG NEXT_PUBLIC_KBTT_AUTO_SUBMIT_DELAY_SECONDS=1800
ENV NEXT_PUBLIC_KBTT_AUTO_SUBMIT_DELAY_SECONDS=$NEXT_PUBLIC_KBTT_AUTO_SUBMIT_DELAY_SECONDS
ARG NODE_MAX_OLD_SPACE_SIZE=
ENV NEXT_TELEMETRY_DISABLED=1
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable && corepack prepare pnpm@10.23.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=vietsage-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store

COPY . .
RUN --mount=type=secret,id=frontend_build_auth,required=false \
    --mount=type=cache,id=vietsage-next-cache,target=/app/.next/cache \
    RAW_SECRET="$(cat /run/secrets/frontend_build_auth 2>/dev/null || true)" && \
    if [ -n "$RAW_SECRET" ] && [ ${#RAW_SECRET} -ge 32 ]; then \
      export NEXTAUTH_SECRET="$RAW_SECRET"; \
    else \
      export NEXTAUTH_SECRET="build-time-fallback-secret-vietsage-auth-32chars"; \
    fi && \
    export AUTH_SECRET="$NEXTAUTH_SECRET" && \
    if [ -n "$NODE_MAX_OLD_SPACE_SIZE" ]; then \
      export NODE_OPTIONS="--max-old-space-size=${NODE_MAX_OLD_SPACE_SIZE}"; \
    fi && \
    pnpm run build

FROM node:22-alpine AS runtime

WORKDIR /app
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/icon.png').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
