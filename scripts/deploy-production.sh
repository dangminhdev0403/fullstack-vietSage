#!/usr/bin/env bash
# Production deployment script for VietSage VPS with immutable commit-SHA image tags
# and automatic rollback on failure.
#
# Usage:
#   bash scripts/deploy-production.sh [--commit <sha>] [--branch <branch>] [--services <auto|all|list>] [--build-mode <auto|sequential|parallel>]
#
# Environment overrides:
#   COMPOSE_FILE        Compose file path (default: docker-compose.prod.yml)
#   DEPLOY_BRANCH       Git branch to track on VPS (default: master)
#   TARGET_COMMIT       Exact commit SHA to deploy (default: origin/<DEPLOY_BRANCH>)
#   DEPLOY_SERVICES     auto | all | space-separated list (default: auto)
#   BUILD_MODE          auto | parallel | sequential (default: auto)
#   HEALTH_TIMEOUT_SEC  Max seconds to wait for container healthchecks (default: 120)
#   SKIP_ROLLBACK       1 to disable automatic rollback on failure (default: 0)

set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-master}"
TARGET_COMMIT="${TARGET_COMMIT:-}"
DEPLOY_SERVICES="${DEPLOY_SERVICES:-auto}"
BUILD_MODE="${BUILD_MODE:-auto}"
HEALTH_TIMEOUT_SEC="${HEALTH_TIMEOUT_SEC:-120}"
SKIP_ROLLBACK="${SKIP_ROLLBACK:-0}"
LOCK_FILE="${DEPLOY_LOCK_FILE:-/tmp/vietsage-deploy.lock}"

while [ "$#" -gt 0 ]; do
  case "$1" in
    --commit)
      TARGET_COMMIT="${2:?--commit requires a git SHA}"
      shift 2
      ;;
    --branch)
      DEPLOY_BRANCH="${2:?--branch requires a branch name}"
      shift 2
      ;;
    --services)
      DEPLOY_SERVICES="${2:?--services requires auto, all, or service list}"
      shift 2
      ;;
    --build-mode)
      BUILD_MODE="${2:?--build-mode requires auto|sequential|parallel}"
      shift 2
      ;;
    --skip-rollback)
      SKIP_ROLLBACK=1
      shift
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
    *)
      echo "Unexpected positional argument: $1" >&2
      exit 2
      ;;
  esac
done

# Serialize concurrent deployments on the VPS.
if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "[ERROR] Another deployment is already running on this VPS (lock: ${LOCK_FILE})." >&2
    echo "DEPLOY_RESULT=LOCKED"
    exit 1
  fi
fi

PYTHON_BIN="python3"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  PYTHON_BIN="python"
fi

PREV_COMMIT="$(git rev-parse HEAD)"
TARGET_SHA=""
CURRENT_STEP="init"
ROLLBACK_NEEDED=0
CONTAINERS_TOUCHED=0
MIGRATIONS_APPLIED="false"
ENV_BACKUP_CREATED=0
RELEASE_ENV_BACKUP_CREATED=0
BUILT_SERVICES=()

emit_marker() {
  echo "$1=$2"
}

upsert_env_var() {
  local file="$1"
  local key="$2"
  local val="$3"
  touch "$file"
  if grep -qE "^${key}=" "$file"; then
    local tmp="${file}.tmp.$$"
    awk -v k="$key" -v v="$val" '
      BEGIN { replaced=0 }
      $0 ~ ("^" k "=") { print k "=" v; replaced=1; next }
      { print }
      END { if (!replaced) print k "=" v }
    ' "$file" > "$tmp"
    mv "$tmp" "$file"
  else
    printf '%s=%s\n' "$key" "$val" >> "$file"
  fi
}

backup_env_files() {
  if [ -f .env ]; then
    cp -a .env .env.rollback
    ENV_BACKUP_CREATED=1
  fi
  if [ -f .release-images.env ]; then
    cp -a .release-images.env .release-images.env.rollback
    RELEASE_ENV_BACKUP_CREATED=1
  fi
}

restore_env_files() {
  if [ "$ENV_BACKUP_CREATED" -eq 1 ] && [ -f .env.rollback ]; then
    mv -f .env.rollback .env
    echo "[ROLLBACK] Restored .env from .env.rollback"
  fi
  if [ "$RELEASE_ENV_BACKUP_CREATED" -eq 1 ] && [ -f .release-images.env.rollback ]; then
    mv -f .release-images.env.rollback .release-images.env
    echo "[ROLLBACK] Restored .release-images.env from .release-images.env.rollback"
  fi
}

