FROM node:22-bookworm AS server
WORKDIR /app/services/vietradar-service
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit

FROM python:3.12-slim
WORKDIR /app/services/vietradar-service
COPY requirements.txt ./
RUN pip install --no-cache-dir --only-binary=:all: -r requirements.txt && useradd --uid 1000 --create-home radar
COPY --from=server /usr/local/bin/node /usr/local/bin/node
COPY --from=server /app/services/vietradar-service/ ./
USER radar
RUN python -c "import duckdb; duckdb.sql('INSTALL httpfs; INSTALL spatial; LOAD httpfs; LOAD spatial')" && node -v
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
EXPOSE 8097
ENV RADAR_BIND=0.0.0.0 PYTHONDONTWRITEBYTECODE=1
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD node -e "fetch('http://127.0.0.1:8097/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/main.mjs"]
