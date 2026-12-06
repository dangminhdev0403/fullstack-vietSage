#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/fullstack-vietSage}"
DEPLOY_SCOPE="${DEPLOY_SCOPE:-auto}"
cd "$APP_DIR"

echo "=== [1/6] Đồng bộ Git commit mới nhất từ origin/master ==="
PREV_COMMIT="$(git rev-parse HEAD)"
git fetch origin master
git checkout master
git pull origin master

COMMIT_HASH="$(git rev-parse HEAD)"
SHORT_COMMIT="$(git rev-parse --short HEAD)"
echo "Commit trước đó : ${PREV_COMMIT:0:7}"
echo "Commit hiện tại : ${SHORT_COMMIT} (${COMMIT_HASH})"

BUILD_TARGETS=()
if [ "$#" -gt 0 ]; then
  BUILD_TARGETS=("$@")
elif [ "$DEPLOY_SCOPE" = "all" ] || [ "$PREV_COMMIT" = "$COMMIT_HASH" ]; then
  BUILD_TARGETS=("auth-service" "frontend")
else
  CHANGED_FILES="$(git diff --name-only "$PREV_COMMIT".."$COMMIT_HASH")"
  NEED_AUTH=0
  NEED_FRONT=0
  NEED_MRZ=0

  if printf '%s\n' "$CHANGED_FILES" | grep -Eq '^(services/auth-service/|shared/api-contract/|docker-compose\.prod\.yml$)'; then
    NEED_AUTH=1
  fi
  if printf '%s\n' "$CHANGED_FILES" | grep -Eq '^(frontends/front-end-vietsage/|shared/api-contract/|docker-compose\.prod\.yml$)'; then
    NEED_FRONT=1
  fi
  if printf '%s\n' "$CHANGED_FILES" | grep -Eq '^tools/open-mrz/'; then
    NEED_MRZ=1
  fi

  [ "$NEED_AUTH" -eq 1 ] && BUILD_TARGETS+=("auth-service")
  [ "$NEED_MRZ" -eq 1 ] && BUILD_TARGETS+=("open-mrz")
  [ "$NEED_FRONT" -eq 1 ] && BUILD_TARGETS+=("frontend")

  if [ "${#BUILD_TARGETS[@]}" -eq 0 ]; then
    echo "Không phát hiện thay đổi mã nguồn app (chỉ docs/scripts) -> fallback build auth-service frontend."
    BUILD_TARGETS=("auth-service" "frontend")
  fi
fi

HAS_AUTH=0
HAS_FRONT=0
HAS_MRZ=0
for svc in "${BUILD_TARGETS[@]}"; do
  case "$svc" in
    auth-service) HAS_AUTH=1 ;;
    frontend) HAS_FRONT=1 ;;
    open-mrz) HAS_MRZ=1 ;;
  esac
done

echo "Phạm vi build   : ${BUILD_TARGETS[*]} (DEPLOY_SCOPE=${DEPLOY_SCOPE}, BUILD_MODE=${BUILD_MODE:-auto})"

# Chỉ cập nhật image tag cho các service thực sự được build
update_image_env() {
  local env_file="$1"
  [ -f "$env_file" ] || return 0
  cp "$env_file" "${env_file}.before-${SHORT_COMMIT}"
  if [ "$HAS_AUTH" -eq 1 ]; then
    sed -i "s|^AUTH_SERVICE_IMAGE=.*|AUTH_SERVICE_IMAGE=vietsage-auth-service:${COMMIT_HASH}|" "$env_file"
  fi
  if [ "$HAS_FRONT" -eq 1 ]; then
    sed -i "s|^FRONTEND_IMAGE=.*|FRONTEND_IMAGE=vietsage-frontend:${COMMIT_HASH}|" "$env_file"
  fi
  if [ "$HAS_MRZ" -eq 1 ]; then
    sed -i "s|^OPEN_MRZ_IMAGE=.*|OPEN_MRZ_IMAGE=vietsage-open-mrz:${COMMIT_HASH}|" "$env_file"
  fi
}