cleanup_env_backups() {
  rm -f .env.rollback .release-images.env.rollback
}

check_service_health() {
  local service="$1"
  case "$service" in
    auth-service)
      docker compose -f "$COMPOSE_FILE" exec -T auth-service \
        node -e "fetch('http://127.0.0.1:8080/health/ready',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
        >/dev/null 2>&1
      ;;
    frontend)
      docker compose -f "$COMPOSE_FILE" exec -T frontend \
        node -e "fetch('http://127.0.0.1:3000/icon.png',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
        >/dev/null 2>&1
      ;;
    booking-web)
      docker compose -f "$COMPOSE_FILE" exec -T booking-web \
        node -e "fetch('http://127.0.0.1:3001/',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" \
        >/dev/null 2>&1
      ;;
    nginx)
      docker compose -f "$COMPOSE_FILE" exec -T nginx \
        wget -qO- http://127.0.0.1:8080/nginx-health >/dev/null 2>&1
      ;;
    open-mrz)
      docker compose -f "$COMPOSE_FILE" exec -T open-mrz \
        python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8787/health', timeout=3).read()" \
        >/dev/null 2>&1
      ;;
    *)
      return 0
      ;;
  esac
}

wait_for_health() {
  local timeout="$1"
  local start_ts
  start_ts="$(date +%s)"
  local services=("auth-service" "frontend" "booking-web" "nginx")

  if docker compose -f "$COMPOSE_FILE" ps --status running --services 2>/dev/null | grep -qx "open-mrz"; then
    services+=("open-mrz")
  fi

  echo "[HEALTH] Verifying services (${services[*]}) with timeout ${timeout}s..."
  while true; do
    local all_ok=1
    local failed_list=()
    local svc
    for svc in "${services[@]}"; do
      if ! check_service_health "$svc"; then
        all_ok=0
        failed_list+=("$svc")
      fi
    done

    if [ "$all_ok" -eq 1 ]; then
      echo "[HEALTH] All services passed readiness checks."
      return 0
    fi

    local now_ts
    now_ts="$(date +%s)"
    local elapsed=$((now_ts - start_ts))
    if [ "$elapsed" -ge "$timeout" ]; then
      echo "[HEALTH] Timed out after ${elapsed}s. Failing services: ${failed_list[*]}" >&2
      docker compose -f "$COMPOSE_FILE" ps >&2 || true
      for bad_svc in "${failed_list[@]}"; do
        echo "--- [PRE-ROLLBACK LOGS] ${bad_svc} (last 40 lines) ---" >&2
        docker compose -f "$COMPOSE_FILE" logs --no-color --tail=40 "$bad_svc" >&2 || true
      done
      return 1
    fi

    echo "[HEALTH] Waiting (${elapsed}s/${timeout}s) for: ${failed_list[*]}"
    sleep 5
  done
}

perform_rollback() {
  local exit_code="$1"
  set +e

  echo ""
  echo "============================================================"
  echo "[ERROR] Deployment failed at step '${CURRENT_STEP}' (exit ${exit_code})."
  echo "============================================================"

  emit_marker "FAILED_STEP" "$CURRENT_STEP"
  emit_marker "PREV_COMMIT" "$PREV_COMMIT"
  emit_marker "MIGRATIONS_APPLIED" "$MIGRATIONS_APPLIED"

  if [ "$SKIP_ROLLBACK" = "1" ] || [ "$ROLLBACK_NEEDED" -eq 0 ]; then
    echo "[ROLLBACK] Skipped (SKIP_ROLLBACK=${SKIP_ROLLBACK}, ROLLBACK_NEEDED=${ROLLBACK_NEEDED})."
    restore_env_files
    emit_marker "DEPLOY_RESULT" "FAILED_NO_ROLLBACK"
    exit "$exit_code"
  fi

  echo "[ROLLBACK] Starting automatic rollback to commit ${PREV_COMMIT}..."
  local rb_ok=1

  if ! git checkout -B "$DEPLOY_BRANCH" "$PREV_COMMIT"; then
    echo "[ROLLBACK] Failed to checkout previous commit ${PREV_COMMIT}." >&2
    rb_ok=0
  fi

  restore_env_files

  if [ "$CONTAINERS_TOUCHED" -eq 1 ]; then
    echo "[ROLLBACK] Recreating application containers from previous commit-SHA images (--no-deps)..."
    if ! docker compose -f "$COMPOSE_FILE" up -d --no-build --no-deps --force-recreate auth-service open-mrz frontend booking-web nginx; then
      echo "[ROLLBACK] Failed to restart rollback containers." >&2
      rb_ok=0
    elif ! wait_for_health 90; then
      echo "[ROLLBACK] Rollback containers did not become healthy within 90s." >&2
      rb_ok=0
    fi
  else
    echo "[ROLLBACK] Live containers were not modified; previous services remain running."
  fi

  if [ "$rb_ok" -eq 1 ]; then
    echo "[ROLLBACK] Rollback succeeded. Production restored to ${PREV_COMMIT}."
    emit_marker "DEPLOY_RESULT" "ROLLED_BACK"
  else
    echo "[ROLLBACK] Rollback FAILED. Manual intervention required!" >&2
    emit_marker "DEPLOY_RESULT" "ROLLBACK_FAILED"
  fi

  exit "$exit_code"
}

