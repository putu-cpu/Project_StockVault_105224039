# Analisis Peringatan (*Alert Triage*) & Penyetelan Aturan — StokVault (`sec-0.3`)

Dokumen ini memenuhi kriteria **Bagian B — Analisis Peringatan (10 poin, C4)**: memilah peringatan menjadi **True Positive (TP)** dan **False Positive (FP)** berdasarkan bukti log terstruktur, serta mendokumentasikan penyetelan aturan (*rule tuning*) sebelum dan sesudah.

---

## 1. Sumber Log Terpusat & Sinkronisasi Waktu

| Komponen | Lokasi / Driver | Format & Zona Waktu | Verifikasi Sinkronisasi |
| :--- | :--- | :--- | :--- |
| **Reverse Proxy (Nginx)** | `/var/log/central/proxy-access.jsonl` (volume `central_logs`) | NDJSON (`$time_iso8601`, UTC) | `infra/logging/chrony-check.sh` |
| **Aplikasi Next.js** | `stdout/stderr` JSON via `lib/security-logger.ts` (`TZ=UTC`) | NDJSON (`new Date().toISOString()`, UTC) | `infra/logging/chrony-check.sh` |
| **PostgreSQL 17** | `log_timezone=UTC`, `log_connections=on`, `log_disconnections=on`, `log_statement=ddl` | `%m [%p] %u@%d %h` (UTC) | `infra/logging/chrony-check.sh` |
| **Host / Syslog Collector** | Container `stokvault-syslog` (`tcp://127.0.0.1:5514`) | RFC 5424 `rfc3339` JSON (`syslog-central.jsonl`) | `chronyd` (terkonfirmasi aktif di `lynis-after.txt`) |

---

## 2. Kriteria Pemilahan True Positive vs False Positive

| Klasifikasi | Kriteria Bukti Log | Tindakan Analis |
| :--- | :--- | :--- |
| **True Positive (TP)** | Pola sesuai perilaku serangan nyata (mis. ≥ 5 `POST /api/auth/sign-in/email` HTTP `401` dalam 60 dtk, ≥ 4 ID berbeda `404` pada `/api/v1/items/*`, payload `union select`/`../` + UA scanner, `signature_verification_failed`/`vault_key_revoked`). | Eskalasi ke **Playbook Incident Response** sesuai severity (P1/P2/P3). |
| **False Positive (FP)** | Dipicu trafik sah/normal (mis. pengguna belum login memanggil `/api/auth/get-session`, aset statis `/favicon.ico` `404`, pencarian produk mengandung kata umum `"select"`/`"union"`, atau `User-Agent` health monitor internal). | Dokumentasikan bukti log, **jangan** blokir IP sah, lakukan **penyetelan aturan** (*tuning*) dengan menjaga deteksi TP tetap utuh. |
| **Benign True Positive (BTP)** | Aktivitas pengujian terotorisasi (mis. `trigger-detections.sh` saat demo/drill). | Tetap diverifikasi menggunakan `request_id` dan waktu jadwal drill; diberi catatan `demo/drill`. |

---

## 3. Penyetelan Aturan (*Rule Tuning*): `baseline` → `tuned`

Seluruh definisi aturan disimpan di `project/security/detection-rules.yaml` dan dievaluasi secara deterministik oleh `project/scripts/security/evaluate-alerts.py`.

| Rule ID | Ancaman (MITRE / OWASP) | Mode `baseline` (Terlalu Bising) | Mode `tuned` (Disetel) | Contoh Pemicu FP yang Dieliminasi | Dampak Presisi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DET-01** | Brute-force auth (`T1110` / `A07:2025`) | `path_prefix: /api/auth/`, `status: 401/429`, **threshold 2 / 120 dtk** | `path_prefix: /api/auth/sign-in`, exclude `/api/auth/get-session`, **threshold 5 / 60 dtk** | Cek sesi tamu (`get-session`) & salah ketik sandi 2× oleh user normal | Menurunkan FP tanpa melewatkan *credential stuffing* (≥5×/mnt) |
| **DET-02** | RBAC / Privilege escalation (`T1548` / `A01:2025`) | `status: 403`, **threshold 1 / 120 dtk**, semua method | `status: 403`, exclude `OPTIONS`, **threshold 3 / 120 dtk** | 1× klik tautan admin lama / *bookmark* basi oleh staf hotel | Memfokuskan alert pada *probing* berulang |
| **DET-03** | IDOR / Object enumeration (`T1087` / `A01:2025`) | **Semua path** `status: 404`, threshold 3 / 60 dtk | Hanya `/api/v1/items/` & `/api/v1/products/`, exclude aset statis, **≥ 4 path berbeda / 60 dtk** | 3× `GET /favicon.ico` `404` atau refresh berulang 1 halaman terhapus | Mengeliminasi noise aset browser; tetap menangkap *sweep* IDOR |
| **DET-04** | Injection / Traversal / Scanner (`T1190`, `T1595` / `A05:2025`) | Kata tunggal `"union"`, `"select"`, tanpa pengecualian UA | Pola sintaks eksploit (`union select`, `union%20select`, `../`, `/.env`, `/.git`, `nikto`, `sqlmap`), exclude `StokVault-HealthMonitor/1.0` | Kueri katalog sah seperti `q=cotton select` atau `q=union towel` | Menghapus FP pencarian produk Indonesia/Inggris |
| **DET-05** | Tampering Ed25519 / Kunci Vault `REVOKED` (`T1565` / `A04:2025`) | Threshold 1 / 300 dtk | **Tidak dilonggarkan** (tetap threshold 1 / 300 dtk) | Tidak ada (toleransi nol untuk anomali kriptografi) | Menjaga *recall* 100% pada integritas ledger |

