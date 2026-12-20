#!/usr/bin/env bash
set -euo pipefail

# Verify NTP time synchronization across host/VM and StokVault containers.
echo "=== StokVault Time Synchronization Check (UTC) ==="
echo "Host UTC time: $(date -u '+%Y-%m-%dT%H:%M:%S.%3NZ')"

if command -v timedatectl >/dev/null 2>&1; then
  echo "--- timedatectl status ---"
  timedatectl status || true
fi

if command -v chronyc >/dev/null 2>&1; then
  echo "--- chronyc tracking ---"
  chronyc tracking || true
  echo "--- chronyc sources ---"
  chronyc sources -v || true
fi

if command -v docker >/dev/null 2>&1; then
  echo "--- Container UTC clock drift check ---"
  for c in stokvault-proxy stokvault-app stokvault-db stokvault-syslog; do
    if docker inspect "${c}" >/dev/null 2>&1; then
      CTIME="$(docker exec "${c}" date -u '+%Y-%m-%dT%H:%M:%SZ' 2>/dev/null || echo 'UNAVAILABLE')"
      echo "  ${c}: ${CTIME}"
    else
      echo "  ${c}: not running"
    fi
  done
fi
