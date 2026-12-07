#!/usr/bin/env bash
# Resource-guarded Docker Compose production image builder for VietSage.
# Automatically chooses parallel vs sequential build based on live host CPU, RAM, load, and disk.
#
# Usage:
#   bash scripts/build-production-images.sh [service ...]
#   bash scripts/build-production-images.sh --dry-run auth-service frontend
#
# Environment overrides:
#   COMPOSE_FILE             Compose file path (default: docker-compose.prod.yml)
#   BUILD_MODE               auto | parallel | sequential (default: auto)
#   MIN_PARALLEL_CPUS        Minimum vCPUs required for parallel build (default: 4)
#   MIN_PARALLEL_AVAIL_MB    Minimum MemAvailable in MiB for parallel build (default: 5500)
#   MAX_PARALLEL_LOAD_PCT    Max 1m load average as % of CPU count (default: 75)
#   MIN_FREE_DISK_GB         Minimum free disk in GiB before aborting (default: 5)
#   MIN_BUILD_TOTAL_MB       Minimum MemAvailable + SwapFree in MiB before aborting (default: 2048)
#   PARALLEL_LIMIT           COMPOSE_PARALLEL_LIMIT when parallel is enabled (default: 2)
#   NODE_MAX_OLD_SPACE_SIZE  Optional explicit V8 heap cap in MiB for Docker builds

set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BUILD_MODE="${BUILD_MODE:-auto}"
MIN_PARALLEL_CPUS="${MIN_PARALLEL_CPUS:-4}"
MIN_PARALLEL_AVAIL_MB="${MIN_PARALLEL_AVAIL_MB:-5500}"
MAX_PARALLEL_LOAD_PCT="${MAX_PARALLEL_LOAD_PCT:-75}"
MIN_FREE_DISK_GB="${MIN_FREE_DISK_GB:-5}"
MIN_BUILD_TOTAL_MB="${MIN_BUILD_TOTAL_MB:-2048}"
PARALLEL_LIMIT="${PARALLEL_LIMIT:-2}"

DRY_RUN=0
TARGETS=()

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --mode)
      BUILD_MODE="${2:?--mode requires auto|parallel|sequential}"
      shift 2
      ;;
    -f|--file)
      COMPOSE_FILE="${2:?--file requires a compose file path}"
      shift 2
      ;;
    --)
      shift
      while [ "$#" -gt 0 ]; do
        TARGETS+=("$1")
        shift
      done
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
    *)
      TARGETS+=("$1")
      shift
      ;;
  esac
done

if [ "${#TARGETS[@]}" -eq 0 ]; then
  TARGETS=("auth-service" "frontend" "booking-web")
fi

case "$BUILD_MODE" in
  auto|parallel|sequential) ;;
  *)
    echo "Invalid BUILD_MODE='${BUILD_MODE}'. Expected: auto | parallel | sequential" >&2
    exit 2
    ;;
esac

detect_cpus() {
  if command -v nproc >/dev/null 2>&1; then
    nproc
  elif [ -r /proc/cpuinfo ]; then
    grep -c '^processor' /proc/cpuinfo
  else
    echo 1
  fi
}

detect_mem_avail_mb() {
  if [ -r /proc/meminfo ]; then
    awk '
      /^MemAvailable:/ { avail=$2; has_avail=1 }
      /^MemFree:/      { free=$2 }
      /^Buffers:/      { buf=$2 }
      /^Cached:/       { cached=$2 }
      END {
        if (has_avail) {
          printf "%d", avail / 1024
        } else {
          printf "%d", (free + buf + cached) / 1024
        }
      }
    ' /proc/meminfo
  else
    echo 0
  fi
}

detect_swap_free_mb() {
  if [ -r /proc/meminfo ]; then
    awk '/^SwapFree:/ { printf "%d", $2 / 1024; found=1 } END { if (!found) print 0 }' /proc/meminfo
  else
    echo 0
  fi
}

detect_load_1m() {
  if [ -r /proc/loadavg ]; then
    awk '{ print $1 }' /proc/loadavg
  else
    echo "0.00"
  fi
}

