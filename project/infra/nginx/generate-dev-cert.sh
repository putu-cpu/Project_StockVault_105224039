#!/usr/bin/env bash
set -euo pipefail

# Generate a self-signed TLS certificate for local/demo HTTPS termination.
# Output directory is gitignored via *.pem / infra/nginx/certs/.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERT_DIR="${1:-${SCRIPT_DIR}/certs}"
DOMAIN="${DOMAIN:-localhost}"

mkdir -p "${CERT_DIR}"
chmod 700 "${CERT_DIR}"

if [[ -f "${CERT_DIR}/server.crt" && -f "${CERT_DIR}/server.key" && "${FORCE:-0}" != "1" ]]; then
  echo "[OK] Certificates already exist in ${CERT_DIR}. Set FORCE=1 to regenerate."
  exit 0
fi

openssl req -x509 -nodes -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -days 30 \
  -keyout "${CERT_DIR}/server.key" \
  -out "${CERT_DIR}/server.crt" \
  -subj "/CN=${DOMAIN}/O=StokVault Demo/C=ID" \
  -addext "subjectAltName=DNS:${DOMAIN},DNS:stokvault.local,IP:127.0.0.1"

chmod 600 "${CERT_DIR}/server.key"
chmod 644 "${CERT_DIR}/server.crt"

echo "[OK] Generated EC P-256 TLS cert for ${DOMAIN} in ${CERT_DIR}"
openssl x509 -in "${CERT_DIR}/server.crt" -noout -subject -dates -ext subjectAltName
