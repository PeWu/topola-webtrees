#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PINNED_WEBTREES_VERSION="2.2.6"
VIEWER_MODE="${VIEWER_MODE:-both}"
PRETTY_URLS="${PRETTY_URLS:-TRUE}"

usage() {
  echo "Usage: [VIEWER_MODE=bundle|live|both] [PRETTY_URLS=TRUE|FALSE] $0 [pinned|latest|all|<webtrees-tag>]"
  echo ""
  echo "Examples:"
  echo "  $0                                    # run bundle + live against pinned (${PINNED_WEBTREES_VERSION}) and latest"
  echo "  VIEWER_MODE=bundle $0 pinned          # run bundle mode against pinned webtrees ${PINNED_WEBTREES_VERSION}"
  echo "  VIEWER_MODE=live $0 pinned            # run live mode against pinned webtrees ${PINNED_WEBTREES_VERSION}"
  echo "  VIEWER_MODE=bundle PRETTY_URLS=FALSE $0 pinned"
  echo "  $0 2.2.5                              # run against a specific nathanvaughn/webtrees tag"
}

run_one() {
  local version="$1"
  local mode="$2"
  local safe_version="${version//[^a-zA-Z0-9]/_}"
  safe_version="${safe_version,,}"
  local safe_pretty="${PRETTY_URLS//[^a-zA-Z0-9]/_}"
  safe_pretty="${safe_pretty,,}"
  local project="topola-test-${mode}-${safe_version}-${safe_pretty}-$$"

  if [[ "${mode}" == "bundle" && "${SKIP_VIEWER_BUILD:-0}" != "1" ]]; then
    "${ROOT_DIR}/scripts/build-viewer.sh"
  fi

  if [[ "${mode}" == "bundle" && ! -f "${ROOT_DIR}/resources/viewer/index.html" ]]; then
    echo "Error: resources/viewer/index.html not found for bundle mode." >&2
    exit 1
  fi

  echo ""
  echo "============================================================"
  echo "Running E2E tests: mode=${mode}, webtrees=${version}, PRETTY_URLS=${PRETTY_URLS}"
  echo "============================================================"

  mkdir -p "${ROOT_DIR}/tests/test-results"

  local compose_files=(
    -f "${ROOT_DIR}/docker/docker-compose.yml"
    -f "${ROOT_DIR}/docker/docker-compose.test.yml"
  )
  if [[ "${mode}" == "live" ]]; then
    compose_files+=(-f "${ROOT_DIR}/docker/docker-compose.live.yml")
  fi

  CURRENT_PROJECT="${project}"
  CURRENT_COMPOSE_FILES=("${compose_files[@]}")

  cleanup() {
    if [[ -n "${CURRENT_PROJECT:-}" ]]; then
      docker compose -p "${CURRENT_PROJECT}" "${CURRENT_COMPOSE_FILES[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
      CURRENT_PROJECT=""
    fi
  }
  trap cleanup EXIT

  export WEBTREES_VERSION="${version}"
  export VIEWER_MODE="${mode}"
  export PRETTY_URLS="${PRETTY_URLS}"
  export TEST_UID="$(id -u)"
  export TEST_GID="$(id -g)"

  docker compose -p "${project}" "${compose_files[@]}" build tests

  local status=0
  if ! docker compose -p "${project}" "${compose_files[@]}" run --rm tests; then
    status=1
    echo "--- webtrees container logs (last 80 lines) ---" >&2
    docker compose -p "${project}" "${compose_files[@]}" logs --tail=80 webtrees >&2 || true
  fi

  cleanup
  return "${status}"
}

run_for_version() {
  local version="$1"
  case "${VIEWER_MODE}" in
    both)
      run_one "${version}" "bundle"
      run_one "${version}" "live"
      ;;
    bundle|live)
      run_one "${version}" "${VIEWER_MODE}"
      ;;
    *)
      echo "Error: invalid VIEWER_MODE '${VIEWER_MODE}' (expected bundle, live, or both)" >&2
      exit 1
      ;;
  esac
}

TARGET="${1:-all}"
case "${TARGET}" in
  -h|--help)
    usage
    exit 0
    ;;
  all)
    run_for_version "${PINNED_WEBTREES_VERSION}"
    run_for_version "latest"
    ;;
  pinned)
    run_for_version "${PINNED_WEBTREES_VERSION}"
    ;;
  *)
    run_for_version "${TARGET}"
    ;;
esac
