#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PINNED_WEBTREES_VERSION="2.2.6"

usage() {
  echo "Usage: $0 [pinned|latest|all|<webtrees-tag>]"
  echo ""
  echo "Examples:"
  echo "  $0           # run against both pinned (${PINNED_WEBTREES_VERSION}) and latest"
  echo "  $0 pinned    # run against pinned webtrees ${PINNED_WEBTREES_VERSION}"
  echo "  $0 latest    # run against latest webtrees"
  echo "  $0 2.2.5     # run against a specific nathanvaughn/webtrees tag"
}

run_for_version() {
  local version="$1"
  local safe_version="${version//[^a-zA-Z0-9]/_}"
  local project="topola-test-${safe_version}-$$"

  echo ""
  echo "============================================================"
  echo "Running E2E tests against nathanvaughn/webtrees:${version}"
  echo "============================================================"

  mkdir -p "${ROOT_DIR}/tests/test-results"

  cleanup() {
    docker compose \
      -p "${project}" \
      -f "${ROOT_DIR}/docker/docker-compose.yml" \
      -f "${ROOT_DIR}/docker/docker-compose.test.yml" \
      down -v --remove-orphans >/dev/null 2>&1 || true
  }
  trap cleanup RETURN

  export WEBTREES_VERSION="${version}"
  export TEST_UID="$(id -u)"
  export TEST_GID="$(id -g)"

  docker compose \
    -p "${project}" \
    -f "${ROOT_DIR}/docker/docker-compose.yml" \
    -f "${ROOT_DIR}/docker/docker-compose.test.yml" \
    build tests

  if ! docker compose \
    -p "${project}" \
    -f "${ROOT_DIR}/docker/docker-compose.yml" \
    -f "${ROOT_DIR}/docker/docker-compose.test.yml" \
    run --rm tests; then
    echo "--- webtrees container logs (last 80 lines) ---" >&2
    docker compose \
      -p "${project}" \
      -f "${ROOT_DIR}/docker/docker-compose.yml" \
      -f "${ROOT_DIR}/docker/docker-compose.test.yml" \
      logs --tail=80 webtrees >&2 || true
    return 1
  fi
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