---

## 4. Bukti Triage Hasil Uji Live (`trigger-detections.sh`, `2026-12-20T09:17:30Z`–`09:17:32Z`)

> **Status Bukti Live:** **TERVERIFIKASI LIVE** di WSL Ubuntu terhadap `https://localhost` (`26` event NDJSON UTC dari `stokvault-proxy` `/var/log/nginx/proxy-access.jsonl`).
> - **Mode `baseline`:** **7 alert** (`DET-01`: 1, `DET-04`: 6) — menghasilkan **2 False Positive** (`"select"`, `"union"`) dan **melewatkan** `DET-03` unauthenticated IDOR sweep (`HTTP 401`).
> - **Mode `tuned`:** **6 alert** (`DET-01`: 1, `DET-03`: 1, `DET-04`: 4) — **0 False Positive**, seluruh 3 skenario serangan live terpicu (*real finding*: `DET-03` kemudian diperluas dari `[404]` menjadi `[401, 404]` agar menangkap sweep terautentikasi maupun tanpa sesi).

| # | Skenario | Rule ID | Pemicu | Hasil `baseline` | Hasil `tuned` | Klasifikasi | Bukti Log Kunci (Live) |
| :-: | :--- | :---: | :--- | :---: | :---: | :---: | :--- |
| 1 | 6× `POST /api/auth/sign-in/email` gagal | `DET-01` | `trigger-detections.sh` | Trigger (`match=2`) | **Trigger (`match=5`)** | **TP (BTP Demo)** | `src_ip=172.18.0.1`, `2026-12-20T09:17:31+00:00`, attempt 1–3 `HTTP 401`, attempt 4–6 `HTTP 429` (`b85bf663...`, `a5309d7c...`) |
| 2 | 5× `GET /api/v1/items/cdemo000...01..05` | `DET-03` | `trigger-detections.sh` | Missed (401 di luar aturan `[404]`) | **Trigger (`match=4`)** | **TP (BTP Demo)** | `distinct_targets=4` (`cdemo...01`–`04`), `HTTP 401`, `f8b5793b...`, `e605eb0d...` |
| 3 | `/.env`, `?q=union%20select%201,2,3`, `../../etc/passwd`, `/wp-login.php` (`nikto/2.5-demo`) | `DET-04` | `trigger-detections.sh` | Trigger (4) | **Trigger (4)** | **TP (BTP Demo)** | `2026-12-20T09:17:32+00:00`, `request_id`: `a378e4db...`, `7fc1aa50...`, `fc776bf4...`, `b2bfdc80...` |
| 4 | 3× `GET /api/v1/pengguna` dengan sesi `BUYER` | `DET-02` | `BUYER_COOKIE=...` *(opsional)* | — | — | **Teruji via Vitest** | `rbac_access_denied` (`HTTP 403`) terkonfirmasi di `tests/api/aksesitem.test.ts` & `pengguna.test.ts` |
| 5 | `GET /api/v1/products?q=cotton%20select` & `union%20towel` | `DET-04` | Benign noise | **Trigger (2 FP)** | **Suppressed** | **FP (Tuned Out)** | `request_id`: `6a96ecf9...` (`["select"]`), `fcff0e12...` (`["union"]`) |
| 6 | 3× `GET /favicon.ico` | `DET-03` | Benign noise | Suppressed (HTTP `200`) | **Suppressed** | **Benign** | Dikecualikan eksplisit di `exclude_paths` |
| 7 | Kegagalan verifikasi Ed25519 / kunci Vault `REVOKED` | `DET-05` | Uji Vitest (`bagian-a`/`bagian-b`) | Trigger | **Trigger** | **TP (CRITICAL)** | Dikonfirmasi 18/18 tes kripto lulus; integrasi runtime HTTP masuk `ACT-06` |

### Perintah Reproduksi Saat Demo
```bash
# 1. Picu 3+ skenario serangan + trafik normal (noise)
BASE_URL="https://localhost" bash project/scripts/security/trigger-detections.sh

# 2. Ambil log terpusat dari reverse proxy
docker exec stokvault-proxy cat /var/log/nginx/proxy-access.jsonl > project/security/evidence/central-logs-demo.jsonl

# 3. Bandingkan alert sebelum vs sesudah tuning
python3 project/scripts/security/evaluate-alerts.py \
  --input project/security/evidence/central-logs-demo.jsonl \
  --mode baseline --output project/security/evidence/alerts-baseline.json
python3 project/scripts/security/evaluate-alerts.py \
  --input project/security/evidence/central-logs-demo.jsonl \
  --mode tuned --output project/security/evidence/alerts-tuned.json
```