detect_disk_avail_gb() {
  df -Pk . | awk 'NR==2 { printf "%d", $4 / 1048576 }'
}

CPUS="$(detect_cpus)"
MEM_AVAIL_MB="$(detect_mem_avail_mb)"
SWAP_FREE_MB="$(detect_swap_free_mb)"
LOAD_1M="$(detect_load_1m)"
DISK_AVAIL_GB="$(detect_disk_avail_gb)"
TOTAL_HEADROOM_MB=$((MEM_AVAIL_MB + SWAP_FREE_MB))

LOAD_PCT="$(awk -v l="$LOAD_1M" -v c="$CPUS" 'BEGIN { if (c <= 0) c = 1; printf "%d", (l / c) * 100 }')"

echo "=== Host Build Resource Check ==="
echo "Targets      : ${TARGETS[*]}"
echo "Requested    : BUILD_MODE=${BUILD_MODE}"
echo "CPU          : ${CPUS} vCPU (parallel min: ${MIN_PARALLEL_CPUS})"
echo "Memory       : MemAvailable=${MEM_AVAIL_MB} MiB, SwapFree=${SWAP_FREE_MB} MiB (parallel min avail: ${MIN_PARALLEL_AVAIL_MB} MiB)"
echo "Load (1m)    : ${LOAD_1M} (${LOAD_PCT}% of CPU capacity; parallel max: ${MAX_PARALLEL_LOAD_PCT}%)"
echo "Disk free    : ${DISK_AVAIL_GB} GiB (min required: ${MIN_FREE_DISK_GB} GiB)"

# Hard safety gates to protect live production services from full disk or OOM kills.
if [ "$DISK_AVAIL_GB" -lt "$MIN_FREE_DISK_GB" ]; then
  echo "[ABORT] Free disk (${DISK_AVAIL_GB} GiB) is below safety floor (${MIN_FREE_DISK_GB} GiB). Run 'docker builder prune' or free space before building." >&2
  exit 1
fi

if [ -r /proc/meminfo ] && [ "$TOTAL_HEADROOM_MB" -lt "$MIN_BUILD_TOTAL_MB" ]; then
  echo "[ABORT] Available RAM + Swap (${TOTAL_HEADROOM_MB} MiB) is below safety floor (${MIN_BUILD_TOTAL_MB} MiB). Aborting build to avoid OOM-killing live containers." >&2
  exit 1
fi

SELECTED_MODE="sequential"
FALLBACK_REASONS=()

if [ "${#TARGETS[@]}" -le 1 ]; then
  SELECTED_MODE="sequential"
  FALLBACK_REASONS+=("single target (${TARGETS[*]})")
elif [ "$BUILD_MODE" = "parallel" ]; then
  SELECTED_MODE="parallel"
elif [ "$BUILD_MODE" = "sequential" ]; then
  SELECTED_MODE="sequential"
  FALLBACK_REASONS+=("forced via BUILD_MODE=sequential")
else
  if [ "$CPUS" -lt "$MIN_PARALLEL_CPUS" ]; then
    FALLBACK_REASONS+=("CPU=${CPUS} < ${MIN_PARALLEL_CPUS}")
  fi
  if [ "$MEM_AVAIL_MB" -lt "$MIN_PARALLEL_AVAIL_MB" ]; then
    FALLBACK_REASONS+=("MemAvailable=${MEM_AVAIL_MB}MiB < ${MIN_PARALLEL_AVAIL_MB}MiB")
  fi
  if [ "$LOAD_PCT" -gt "$MAX_PARALLEL_LOAD_PCT" ]; then
    FALLBACK_REASONS+=("Load1m=${LOAD_1M} (${LOAD_PCT}%) > ${MAX_PARALLEL_LOAD_PCT}%")
  fi

  if [ "${#FALLBACK_REASONS[@]}" -eq 0 ]; then
    SELECTED_MODE="parallel"
  else
    SELECTED_MODE="sequential"
  fi
fi