trap 'perform_rollback $?' ERR

echo "=== VietSage Production Deploy ==="
echo "Branch       : ${DEPLOY_BRANCH}"
echo "Previous SHA : ${PREV_COMMIT}"
echo "Build mode   : ${BUILD_MODE}"
echo "Services arg : ${DEPLOY_SERVICES}"

# 1. Verify tracked working tree is clean (secrets/** and .release* are untracked/gitignored).
CURRENT_STEP="git-clean-check"
TRACKED_CHANGES="$(git status --porcelain --untracked-files=no)"
if [ -n "$TRACKED_CHANGES" ]; then
  echo "[ABORT] VPS working tree has uncommitted changes to tracked files. Clean them before automated deploy." >&2
  printf '%s\n' "$TRACKED_CHANGES" >&2
  emit_marker "FAILED_STEP" "$CURRENT_STEP"
  emit_marker "PREV_COMMIT" "$PREV_COMMIT"
  emit_marker "MIGRATIONS_APPLIED" "$MIGRATIONS_APPLIED"
  emit_marker "DEPLOY_RESULT" "PRECHECK_BLOCKED"
  exit 1
fi

# 2. Fetch and resolve target commit.
CURRENT_STEP="git-fetch"
git fetch --prune origin "$DEPLOY_BRANCH"
if [ -z "$TARGET_COMMIT" ] || [ "$TARGET_COMMIT" = "$DEPLOY_BRANCH" ]; then
  TARGET_SHA="$(git rev-parse "origin/${DEPLOY_BRANCH}")"
else
  if ! git cat-file -e "${TARGET_COMMIT}^{commit}" 2>/dev/null; then
    git fetch --prune origin "$TARGET_COMMIT"
  fi
  TARGET_SHA="$(git rev-parse "${TARGET_COMMIT}^{commit}")"
fi
echo "Target SHA   : ${TARGET_SHA}"
emit_marker "TARGET_COMMIT" "$TARGET_SHA"

# 3. Determine services to build before moving HEAD.
CURRENT_STEP="resolve-services"
if [ "$DEPLOY_SERVICES" = "all" ]; then
  BUILT_SERVICES=("auth-service" "open-mrz" "frontend" "booking-web")
elif [ "$DEPLOY_SERVICES" = "auto" ]; then
  if [ "$PREV_COMMIT" = "$TARGET_SHA" ]; then
    echo "[INFO] VPS is already at target commit ${TARGET_SHA}; skipping image rebuild."
  else
    CHANGED_FILES="$(git diff --name-only "$PREV_COMMIT" "$TARGET_SHA" || true)"
    NEED_AUTH=0
    NEED_FRONTEND=0
    NEED_BOOKING_WEB=0
    NEED_MRZ=0

    if echo "$CHANGED_FILES" | grep -Eq '^(services/auth-service/|shared/api-contract/|docker-compose\.prod\.yml)'; then
      NEED_AUTH=1
    fi
    if echo "$CHANGED_FILES" | grep -Eq '^(frontends/front-end-vietsage/|shared/api-contract/|docker-compose\.prod\.yml)'; then
      NEED_FRONTEND=1
    fi
    if echo "$CHANGED_FILES" | grep -Eq '^(frontends/booking-web/|docker-compose\.prod\.yml)'; then
      NEED_BOOKING_WEB=1
    fi
    if echo "$CHANGED_FILES" | grep -Eq '^(tools/open-mrz/|docker-compose\.prod\.yml)'; then
      NEED_MRZ=1
    fi

    if [ "$NEED_AUTH" -eq 1 ]; then BUILT_SERVICES+=("auth-service"); fi
    if [ "$NEED_MRZ" -eq 1 ]; then BUILT_SERVICES+=("open-mrz"); fi
    if [ "$NEED_FRONTEND" -eq 1 ]; then BUILT_SERVICES+=("frontend"); fi
    if [ "$NEED_BOOKING_WEB" -eq 1 ]; then BUILT_SERVICES+=("booking-web"); fi

    if [ "${#BUILT_SERVICES[@]}" -eq 0 ]; then
      echo "[INFO] No app container paths changed; skipping image rebuild and verifying live stack."
    fi
  fi