update_image_env .release-images.env
update_image_env .env

echo "=== [2/6] Kiểm tra tĩnh Production Topology & Migrations ==="
if [ "$HAS_AUTH" -eq 1 ]; then
  python3 scripts/verify-production-migration.py
fi
python3 scripts/verify-production-topology.py

echo "=== [3/6] Build Docker Production Images (có kiểm tra tài nguyên máy) ==="
bash scripts/build-production-images.sh "${BUILD_TARGETS[@]}"

if [ "$HAS_AUTH" -eq 1 ]; then
  echo "=== [4/6] Chạy Prisma Migration & Database Seed ==="
  docker compose -f docker-compose.prod.yml up -d postgres
  docker compose -f docker-compose.prod.yml run --rm migrate
  docker compose -f docker-compose.prod.yml run --rm seed
else
  echo "=== [4/6] Bỏ qua Migration & Seed (không build auth-service) ==="
fi

echo "=== [5/6] Khởi động / Cập nhật Docker Compose Stack ==="
# Dùng --no-deps --no-build để không chạy lặp lại migrate/seed lần thứ 2
if [ "$HAS_AUTH" -eq 1 ]; then
  docker compose -f docker-compose.prod.yml up -d --no-deps --no-build auth-service
fi
if [ "$HAS_MRZ" -eq 1 ]; then
  docker compose -f docker-compose.prod.yml up -d --no-deps --no-build open-mrz
fi
if [ "$HAS_FRONT" -eq 1 ]; then
  docker compose -f docker-compose.prod.yml up -d --no-deps --no-build frontend
fi
docker compose -f docker-compose.prod.yml up -d --no-deps --no-build nginx

echo "=== [6/6] Chờ Container Healthy & Kiểm tra Endpoints Live ==="
wait_for_healthy() {
  local container="$1"
  local timeout_sec="${2:-90}"
  local elapsed=0
  local status="unknown"
  while [ "$elapsed" -lt "$timeout_sec" ]; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo "missing")"
    if [ "$status" = "healthy" ] || [ "$status" = "running" ]; then
      echo "  [OK] $container ($status, ${elapsed}s)"
      return 0
    fi
    if [ "$status" = "unhealthy" ] || [ "$status" = "exited" ] || [ "$status" = "dead" ]; then
      echo "  [FAIL] $container đang ở trạng thái: $status" >&2
      docker logs --tail 30 "$container" >&2 || true
      return 1
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  echo "  [TIMEOUT] $container chưa healthy sau ${timeout_sec}s (trạng thái cuối: ${status})" >&2
  return 1
}

if [ "$HAS_AUTH" -eq 1 ]; then
  wait_for_healthy vietsage-auth-service 90
fi
if [ "$HAS_MRZ" -eq 1 ]; then
  wait_for_healthy vietsage-open-mrz 90
fi
if [ "$HAS_FRONT" -eq 1 ]; then
  wait_for_healthy vietsage-frontend 90
fi
wait_for_healthy vietsage-nginx 30

docker compose -f docker-compose.prod.yml ps

echo "Kiểm tra /api/health..."
HEALTH_OK=0
for attempt in 1 2 3 4 5; do
  if curl -fsS https://vietsage.com/api/health; then
    HEALTH_OK=1
    break
  fi
  echo "  Thử lại /api/health (lần ${attempt}/5) sau 2s..." >&2
  sleep 2
done
if [ "$HEALTH_OK" -ne 1 ]; then
  echo "Kiểm tra /api/health thất bại sau 5 lần thử." >&2
  exit 1
fi

echo ""
echo "Kiểm tra Nginx Ingress & Routes mới..."
curl -fsSI https://stay.vietsage.com | head -n 5
curl -fsSI https://vietsage.com/giai-phap | head -n 5
curl -fsSI https://vietsage.com/gia | head -n 5
curl -fsSI https://vietsage.com/tich-hop | head -n 5

echo "=== Triển khai VPS hoàn tất thành công! ==="