# Choose a safe V8 heap ceiling for Node builds unless explicitly overridden.
BUILD_NODE_HEAP_MB="${NODE_MAX_OLD_SPACE_SIZE:-}"
if [ -z "$BUILD_NODE_HEAP_MB" ] && [ -r /proc/meminfo ]; then
  if [ "$SELECTED_MODE" = "parallel" ]; then
    if [ "$MEM_AVAIL_MB" -ge 10240 ]; then
      BUILD_NODE_HEAP_MB="4096"
    else
      BUILD_NODE_HEAP_MB="2560"
    fi
  else
    if [ "$MEM_AVAIL_MB" -ge 5120 ]; then
      BUILD_NODE_HEAP_MB="3584"
    elif [ "$MEM_AVAIL_MB" -ge 3072 ]; then
      BUILD_NODE_HEAP_MB="2560"
    else
      BUILD_NODE_HEAP_MB="2048"
    fi
  fi
fi

if [ "$SELECTED_MODE" = "parallel" ]; then
  echo "Decision     : PARALLEL build (COMPOSE_PARALLEL_LIMIT=${PARALLEL_LIMIT}, NODE_MAX_OLD_SPACE_SIZE=${BUILD_NODE_HEAP_MB:-default}MiB)"
else
  echo "Decision     : SEQUENTIAL build (safe fallback: ${FALLBACK_REASONS[*]}, NODE_MAX_OLD_SPACE_SIZE=${BUILD_NODE_HEAP_MB:-default}MiB)"
fi

# Lower CPU and disk I/O priority so live containers (postgres, nginx, auth-service, etc.) stay responsive.
PRIO_PREFIX=()
if command -v nice >/dev/null 2>&1; then
  PRIO_PREFIX+=(nice -n 10)
fi
if command -v ionice >/dev/null 2>&1; then
  PRIO_PREFIX+=(ionice -c2 -n7)
fi

NEEDS_FRONTEND_SECRET=0
GENERATED_FRONTEND_SECRET=0
for svc in "${TARGETS[@]}"; do
  if [ "$svc" = "frontend" ]; then
    NEEDS_FRONTEND_SECRET=1
    break
  fi
done

cleanup() {
  if [ "$GENERATED_FRONTEND_SECRET" -eq 1 ]; then
    unset FRONTEND_BUILD_AUTH_SECRET || true
  fi
}
trap cleanup EXIT

if [ "$NEEDS_FRONTEND_SECRET" -eq 1 ] && [ -z "${FRONTEND_BUILD_AUTH_SECRET:-}" ]; then
  if command -v openssl >/dev/null 2>&1; then
    export FRONTEND_BUILD_AUTH_SECRET="$(openssl rand -hex 32)"
  else
    export FRONTEND_BUILD_AUTH_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  fi
  GENERATED_FRONTEND_SECRET=1
fi

BUILD_ARGS=()
if [ -n "$BUILD_NODE_HEAP_MB" ]; then
  BUILD_ARGS+=(--build-arg "NODE_MAX_OLD_SPACE_SIZE=${BUILD_NODE_HEAP_MB}")
fi

export DOCKER_BUILDKIT=1

if [ "$SELECTED_MODE" = "parallel" ]; then
  export COMPOSE_PARALLEL_LIMIT="$PARALLEL_LIMIT"
  CMD=("${PRIO_PREFIX[@]}" docker compose -f "$COMPOSE_FILE" build "${BUILD_ARGS[@]}" "${TARGETS[@]}")
  echo "Command      : ${CMD[*]}"
  if [ "$DRY_RUN" -eq 0 ]; then
    "${CMD[@]}"
  fi
else
  export COMPOSE_PARALLEL_LIMIT=1
  for svc in "${TARGETS[@]}"; do
    CMD=("${PRIO_PREFIX[@]}" docker compose -f "$COMPOSE_FILE" build "${BUILD_ARGS[@]}" "$svc")
    echo "Command      : ${CMD[*]}"
    if [ "$DRY_RUN" -eq 0 ]; then
      "${CMD[@]}"
    fi
  done
fi
