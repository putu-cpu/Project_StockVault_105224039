#!/usr/bin/env bash
set -euo pipefail

# StokVault sec-0.3 Encrypted Backup & Timed Restore Drill
# Runs pg_dump -> SHA-256 -> AES-256-CBC (PBKDF2) encryption -> restore into
# isolated verification database -> row-count parity check -> timing report.
#
# Usage:
#   BACKUP_PASSPHRASE='strong-demo-passphrase' \
#   bash project/scripts/security/backup-restore-test.sh

DB_CONTAINER="${DB_CONTAINER:-stokvault-db}"
DB_USER="${POSTGRES_USER:-postgres}"
SOURCE_DB="${POSTGRES_DB:-stokvault}"
RESTORE_DB="${RESTORE_DB:-stokvault_restore_test}"
BACKUP_DIR="${BACKUP_DIR:-project/backups}"
EVIDENCE_FILE="${EVIDENCE_FILE:-project/security/evidence/backup-restore-latest.txt}"
STAMP="$(date -u '+%Y%m%dT%H%M%SZ')"
RAW_DUMP="${BACKUP_DIR}/${SOURCE_DB}-${STAMP}.dump"
ENC_DUMP="${RAW_DUMP}.enc"
DEC_DUMP="${BACKUP_DIR}/${SOURCE_DB}-${STAMP}.restore.dump"
SHA_FILE="${RAW_DUMP}.sha256"
RTO_TARGET_SEC=900   # 15 minutes (P1 target)
RPO_TARGET_SEC=300   # 5 minutes

if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "[ERROR] Set BACKUP_PASSPHRASE env var before running (never hardcode secrets)." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}" "$(dirname "${EVIDENCE_FILE}")"
chmod 700 "${BACKUP_DIR}"

cleanup() {
  rm -f "${RAW_DUMP}" "${DEC_DUMP}"
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -c \
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${RESTORE_DB}' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -c \
    "DROP DATABASE IF EXISTS \"${RESTORE_DB}\";" >/dev/null 2>&1 || true
}
trap cleanup EXIT

ms_now() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import time; print(int(time.time() * 1000))'
  else
    echo "$(( $(date -u +%s) * 1000 ))"
  fi
}

{
  echo "=== StokVault Backup & Restore Drill (sec-0.3) ==="
  echo "Timestamp (UTC): $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo "Source DB      : ${SOURCE_DB} (container: ${DB_CONTAINER})"
  echo "Restore Test DB: ${RESTORE_DB}"
  echo "RTO Target     : ${RTO_TARGET_SEC}s (15 min) | RPO Target: ${RPO_TARGET_SEC}s (5 min)"
  echo ""

  # 1. Source row counts
  echo "[1/5] Source table row counts:"
  SRC_COUNTS="$(docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${SOURCE_DB}" -Atc \
    "SELECT table_name || '=' || (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name;")"
  echo "${SRC_COUNTS}"
  echo ""

  # 2. Backup + SHA-256 + AES-256 encryption at rest
  T_BKP_START="$(ms_now)"
  docker exec "${DB_CONTAINER}" pg_dump -U "${DB_USER}" -d "${SOURCE_DB}" -Fc --no-owner --no-acl > "${RAW_DUMP}"
  sha256sum "${RAW_DUMP}" > "${SHA_FILE}"
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
    -in "${RAW_DUMP}" -out "${ENC_DUMP}" -pass env:BACKUP_PASSPHRASE
  chmod 600 "${ENC_DUMP}" "${SHA_FILE}"
  rm -f "${RAW_DUMP}"
  T_BKP_END="$(ms_now)"
  BKP_MS=$((T_BKP_END - T_BKP_START))
  ENC_SIZE="$(wc -c < "${ENC_DUMP}" | tr -d ' ')"

  echo "[2/5] Encrypted backup completed:"
  echo "  Artifact     : ${ENC_DUMP} (${ENC_SIZE} bytes)"
  echo "  Cipher       : AES-256-CBC + PBKDF2-HMAC-SHA256 (200,000 iterations)"
  echo "  SHA-256 (raw): $(awk '{print $1}' "${SHA_FILE}")"
  echo "  Duration     : ${BKP_MS} ms"
  echo ""

  # 3. Decrypt & verify integrity checksum before restore
  T_RST_START="$(ms_now)"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
    -in "${ENC_DUMP}" -out "${DEC_DUMP}" -pass env:BACKUP_PASSPHRASE
  EXPECTED_HASH="$(awk '{print $1}' "${SHA_FILE}")"
  ACTUAL_HASH="$(sha256sum "${DEC_DUMP}" | awk '{print $1}')"
  if [[ "${EXPECTED_HASH}" != "${ACTUAL_HASH}" ]]; then
    echo "[FAIL] SHA-256 mismatch! Expected=${EXPECTED_HASH} Actual=${ACTUAL_HASH}" >&2
    exit 2
  fi
  echo "[3/5] Decrypt & SHA-256 integrity check: PASS"

  # 4. Restore into isolated verification database
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -c "DROP DATABASE IF EXISTS \"${RESTORE_DB}\";" >/dev/null
  docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d postgres -c "CREATE DATABASE \"${RESTORE_DB}\";" >/dev/null
  docker exec -i "${DB_CONTAINER}" pg_restore -U "${DB_USER}" -d "${RESTORE_DB}" --no-owner --no-acl < "${DEC_DUMP}"
  T_RST_END="$(ms_now)"
  RST_MS=$((T_RST_END - T_RST_START))

  echo "[4/5] Restore completed in ${RST_MS} ms"
  echo ""

  # 5. Verify row-count parity
  RST_COUNTS="$(docker exec "${DB_CONTAINER}" psql -U "${DB_USER}" -d "${RESTORE_DB}" -Atc \
    "SELECT table_name || '=' || (xpath('/row/cnt/text()', query_to_xml(format('SELECT count(*) AS cnt FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name;")"
  echo "[5/5] Restored table row counts:"
  echo "${RST_COUNTS}"
  echo ""

  if [[ "${SRC_COUNTS}" == "${RST_COUNTS}" ]]; then
    echo "PARITY CHECK : PASS (all table counts match)"
  else
    echo "PARITY CHECK : FAIL (mismatch detected)" >&2
    exit 3
  fi

  RST_SEC="$(awk "BEGIN {printf \"%.3f\", ${RST_MS}/1000}")"
  BKP_SEC="$(awk "BEGIN {printf \"%.3f\", ${BKP_MS}/1000}")"
  echo "TIMING SUMMARY: backup=${BKP_SEC}s (${BKP_MS}ms), restore+verify=${RST_SEC}s (${RST_MS}ms)"
  if (( RST_MS <= RTO_TARGET_SEC * 1000 )); then
    echo "RTO STATUS    : PASS (${RST_SEC}s <= ${RTO_TARGET_SEC}s)"
  else
    echo "RTO STATUS    : FAIL (${RST_SEC}s > ${RTO_TARGET_SEC}s)" >&2
    exit 4
  fi
} | tee "${EVIDENCE_FILE}"