else
  # shellcheck disable=SC2206
  BUILT_SERVICES=($DEPLOY_SERVICES)
fi

echo "Build targets: ${BUILT_SERVICES[*]:-(none)}"
emit_marker "BUILT_SERVICES" "${BUILT_SERVICES[*]:-none}"

# 4. Back up .env and .release-images.env for instant rollback.
CURRENT_STEP="backup-env"
backup_env_files

# 5. Checkout target commit.
CURRENT_STEP="git-checkout"
ROLLBACK_NEEDED=1
git checkout -B "$DEPLOY_BRANCH" "$TARGET_SHA"

# 6. Pre-flight static validation.
CURRENT_STEP="preflight-checks"
docker compose -f "$COMPOSE_FILE" config --quiet
"$PYTHON_BIN" scripts/verify-production-topology.py
"$PYTHON_BIN" scripts/verify-production-migration.py

# 7. Update immutable commit-SHA image tags in .env (and .release-images.env) for rebuilt services, then build.
if [ "${#BUILT_SERVICES[@]}" -gt 0 ]; then
  CURRENT_STEP="prepare-image-tags"
  for svc in "${BUILT_SERVICES[@]}"; do
    case "$svc" in
      auth-service)
        upsert_env_var .env AUTH_SERVICE_IMAGE "vietsage-auth-service:${TARGET_SHA}"
        [ -f .release-images.env ] && upsert_env_var .release-images.env AUTH_SERVICE_IMAGE "vietsage-auth-service:${TARGET_SHA}"
        ;;
      frontend)
        upsert_env_var .env FRONTEND_IMAGE "vietsage-frontend:${TARGET_SHA}"
        [ -f .release-images.env ] && upsert_env_var .release-images.env FRONTEND_IMAGE "vietsage-frontend:${TARGET_SHA}"
        ;;
      booking-web)
        upsert_env_var .env BOOKING_WEB_IMAGE "vietsage-booking-web:${TARGET_SHA}"
        [ -f .release-images.env ] && upsert_env_var .release-images.env BOOKING_WEB_IMAGE "vietsage-booking-web:${TARGET_SHA}"
        ;;
      open-mrz)
        upsert_env_var .env OPEN_MRZ_IMAGE "vietsage-open-mrz:${TARGET_SHA}"
        [ -f .release-images.env ] && upsert_env_var .release-images.env OPEN_MRZ_IMAGE "vietsage-open-mrz:${TARGET_SHA}"
        ;;
    esac
  done

  CURRENT_STEP="build-images"
  BUILD_MODE="$BUILD_MODE" bash scripts/build-production-images.sh "${BUILT_SERVICES[@]}"

  # 8. Ensure PostgreSQL is running, then run idempotent migrate & seed.
  CURRENT_STEP="database-migrate"
  docker compose -f "$COMPOSE_FILE" up -d --no-build postgres
  docker compose -f "$COMPOSE_FILE" run --rm migrate
  MIGRATIONS_APPLIED="true"

  CURRENT_STEP="database-seed"
  docker compose -f "$COMPOSE_FILE" run --rm seed

  # 9. Roll out updated containers.
  CURRENT_STEP="compose-up"
  CONTAINERS_TOUCHED=1
  docker compose -f "$COMPOSE_FILE" up -d --no-build postgres auth-service open-mrz n8n
  docker compose -f "$COMPOSE_FILE" up -d --no-build frontend booking-web
  docker compose -f "$COMPOSE_FILE" up -d --no-build --no-deps --force-recreate nginx
fi

# 10. Post-deploy health verification.
CURRENT_STEP="health-check"
wait_for_health "$HEALTH_TIMEOUT_SEC"

trap - ERR
cleanup_env_backups
emit_marker "MIGRATIONS_APPLIED" "$MIGRATIONS_APPLIED"
emit_marker "DEPLOY_RESULT" "SUCCESS"
echo "=== Deployment succeeded at ${TARGET_SHA} ==="
