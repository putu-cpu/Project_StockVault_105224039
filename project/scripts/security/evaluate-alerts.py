#!/usr/bin/env python3
"""
StokVault sec-0.3 Security Alert Evaluator (stdlib-only Python 3).

Reads NDJSON centralized logs (Nginx proxy-access.jsonl + app security-logger + syslog),
evaluates rules DET-01..DET-05 in either `baseline` or `tuned` mode, and writes
a structured alert JSON report for triage and false-positive comparison.

Usage:
  python3 project/scripts/security/evaluate-alerts.py \
    --input project/security/evidence/central-logs-demo.jsonl \
    --mode tuned \
    --output project/security/evidence/alerts-tuned.json
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def parse_iso(ts: str) -> datetime:
    if ts.endswith("Z"):
        ts = ts[:-1] + "+00:00"
    dt = datetime.fromisoformat(ts)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def load_events(paths: list[Path]) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    for path in paths:
        if not path.exists():
            print(f"[WARN] Log file not found: {path}", file=sys.stderr)
            continue
        for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            if "timestamp" not in obj:
                continue
            try:
                obj["_dt"] = parse_iso(str(obj["timestamp"]))
            except ValueError:
                continue
            events.append(obj)
    events.sort(key=lambda e: e["_dt"])
    return events


def sliding_window_alerts(
    events: list[dict[str, Any]],
    *,
    rule_id: str,
    rule_name: str,
    severity: str,
    threshold: int,
    window_sec: int,
    distinct_key: str | None = None,
) -> list[dict[str, Any]]:
    buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    alerts: list[dict[str, Any]] = []
    emitted_keys: set[tuple[str, str]] = set()

    for ev in events:
        actor = str(ev.get("src_ip") or ev.get("actor_id") or "unknown")
        bucket = buckets[actor]
        bucket.append(ev)
        cutoff = ev["_dt"].timestamp() - window_sec
        bucket[:] = [x for x in bucket if x["_dt"].timestamp() >= cutoff]

        if distinct_key:
            distinct_vals = {str(x.get(distinct_key, "")) for x in bucket}
            triggered = len(distinct_vals) >= threshold
        else:
            triggered = len(bucket) >= threshold

        minute_slot = ev["_dt"].strftime("%Y-%m-%dT%H:%M")
        dedupe = (actor, minute_slot)
        if triggered and dedupe not in emitted_keys:
            emitted_keys.add(dedupe)
            alerts.append(
                {
                    "rule_id": rule_id,
                    "rule_name": rule_name,
                    "severity": severity,
                    "detected_at": ev["timestamp"],
                    "src_ip": actor,
                    "match_count": len(bucket),
                    "distinct_targets": (
                        sorted({str(x.get(distinct_key, "")) for x in bucket})
                        if distinct_key
                        else None
                    ),
                    "sample_request_ids": [
                        str(x.get("request_id")) for x in bucket[-5:] if x.get("request_id")
                    ],
                    "sample_paths": sorted({str(x.get("path", "")) for x in bucket}),
                    "label_hint": ev.get("synthetic_label"),
                }
            )
    return alerts


def evaluate(events: list[dict[str, Any]], mode: str) -> list[dict[str, Any]]:
    alerts: list[dict[str, Any]] = []

    # DET-01: Brute-force / Credential stuffing
    det01_prefix = "/api/auth/" if mode == "baseline" else "/api/auth/sign-in"
    det01_thresh = 2 if mode == "baseline" else 5
    det01_win = 120 if mode == "baseline" else 60
    det01_ev = [
        e
        for e in events
        if str(e.get("path", "")).startswith(det01_prefix)
        and (mode == "baseline" or not str(e.get("path", "")).startswith("/api/auth/get-session"))
        and (e.get("status") in (401, 429) or e.get("event_type") == "auth_login_failed")
    ]
    alerts.extend(
        sliding_window_alerts(
            det01_ev,
            rule_id="DET-01",
            rule_name="Brute-Force / Credential Stuffing on Auth Endpoint",
            severity="HIGH",
            threshold=det01_thresh,
            window_sec=det01_win,
        )
    )

    # DET-02: Privilege escalation / RBAC 403 probing
    det02_prefixes = ("/api/v1/pengguna", "/api/v1/products", "/api/v1/items")
    det02_thresh = 1 if mode == "baseline" else 3
    det02_ev = [
        e
        for e in events
        if any(str(e.get("path", "")).startswith(p) for p in det02_prefixes)
        and (e.get("status") == 403 or e.get("event_type") == "rbac_access_denied")
        and (mode == "baseline" or str(e.get("method", "")).upper() != "OPTIONS")
    ]
    alerts.extend(
        sliding_window_alerts(
            det02_ev,
            rule_id="DET-02",
            rule_name="Privilege Escalation / Unauthorized RBAC Probe",
            severity="HIGH",
            threshold=det02_thresh,
            window_sec=120,
        )
    )

    # DET-03: IDOR / Object enumeration sweep
    if mode == "baseline":
        det03_ev = [e for e in events if e.get("status") == 404]
        alerts.extend(
            sliding_window_alerts(
                det03_ev,
                rule_id="DET-03",
                rule_name="IDOR / Object Enumeration Sweep",
                severity="MEDIUM",
                threshold=3,
                window_sec=60,
                distinct_key=None,
            )
        )
    else:
        excludes = ("/favicon.ico", "/robots.txt", "/_next/", "/api/health")
        det03_ev = [
            e
            for e in events
            if (
                str(e.get("path", "")).startswith("/api/v1/items/")
                or str(e.get("path", "")).startswith("/api/v1/products/")
            )
            and not any(str(e.get("path", "")).startswith(x) for x in excludes)
            and (
                e.get("status") in (401, 404)
                or e.get("event_type") in ("idor_object_not_found", "auth_session_denied")
            )
        ]
        alerts.extend(
            sliding_window_alerts(
                det03_ev,
                rule_id="DET-03",
                rule_name="IDOR / Object Enumeration Sweep",
                severity="MEDIUM",
                threshold=4,
                window_sec=60,
                distinct_key="path",
            )
        )

    # DET-04: Injection / Path traversal / Scanner probe
    if mode == "baseline":
        patterns = ("../", "%2e%2e", "union", "select", "<script", "/.env", "wp-login", "sqlmap", "nikto", "nmap")
        exclude_uas: tuple[str, ...] = ()
    else:
        patterns = (
            "../",
            "%2e%2e",
            "union%20select",
            "union+select",
            "union select",
            "<script",
            "%3cscript",
            "/.env",
            "/.git",
            "wp-login.php",
            "sqlmap",
            "nikto",
            "nmap scripting",
        )
        exclude_uas = ("stokvault-healthmonitor/1.0",)

    for e in events:
        ua = str(e.get("user_agent", "")).lower()
        if any(ex in ua for ex in exclude_uas):
            continue
        blob = f"{e.get('path', '')} {e.get('query', '')} {e.get('user_agent', '')}".lower()
        matched = [p for p in patterns if p in blob]
        if matched:
            alerts.append(
                {
                    "rule_id": "DET-04",
                    "rule_name": "Injection, Path Traversal, or Recon Scanner Probe",
                    "severity": "HIGH",
                    "detected_at": e["timestamp"],
                    "src_ip": str(e.get("src_ip", "unknown")),
                    "match_count": 1,
                    "matched_patterns": matched,
                    "sample_request_ids": [str(e["request_id"])] if e.get("request_id") else [],
                    "sample_paths": [str(e.get("path", ""))],
                    "label_hint": e.get("synthetic_label"),
                }
            )

    # DET-05: Cryptographic tampering / revoked vault key
    crypto_types = {"signature_verification_failed", "vault_key_revoked", "vault_access_denied"}
    for e in events:
        if e.get("event_type") in crypto_types:
            alerts.append(
                {
                    "rule_id": "DET-05",
                    "rule_name": "Cryptographic Integrity Failure or Revoked Vault Key Use",
                    "severity": "CRITICAL",
                    "detected_at": e["timestamp"],
                    "src_ip": str(e.get("src_ip", "unknown")),
                    "match_count": 1,
                    "event_type": e.get("event_type"),
                    "sample_request_ids": [str(e["request_id"])] if e.get("request_id") else [],
                    "sample_paths": [str(e.get("path", ""))],
                    "label_hint": e.get("synthetic_label"),
                }
            )

    return alerts


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate StokVault security alerts.")
    parser.add_argument("--input", nargs="+", required=True, help="One or more NDJSON log files")
    parser.add_argument("--mode", choices=("baseline", "tuned"), default="tuned")
    parser.add_argument("--output", help="Optional JSON output path")
    args = parser.parse_args()

    events = load_events([Path(p) for p in args.input])
    alerts = evaluate(events, args.mode)

    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "mode": args.mode,
        "events_scanned": len(events),
        "alerts_total": len(alerts),
        "by_rule": {},
        "alerts": alerts,
    }
    counts: dict[str, int] = defaultdict(int)
    for a in alerts:
        counts[a["rule_id"]] += 1
    report["by_rule"] = dict(sorted(counts.items()))

    text = json.dumps(report, indent=2)
    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(text + "\n", encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
