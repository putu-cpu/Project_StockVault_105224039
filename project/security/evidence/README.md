# Evidence Directory (`sec-0.3`)

Direktori ini menyimpan **output mentah** hasil eksekusi pengujian keamanan `sec-0.3` di mesin target (WSL/VM Linux + Docker + laptop pemindai). Jangan memalsukan atau menyunting angka mentah di berkas bukti.

| Berkas Bukti | Sumber Perintah | Status Saat Ini |
| :--- | :--- | :--- |
| `tls-check-after.txt` | `ENV_FILE=project/.env.docker TARGET_HOST=127.0.0.1 bash project/scripts/security/verify-network-tls-secrets.sh` | **PASS** (SSLv3/TLS1.0/TLS1.1 `REJECTED`, TLS1.2/TLS1.3 `ACCEPTED`, header HSTS/CSP/XFO/nosniff/X-Request-ID aktif) |
| `docker-segmentation-after.txt` | `verify-network-tls-secrets.sh` (`docker inspect`) | **PASS** (`app` user `nextjs`, `cap_drop=["ALL"]`, `3000`/`5432`/`5514` `ports: null`, hanya `80`/`443` pada `proxy`) |
| `chrony-check.txt` | `bash project/infra/logging/chrony-check.sh` | **PASS** (`System clock synchronized: yes`, `chronyd` Stratum 3, offset `0.080s`, 4 container UTC selaras) |
| `backup-restore-latest.txt` | `bash project/scripts/security/backup-restore-test.sh` (via `stokvault-db`) | **PASS** (backup terenkripsi `37,696 B` dalam `766 ms`, decrypt+SHA-256+restore+parity 13 tabel dalam **`1,967 ms`**, RTO `1.967s <= 900s`) |
| `central-logs-demo.jsonl` | Nginx `proxy-access.jsonl` (gitignored) | **TERKUMPUL** (26 event NDJSON UTC dari `trigger-detections.sh`) |
| `alerts-baseline.json` / `alerts-tuned.json` | `python3 project/scripts/security/evaluate-alerts.py --mode baseline/tuned` (gitignored) | **PASS** (baseline: 7 alert termasuk 2 FP `"select"`/`"union"` & melewatkan `DET-03` 401; tuned: **6 TP alert, 0 FP** — `DET-01`: 1, `DET-03`: 1, `DET-04`: 4) |
| `nmap-after.txt` | `nmap -Pn -sT -p 22,80,443,3000,5432,5514 127.0.0.1` (WSL Docker target) | **PASS** (hanya `80/tcp` & `443/tcp` `open`; `22`, `3000`, `5432`, `5514` **`closed`**) |
| `gitleaks-summary.txt` | `gitleaks detect --source . --config project/.gitleaks.toml --log-opts="--all" --redact` | **PASS (`no leaks found`, exit 0)** — 70 commit / 74.62 MB dipindai setelah `git-filter-repo` menghapus `cookie-*.txt` & `body.json` (allowlist hanya placeholder build & 2 dummy fixture `crypto.test.ts`) |

> Berkas bukti Checkpoint sebelumnya (`lynis-before.txt`, `lynis-after.txt`, `image-scan-before.txt`, `image-scan-after.txt`, `sbom.cdx.json`) tetap berada di `project/security/`.
