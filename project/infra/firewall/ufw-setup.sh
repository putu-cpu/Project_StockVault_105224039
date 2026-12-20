#!/usr/bin/env bash
set -euo pipefail

# StokVault sec-0.3 Host Firewall & Segmentation Script (UFW + DOCKER-USER)
# Usage: sudo ADMIN_CIDR="192.168.1.0/24" bash project/infra/firewall/ufw-setup.sh
# Default: dry-run mode unless APPLY=1 is passed.

ADMIN_CIDR="${ADMIN_CIDR:-10.0.0.0/8}"
APPLY="${APPLY:-0}"

run_cmd() {
  if [[ "${APPLY}" == "1" ]]; then
    echo "[EXEC] $*"
    "$@"
  else
    echo "[DRY-RUN] $*"
  fi
}

echo "=== StokVault Firewall Hardening (APPLY=${APPLY}, ADMIN_CIDR=${ADMIN_CIDR}) ==="

# 1. Default deny incoming, allow outgoing
run_cmd ufw default deny incoming
run_cmd ufw default allow outgoing
run_cmd ufw default deny routed

# 2. SSH restricted & rate-limited (key-only enforced via sshd_config)
run_cmd ufw limit from "${ADMIN_CIDR}" to any port 22 proto tcp comment "StokVault SSH admin only"

# 3. Public web entrypoints (reverse proxy ONLY)
run_cmd ufw allow 80/tcp comment "HTTP -> HTTPS redirect only"
run_cmd ufw allow 443/tcp comment "HTTPS TLS 1.2/1.3 reverse proxy"

# 4. Explicitly deny internal services at host firewall layer
run_cmd ufw deny 3000/tcp comment "Block direct access to Next.js app"
run_cmd ufw deny 5432/tcp comment "Block direct access to PostgreSQL"
run_cmd ufw deny 5514/tcp comment "Block external access to centralized syslog"

# 5. Logging enabled for detection & incident response
run_cmd ufw logging medium

# 6. Enable UFW
run_cmd ufw --force enable

# 7. Defense-in-depth for Docker forwarded traffic (DOCKER-USER chain)
# Ensures container ports 3000/5432/5514 cannot be reached via external NIC even if misconfigured.
EXT_IF="${EXT_IF:-$(ip route show default 2>/dev/null | awk '{print $5; exit}')}"
if [[ -n "${EXT_IF}" ]]; then
  run_cmd iptables -N DOCKER-USER 2>/dev/null || true
  run_cmd iptables -C DOCKER-USER -i "${EXT_IF}" -p tcp --dport 3000 -j DROP 2>/dev/null || \
    run_cmd iptables -I DOCKER-USER -i "${EXT_IF}" -p tcp --dport 3000 -j DROP
  run_cmd iptables -C DOCKER-USER -i "${EXT_IF}" -p tcp --dport 5432 -j DROP 2>/dev/null || \
    run_cmd iptables -I DOCKER-USER -i "${EXT_IF}" -p tcp --dport 5432 -j DROP
  run_cmd iptables -C DOCKER-USER -i "${EXT_IF}" -p tcp --dport 5514 -j DROP 2>/dev/null || \
    run_cmd iptables -I DOCKER-USER -i "${EXT_IF}" -p tcp --dport 5514 -j DROP
fi

echo "=== Verification ==="
if [[ "${APPLY}" == "1" ]]; then
  ufw status verbose
  echo "--- Listening TCP/UDP sockets ---"
  ss -tulpn
else
  echo "Run with: sudo APPLY=1 ADMIN_CIDR='<your-laptop-ip>/32' bash $0"
fi
