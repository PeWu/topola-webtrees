#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="${ROOT_DIR}/topola-viewer.version"
OUT_DIR="${ROOT_DIR}/resources/viewer"
CACHE_DIR="${ROOT_DIR}/.cache/topola-viewer"
STAMP_FILE="${ROOT_DIR}/.cache/viewer-built-ref"

if [[ ! -f "${VERSION_FILE}" ]]; then
  echo "Error: missing ${VERSION_FILE}" >&2
  exit 1
fi

# shellcheck disable=SC1090
source "${VERSION_FILE}"

: "${TOPOLA_VIEWER_REPO:?TOPOLA_VIEWER_REPO must be set in topola-viewer.version}"
: "${TOPOLA_VIEWER_REF:?TOPOLA_VIEWER_REF must be set in topola-viewer.version}"

if [[ -n "${TOPOLA_VIEWER_DIR:-}" ]]; then
  SRC_DIR="$(cd "${TOPOLA_VIEWER_DIR}" && pwd)"
  BUILT_REF="local:${SRC_DIR}"
  echo "Building topola-viewer from local directory: ${SRC_DIR}"
else
  SRC_DIR="${CACHE_DIR}"
  BUILT_REF="${TOPOLA_VIEWER_REPO}@${TOPOLA_VIEWER_REF}"

  if [[ "${FORCE_VIEWER_BUILD:-0}" != "1" ]] \
    && [[ -f "${OUT_DIR}/index.html" ]] \
    && [[ -f "${STAMP_FILE}" ]] \
    && [[ "$(cat "${STAMP_FILE}")" == "${BUILT_REF}" ]]; then
    echo "Bundled viewer already up to date (${BUILT_REF})."
    exit 0
  fi

  echo "Fetching ${BUILT_REF}..."
  mkdir -p "${SRC_DIR}"
  if [[ ! -d "${SRC_DIR}/.git" ]]; then
    git init -q "${SRC_DIR}"
    git -C "${SRC_DIR}" remote add origin "https://github.com/${TOPOLA_VIEWER_REPO}.git"
  else
    git -C "${SRC_DIR}" remote set-url origin "https://github.com/${TOPOLA_VIEWER_REPO}.git"
  fi
  git -C "${SRC_DIR}" fetch --depth 1 origin "${TOPOLA_VIEWER_REF}"
  git -C "${SRC_DIR}" checkout -q --force FETCH_HEAD
fi

echo "Installing dependencies and building topola-viewer (VITE_GOOGLE_ANALYTICS=false)..."
(
  cd "${SRC_DIR}"
  npm ci --no-audit --no-fund
  VITE_GOOGLE_ANALYTICS=false npm run build
)

if [[ ! -f "${SRC_DIR}/dist/index.html" ]]; then
  echo "Error: build did not produce ${SRC_DIR}/dist/index.html" >&2
  exit 1
fi

# Sanity check: bundled viewer must not reference external analytics or Google Fonts anywhere in dist/
if matches=$(grep -RIilE 'googletagmanager\.com|google-analytics\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|gtag/js' "${SRC_DIR}/dist"); then
  echo "Error: ${SRC_DIR}/dist still references external analytics or Google Fonts in:" >&2
  echo "${matches}" >&2
  exit 1
fi

rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"
cp -R "${SRC_DIR}/dist/." "${OUT_DIR}/"
rm -f "${OUT_DIR}/README.md"

mkdir -p "$(dirname "${STAMP_FILE}")"
printf '%s\n' "${BUILT_REF}" > "${STAMP_FILE}"

echo "Bundled viewer ready in ${OUT_DIR} (${BUILT_REF})."
