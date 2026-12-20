# Ringkasan Pengumpulan & Panduan Demo — `sec-0.3` (Bagian A & B)

Dokumen ini memetakan seluruh berkas implementasi, konfigurasi, skrip, dan dokumentasi **StokVault (LockFaktur)** ke rubrik **Bagian A (50 poin)** dan **Bagian B (50 poin)**, lengkap dengan panduan demonstrasi dan draf teks daring pengumpulan.

---

## 1. Pemetaan Rubrik

### Bagian A — Kontrol Jaringan & Data (50 Poin)

| Kriteria | Poin | Berkas Utama | Ringkasan Pemenuhan |
| :--- | :---: | :--- | :--- |
| **Firewall, segmentasi, TLS, dan secrets** | 20 (C3) | `project/compose.yaml`, `project/Dockerfile`, `project/infra/nginx/nginx.conf`, `project/infra/nginx/generate-dev-cert.sh`, `project/infra/firewall/ufw-setup.sh`, `project/.gitleaks.toml`, `project/.gitignore`, `project/scripts/security/verify-network-tls-secrets.sh` | Segmentasi 3 jaringan (`edge`, `backend internal: true`, `logging internal: true`); port `3000` & `5432` tidak dipublikasikan ke host; `ufw` + `DOCKER-USER` DROP; Nginx hanya `TLSv1.2 TLSv1.3` + HSTS/CSP/rate-limit; konfigurasi `gitleaks` & `.gitignore` ketat. |
| **Perlindungan data, backup, dan pemulihan** | 10 (C3) | `project/security/data-classification.md`, `project/scripts/security/backup-restore-test.sh`, `project/src/utils/vault-crypto.ts`, `project/src/utils/key-manager.ts`, `project/src/utils/digital-signature.ts` | Klasifikasi 4 tingkat untuk seluruh tabel Prisma, kunci kriptografi, backup, dan log; skrip backup terenkripsi AES-256 + SHA-256 + uji restore terukur (ms/s) ke DB uji terisolasi `stokvault_restore_test`. |
| **Analisis hasil uji terhadap risiko prioritas** | 20 (C4) | `project/security/risk-comparison-sec-0.3.md`, `project/security/risk-register.md`, `project/security/lynis-before.txt`, `project/security/lynis-after.txt`, `project/security/image-scan-before.txt`, `project/security/image-scan-after.txt` | Perbandingan sebelum–sesudah (`sec-0.1` / CP1–CP4 → `sec-0.3`) mencakup risiko turun, risiko turun sebagian, risiko tersisa (*residual*), alasan teknis, dan bukti Trivy CRITICAL 73 → 1 serta Lynis 69. |

### Bagian B — Deteksi Serangan & Pemulihan Insiden (50 Poin)

| Kriteria | Poin | Berkas Utama | Ringkasan Pemenuhan |
| :--- | :---: | :--- | :--- |
| **Security logging dan aturan deteksi** | 15 (C3) | `project/infra/logging/Dockerfile`, `project/infra/logging/rsyslog.conf`, `project/infra/logging/chrony-check.sh`, `project/lib/security-logger.ts`, `project/security/detection-rules.yaml`, `project/scripts/security/evaluate-alerts.py`, `project/scripts/security/trigger-detections.sh`, `project/scripts/security/trigger-detections.ps1`, `project/src/app/api/health/route.ts` | Log terpusat NDJSON UTC (`proxy-access.jsonl`, `syslog-central.jsonl`, app `security-logger.ts`, PostgreSQL `log_timezone=UTC`), cek sinkronisasi NTP (`chronyd`), 5 aturan deteksi (`DET-01`–`DET-05`) siap dipicu ulang. |
| **Analisis peringatan (TP/FP & tuning)** | 10 (C4) | `project/security/alert-analysis.md`, `project/security/detection-rules.yaml`, `project/scripts/security/evaluate-alerts.py` | Pemilahan TP vs FP berdasarkan bukti log (`request_id`, `src_ip`, `status`, `user_agent`) dan perbandingan `baseline` → `tuned` yang menekan FP (`/favicon.ico`, `"cotton select"`, `"union towel"`, `get-session`). |
| **Playbook incident response** | 10 (C3) | `project/security/incident-response-playbook.md` | Peran & tanggung jawab, matriks severity + target RTO/RPO, diagram *decision point* (`mermaid`), runbook preservasi bukti, blokir IP, pencabutan sesi Better Auth, rotasi dan pencabutan kunci Ed25519 & Vault, serta restore DB. |
| **Simulasi insiden & evaluasi pascainsiden** | 15 (C5) | `project/security/incident-simulation-sec-0.3.md` | Simulasi `INC-2026-001` dari deteksi hingga pemulihan (`T+00:00`–`T+14:00`), evaluasi jujur ketercapaian RTO/RPO (termasuk temuan risiko RPO 5 menit tanpa WAL archiving), *5 Whys*, dan 6 rencana perbaikan konkret (`ACT-01`–`ACT-06`). |

