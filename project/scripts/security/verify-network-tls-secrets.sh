#!/usr/bin/env bash
set -euo pipefail

# StokVault sec-0.3 Verification Script (Part A):
# 1) External port scan (nmap) — confirms 3000 & 5432 are NOT exposed
# 2) TLS protocol & cipher check (openssl / testssl.sh) — confirms TLS 1.0/1.1/SSLv3 rejected
# 3) Git full-history secret scan (gitleaks)
# 4) Docker network segmentation & non-root inspection
#
# Usage:
#   TARGET_HOST=127.0.0.1 bash project/scripts/security/verify-network-tls-secrets.sh

TARGET_HOST="${TARGET_HOST:-127.0.0.1}"
OUT_DIR="${OUT_DIR:-project/security/evidence}"
ENV_FILE="${ENV_FILE:-project/.env}"
mkdir -p "${OUT_DIR}"

echo "=== [1/4] Port Exposure Check (nmap) ==="
if command -v nmap >/dev/null 2>&1; then
  nmap -Pn -sT -p 22,80,443,3000,5432,5514 "${TARGET_HOST}" | tee "${OUT_DIR}/nmap-after.txt"
  echo "[NOTE] Also run nmap from your laptop against the VM LAN IP to prove external firewall enforcement."
else
  echo "[SKIP] nmap not installed."
fi

echo ""
echo "=== [2/4] TLS Protocol & Header Check ==="
if command -v openssl >/dev/null 2>&1; then
  {
    echo "--- Date (UTC): $(date -u '+%Y-%m-%dT%H:%M:%SZ') ---"
    for proto in ssl3 tls1 tls1_1 tls1_2 tls1_3; do
      if openssl s_client -connect "${TARGET_HOST}:443" "-${proto}" </dev/null >/dev/null 2>&1; then
        echo "PROTOCOL -${proto}: ACCEPTED"
      else
        echo "PROTOCOL -${proto}: REJECTED"
      fi
    done
    echo "--- Security Headers ---"
    curl -skI "https://${TARGET_HOST}/api/health" | grep -iE '^(HTTP/|strict-transport-security|x-content-type-options|x-frame-options|referrer-policy|content-security-policy|x-request-id|server):' || true
  } | tee "${OUT_DIR}/tls-check-after.txt"
else
  echo "[SKIP] openssl not installed."
fi

echo ""
echo "=== [3/4] Git Full-History Secret Scan (gitleaks) ==="
if command -v gitleaks >/dev/null 2>&1; then
  gitleaks detect --source . --config project/.gitleaks.toml --log-opts="--all" --redact \
    --report-format json --report-path "${OUT_DIR}/gitleaks-report.json" 2>&1 | tee "${OUT_DIR}/gitleaks-summary.txt" || true
else
  echo "[SKIP] gitleaks not installed."
fi

echo ""
echo "=== [4/4] Docker Container Hardening & Network Segmentation ==="
if command -v docker >/dev/null 2>&1; then
  {
    echo "--- Compose services ---"
    docker compose --env-file "${ENV_FILE}" -f project/compose.yaml ps
    echo "--- Published host ports (must NOT include 3000 or 5432) ---"
    for s in proxy app db syslog; do
      CID="$(docker compose --env-file "${ENV_FILE}" -f project/compose.yaml ps -q "${s}" 2>/dev/null || true)"
      if [[ -n "${CID}" ]]; then
        USER_VAL="$(docker inspect "${CID}" --format '{{.Config.User}}')"
        CAP_DROP="$(docker inspect "${CID}" --format '{{json .HostConfig.CapDrop}}')"
        PORTS_VAL="$(docker inspect "${CID}" --format '{{json .NetworkSettings.Ports}}')"
        NETS_VAL="$(docker inspect "${CID}" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}')"
        echo "service=${s} user=${USER_VAL:-root} cap_drop=${CAP_DROP} nets=[${NETS_VAL}] ports=${PORTS_VAL}"
      fi
    done
  } | tee "${OUT_DIR}/docker-segmentation-after.txt"
else
  echo "[SKIP] docker not installed."
fi
