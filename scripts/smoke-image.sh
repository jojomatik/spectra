#!/usr/bin/env bash
set -euo pipefail

image="${1:?image name required}"
name="spectra-smoke-${GITHUB_RUN_ID:-local}-$$"
username="spectra-smoke-${GITHUB_RUN_ID:-local}"
auth_pw=$(printf '%s-%s-%s' smoke "$RANDOM" "${GITHUB_RUN_ID:-local}-temporary")
cleanup() {
  status=$?
  if (( status != 0 )); then docker logs "$name" || true; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name "$name" \
  -e "SPECTRA_ADMIN_USERNAME=$username" \
  -e "SPECTRA_ADMIN_PASSWORD=$auth_pw" \
  -e SPECTRA_SECURE_COOKIE=false \
  -p 127.0.0.1::3000 "$image" >/dev/null
wait_ready() {
  for _ in {1..90}; do
    local port
    port=$(docker port "$name" 3000/tcp | head -n 1)
    if curl --fail --silent --max-time 2 "http://${port}/api/health" |
      node -e 'let s=""; process.stdin.on("data", c => s+=c).on("end", () => { try { if (JSON.parse(s).ok !== true) process.exit(1); } catch { process.exit(1); } });'; then
      return 0
    fi
    if [[ "$(docker inspect -f '{{.State.Running}}' "$name")" != true ]]; then return 1; fi
    sleep 2
  done
  return 1
}
smoke_image() {
  local port
  port=$(docker port "$name" 3000/tcp | head -n 1)
  export SPECTRA_SMOKE_URL="http://${port}"
  export SPECTRA_SMOKE_USERNAME="$username"
  export SPECTRA_SMOKE_PASSWORD="$auth_pw"
  node scripts/smoke-image.ts
}
wait_ready
smoke_image
docker restart "$name" >/dev/null
wait_ready
smoke_image
echo "Image booted and PGlite health check passed before and after restart."