---

## 2. Status Eksekusi & Daftar Periksa Final Sebelum Mengumpulkan

### ✅ Sudah Diverifikasi Live (WSL Ubuntu 26.04 + Windows Host)
- `git-filter-repo` membersihkan seluruh jejak `cookie-*.txt` dan `body.json` dari **semua branch & tag** (backup bundle aman di `/tmp/stokvault-backup-before-filter-*.bundle`).
- **`gitleaks detect --source . --config project/.gitleaks.toml --log-opts="--all" --redact`**: **`no leaks found` (exit 0, 70 commit / 74.62 MB dipindai)** ([gitleaks-summary.txt](file:///c:/Pemweb/haruka-project/Project_Pemweb/project/security/evidence/gitleaks-summary.txt)).
- **`nmap -Pn -sT -p 22,80,443,3000,5432,5514 127.0.0.1`** (target Docker WSL): hanya `80/tcp` & `443/tcp` `open`; **`22`, `3000`, `5432`, `5514` semuanya `closed`** ([nmap-after.txt](file:///c:/Pemweb/haruka-project/Project_Pemweb/project/security/evidence/nmap-after.txt)).
- `npm --prefix project run check` (`tsc --noEmit`): **exit code 0 (0 error)**.
- `npm --prefix project run test:run`: **13/13 file, 75/75 tes lulus** (log NDJSON keamanan UTC aktif).
- Stack Docker Compose (`project/compose.yaml` + `project/.env.docker` gitignored): **4 container berjalan** (`stokvault-app` healthy, `stokvault-db` healthy, `stokvault-proxy`, `stokvault-syslog`); `3000`/`5432`/`5514` **tanpa `ports:` host**.
- Bukti live tersimpan di `project/security/evidence/`:
  - `tls-check-after.txt`: `SSLv3`/`TLS 1.0`/`TLS 1.1` **REJECTED**, `TLS 1.2`/`TLS 1.3` **ACCEPTED**, header HSTS/CSP/XFO/nosniff/X-Request-ID aktif.
  - `docker-segmentation-after.txt`: `app` user `nextjs`, `cap_drop=["ALL"]`, `3000`/`5432`/`5514` `ports: null`.
  - `chrony-check.txt`: `System clock synchronized: yes`, `chronyd` Stratum 3, offset `0.080s`, 4 container UTC selaras.
  - `backup-restore-latest.txt`: backup terenkripsi AES-256 (`37,696 B`) **`766 ms`**, decrypt+SHA-256+restore+parity 13 tabel **`1,967 ms`**, RTO **`PASS` (`1.967s <= 900s`)**.
  - `trigger-detections.sh` + `evaluate-alerts.py`: `baseline` = **7 alert (2 FP, `DET-03` missed)** → `tuned` = **6 TP alert, 0 FP** (`DET-01`: 1 [401→429], `DET-03`: 1 [4 distinct IDs], `DET-04`: 4 [`/.env`, `union%20select`, `../`, `wp-login.php`]).

### ⏳ Langkah Push ke GitHub (Anda Jalankan Saat Siap)
Karena riwayat Git lokal telah dibersihkan dengan `git-filter-repo`, sinkronisasi ke GitHub memerlukan `--force`:
```bash
git push --force origin modul10
git push --force origin sec-0.3
# Opsional: sinkronkan branch/tag lain yang ikut difilter
git push --force --tags origin
```
*(Pastikan merotasi secret/sesi lama yang pernah sempat terunggah ke GitHub sebelumnya.)*

---

## 3. Alur Demonstrasi Bagian A & B (±5–6 Menit)

1. **Bagian A — Jaringan, TLS, Secrets (±2 menit):**
   - Tunjukkan `project/compose.yaml` (3 network, tanpa `ports:` pada `app`/`db`) dan `project/infra/nginx/nginx.conf` (`TLSv1.2 TLSv1.3`).
   - Tunjukkan output `nmap` dari laptop (3000 & 5432 tertutup), `tls-check-after.txt` (SSLv3/TLS1.0/1.1 `REJECTED`), dan `gitleaks` (bersih setelah filter-repo).
2. **Bagian A — Klasifikasi Data, Backup & Risiko (±1 menit):**
   - Tunjukkan `data-classification.md`, hasil `backup-restore-latest.txt` (durasi & paritas baris), dan tabel perbandingan sebelum–sesudah `risk-comparison-sec-0.3.md` (termasuk risiko yang turun & tersisa).
3. **Bagian B — Logging & Deteksi (±1,5 menit):**
   - Tunjukkan `chrony-check.sh` (UTC tersinkron) dan jalankan ulang `trigger-detections.sh` untuk memicu `DET-01`, `DET-03`, `DET-04` (plus `DET-02` bila ada `BUYER_COOKIE`).
   - Jalankan `evaluate-alerts.py` mode `baseline` vs `tuned` dan tunjukkan penekanan FP (`/favicon.ico`, `"cotton select"`, `"union towel"`).
4. **Bagian B — Playbook & Simulasi (±1 menit):**
   - Tunjukkan diagram *decision point* & target RTO/RPO di `incident-response-playbook.md` lalu temuan evaluasi pascainsiden `INC-2026-001` (`incident-simulation-sec-0.3.md`).

---

## 4. Draf Teks Daring Pengumpulan

> - **Repository:** `https://github.com/putu-cpu/Project_StockVault_105224039`
> - **Penanda (Tag):** `sec-0.3`
> - **Hash Commit:** *(isi hasil `git rev-parse sec-0.3^{commit}` setelah commit/push final)*
> - **Daftar Berkas Utama Bagian A:**
>   - `project/compose.yaml`
>   - `project/Dockerfile`
>   - `project/infra/nginx/nginx.conf`
>   - `project/infra/nginx/generate-dev-cert.sh`
>   - `project/infra/firewall/ufw-setup.sh`
>   - `project/.gitleaks.toml`
>   - `project/scripts/security/verify-network-tls-secrets.sh`
>   - `project/security/data-classification.md`
>   - `project/scripts/security/backup-restore-test.sh`
>   - `project/security/risk-comparison-sec-0.3.md`
> - **Daftar Berkas Utama Bagian B:**
>   - `project/infra/logging/Dockerfile`
>   - `project/infra/logging/rsyslog.conf`
>   - `project/infra/logging/chrony-check.sh`
>   - `project/lib/security-logger.ts`
>   - `project/src/app/api/health/route.ts`
>   - `project/security/detection-rules.yaml`
>   - `project/scripts/security/evaluate-alerts.py`
>   - `project/scripts/security/trigger-detections.sh`
>   - `project/scripts/security/trigger-detections.ps1`
>   - `project/security/alert-analysis.md`
>   - `project/security/incident-response-playbook.md`
>   - `project/security/incident-simulation-sec-0.3.md`
> - **Ringkasan & Panduan Demo:** `project/docs/SEC_0_3_RINGKASAN.md`
