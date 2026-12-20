#!/usr/bin/env bash
set -euo pipefail

# StokVault sec-0.3 Safe Attack Trigger Script (Demo Part B)
# Reproducibly triggers 3+ security detection scenarios against YOUR OWN local instance,
# plus 1 benign noise sequence to demonstrate False Positive tuning.
#
# Usage:
#   BASE_URL="https://localhost" bash project/scripts/security/trigger-detections.sh
#   # Optional: pass a non-admin session cookie for DET-02 (RBAC 403 probing)
#   BUYER_COOKIE="better-auth.session_token=..." BASE_URL="https://localhost" bash project/scripts/security/trigger-detections.sh

BASE_URL="${BASE_URL:-https://localhost}"
CURL_OPTS=(-sk -o /dev/null -w "%{http_code}")

echo "=== StokVault Detection Demo Trigger (${BASE_URL}) ==="
echo "UTC Start: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo ""

# Scenario 1 (DET-01): Brute-force / credential stuffing (6 rapid failed sign-ins)
echo "[DET-01] Triggering 6 failed login attempts on /api/auth/sign-in/email ..."
for i in 1 2 3 4 5 6; do
  CODE="$(curl "${CURL_OPTS[@]}" -X POST "${BASE_URL}/api/auth/sign-in/email" \
    -H "Content-Type: application/json" \
    -H "User-Agent: StokVault-Demo-BruteForce/1.0" \
    -d "{\"email\":\"demo-target@contoh.test\",\"password\":\"WrongPass-${i}!\"}")"
  echo "  attempt ${i}: HTTP ${CODE}"
done

# Scenario 2 (DET-03): IDOR / Object enumeration sweep (5 distinct fake item IDs)
echo ""
echo "[DET-03] Triggering 5 distinct resource-ID probes on /api/v1/items/<id> ..."
for id in cdemo00000000000000000001 cdemo00000000000000000002 cdemo00000000000000000003 cdemo00000000000000000004 cdemo00000000000000000005; do
  if [[ -n "${BUYER_COOKIE:-}" ]]; then
    CODE="$(curl "${CURL_OPTS[@]}" -H "Cookie: ${BUYER_COOKIE}" "${BASE_URL}/api/v1/items/${id}")"
  else
    CODE="$(curl "${CURL_OPTS[@]}" "${BASE_URL}/api/v1/items/${id}")"
  fi
  echo "  probe ${id}: HTTP ${CODE}"
done

# Scenario 3 (DET-04): Injection / path traversal / scanner probe
echo ""
echo "[DET-04] Triggering traversal, SQLi pattern, and dotfile probes ..."
for req in \
  "/.env" \
  "/api/v1/products?q=union%20select%201,2,3" \
  "/api/v1/products?q=../../etc/passwd" \
  "/wp-login.php"; do
  CODE="$(curl "${CURL_OPTS[@]}" -H "User-Agent: nikto/2.5-demo" "${BASE_URL}${req}")"
  echo "  probe ${req}: HTTP ${CODE}"
done

# Optional Scenario 4 (DET-02): RBAC 403 probe (requires non-admin buyer cookie)
if [[ -n "${BUYER_COOKIE:-}" ]]; then
  echo ""
  echo "[DET-02] Triggering 3 unauthorized admin endpoint calls with buyer cookie ..."
  for i in 1 2 3; do
    CODE="$(curl "${CURL_OPTS[@]}" -H "Cookie: ${BUYER_COOKIE}" "${BASE_URL}/api/v1/pengguna")"
    echo "  rbac probe ${i}: HTTP ${CODE}"
  done
else
  echo ""
  echo "[DET-02] Skipped live 403 trigger (set BUYER_COOKIE to run with a non-admin session)."
fi

# Benign noise (used to contrast baseline vs tuned false positives)
echo ""
echo "[BENIGN NOISE] Generating legitimate traffic that triggers BASELINE false positives ..."
for req in "/api/v1/products?q=cotton%20select" "/api/v1/products?q=union%20towel" "/favicon.ico" "/favicon.ico" "/favicon.ico"; do
  CODE="$(curl "${CURL_OPTS[@]}" -H "User-Agent: Mozilla/5.0 Demo" "${BASE_URL}${req}")"
  echo "  benign ${req}: HTTP ${CODE}"
done

echo ""
echo "UTC End: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo "Next: collect logs and compare:"
echo "  docker exec stokvault-proxy cat /var/log/nginx/proxy-access.jsonl > project/security/evidence/central-logs-demo.jsonl"
echo "  python3 project/scripts/security/evaluate-alerts.py --input project/security/evidence/central-logs-demo.jsonl --mode baseline --output project/security/evidence/alerts-baseline.json"
echo "  python3 project/scripts/security/evaluate-alerts.py --input project/security/evidence/central-logs-demo.jsonl --mode tuned    --output project/security/evidence/alerts-tuned.json"
