#!/usr/bin/env bash
set -euo pipefail

DAYS="${1:-14}"
for specification in "nakuru 8.0 0" "kogelo 6.5 1" "mto-wa-mbu 9.0 2"; do
  read -r kiosk daily_kwh phase <<< "$specification"
  logger="vrm-${kiosk}"
  docker cp simulation/backfill.py "${logger}:/tmp/backfill.py"
  for ((offset = DAYS; offset > 0; offset -= 4)); do
    chunk=$((offset < 4 ? offset : 4))
    end_epoch=$(($(date +%s) - (offset - chunk) * 86400))
    docker exec -e PYTHONPATH=/opt/victronenergy/vrmlogger:/opt/victronenergy/vrmlogger/ext/velib_python \
      "$logger" python3 /tmp/backfill.py --days "$chunk" --end-epoch "$end_epoch" --daily-kwh "$daily_kwh" --phase "$phase"
    docker restart "$logger"
    sleep 2
  done
done
