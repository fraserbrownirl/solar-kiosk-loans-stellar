#!/usr/bin/env bash
set -euo pipefail

for kiosk in nakuru kogelo mto-wa-mbu; do
  logger="vrm-${kiosk}"
  id=$(docker logs "$logger" 2>&1 | sed -n 's/^VRM portal ID: //p' | tail -1)
  if [[ -z "$id" ]]; then
    echo "$logger has not produced a VRM portal ID yet" >&2
    exit 1
  fi
  echo "$kiosk $logger $id"
done
