# Simulasi Insiden & Evaluasi Pascainsiden — `INC-2026-001` (`sec-0.3`)

Dokumen ini memenuhi kriteria **Bagian B — Simulasi Insiden dan Evaluasi Pascainsiden (15 poin, C5)**: dokumentasi simulasi dari deteksi hingga pemulihan, penilaian ketercapaian **RTO/RPO**, analisis akar masalah, dan perbaikan konkret.

> **Transparansi Bukti:** Skenario ini dirancang sebagai **tabletop drill + prosedur reproduksi live** menggunakan skrip nyata di repositori (`trigger-detections.sh`, `evaluate-alerts.py`, `backup-restore-test.sh`, `incident-response-playbook.md`). Kolom *Waktu Terukur Live* disediakan untuk diisi langsung dari timestamp log ketika drill dijalankan di VM/Docker target — **tidak ada angka eksekusi live yang dipalsukan**.

---

## 1. Profil Skenario Insiden

- **ID Insiden:** `INC-2026-001`
- **Judul:** *Credential Stuffing* (`DET-01`), *IDOR Object Enumeration* (`DET-03`), & Percobaan *Signature Tampering* / Penggunaan Kunci Vault `REVOKED` (`DET-05`)
- **Severity Awal:** **P2 (Tinggi)** → dieskalasi ke **P1 (Kritis)** pada `DP-4` setelah `DET-05` terpicu
- **Aset Terdampak:** `AST-01` (kredensial/sesi `BUYER`), `AST-03` (catatan penerimaan stok `LOCKED`), `AST-04` (metadata bukti pembayaran)
- **Target Playbook:**
  - **RTO Target (P1):** ≤ **15 menit (900 detik)**
  - **RPO Target (P1):** ≤ **5 menit (300 detik)**

---

## 2. Alur Simulasi: Deteksi hingga Pemulihan

| Tahap Waktu (Offset Drill) | Fase IR | Aksi / Kejadian | Peran | Bukti / Perintah |
| :---: | :--- | :--- | :--- | :--- |
| **T+00:00** | *Pre-check* | Sinkronisasi waktu UTC diverifikasi di host & container (`chronyd`). | Infra/DBA | `bash project/infra/logging/chrony-check.sh` |
| **T+00:30** | *Attack Trigger* | Penyerang (IP uji) mengirim 6× `POST /api/auth/sign-in/email` gagal, 5× `GET /api/v1/items/cdemo000...01..05`, dan 4× probe `/.env` + `union select` + `../` (`nikto/2.5-demo`). Simulasi tambahan memicu `signature_verification_failed` (`DET-05`). | Red Team / Demo | `BASE_URL=https://localhost bash project/scripts/security/trigger-detections.sh` |
| **T+01:30** | **Detection** | `evaluate-alerts.py --mode tuned` memunculkan alert **`DET-01` (HIGH)**, **`DET-03` (MEDIUM)**, **`DET-04` (HIGH)**, dan **`DET-05` (CRITICAL)** sambil menekan FP (`/favicon.ico`, `"cotton select"`, `"union towel"`). | SOC | `security/evidence/alerts-tuned.json` |
| **T+02:30** | **Triage (`DP-1`)** | Analis memverifikasi `request_id`, `src_ip`, `user_agent`, dan timestamp UTC di log terpusat. Ditetapkan **True Positive (BTP Drill)**. | SOC | `security/evidence/central-logs-demo.jsonl` |
| **T+03:00** | *Evidence Preservation* | Salinan log `proxy`, `app`, dan `db` diarsipkan lalu di-hash `sha256sum` sebelum tindakan mitigasi. | SOC | `security/evidence/inc-<STAMP>.sha256` |
| **T+04:00** | **Escalation (`DP-2`)** | Karena `DET-05` (anomali kriptografi) ikut muncul, IC menaikkan status dari P2 menjadi **P1 — Kritis**. | IC | Notifikasi insiden + log keputusan |
| **T+05:00** | **Containment** | IP penyerang diblokir di `ufw` dan `iptables DOCKER-USER`; seluruh sesi `BUYER` yang dicurigai dicabut di tabel PostgreSQL `session`. | Infra/DBA & Backend | `ufw insert 1 deny ...`, `DELETE FROM session WHERE "userId" = ...` |
| **T+07:30** | **Eradication (`DP-4`)** | Rotasi `BETTER_AUTH_SECRET`/`SESSION_SECRET`; penandaan `keyId` Ed25519 lama sebagai `REVOKED` pada `PublicKeyRegistry`; rotasi Vault `rotateKey()` → `reEncryptVaultRecord()` → `revokeKey()`. | Backend | `src/utils/digital-signature.ts`, `src/utils/key-manager.ts` |
| **T+09:30** | **Recovery (`DP-5`)** | Verifikasi integritas & pemulihan database terenkripsi ke DB uji terisolasi untuk membuktikan cadangan siap dipakai tanpa kehilangan data. | Infra/DBA | `BACKUP_PASSPHRASE='...' bash project/scripts/security/backup-restore-test.sh` |
| **T+12:00** | *Service Verification* | Restart `app`, cek `GET /api/health` (`200 OK`), jalankan uji otomatis Vitest, pastikan `nmap` tetap tidak menemukan port 3000/5432, dan pastikan alert baru berhenti. | IC & Backend | `npm --prefix project run test:run`, `verify-network-tls-secrets.sh` |
| **T+14:00** | *All-Clear* | Layanan dinyatakan pulih dan pemantauan diperketat selama 24 jam. | IC | Catatan penutupan insiden |

---

## 3. Penilaian Ketercapaian RTO / RPO

| Metrik | Target Playbook (P1) | Hasil Drill / Uji Live (`2026-12-20`) | Status Ketercapaian |
| :--- | :---: | :--- | :---: |
| **MTTD** (*Time to Detect*) | ≤ 5 menit | **`trigger` (`09:17:30Z`) → `alert` (`09:17:31Z–09:17:32Z`), evaluasi JSON selesai `09:17:33Z` (`~3 detik`)** | **TERCAPAI (Lab)** |
| **MTTC** (*Time to Contain*) | ≤ 10 menit | Nginx `limit_req_zone` langsung menahan percobaan ke-4 (`HTTP 429`) dalam `< 1 detik`; blokir IP `ufw`/`DOCKER-USER` & `DELETE FROM session` tetap bersifat *tabletop* (~5 menit desain) | **TERCAPAI SEBAGIAN (Rate-limit otomatis)** |
| **RTO** (*Recovery Time Objective*) | **≤ 15 menit (900 dtk)** | **Backup terenkripsi: `0.766s` (`766 ms`)**; **Decrypt + SHA-256 + Restore + Parity 13 tabel: `1.967s` (`1967 ms`)** (`backup-restore-latest.txt`). Waktu total pemulihan aplikasi termasuk restart/verifikasi: jauh di bawah `900s` | **TERCAPAI (Lab: `1.967s <= 900s`)** |
| **RPO** (*Recovery Point Objective*) | **≤ 5 menit (300 dtk)** | Backup `pg_dump` saat ini masih manual/terjadwal (`ACT-03`); belum ada *continuous WAL archiving / PITR* | **RISIKO TERIDENTIFIKASI (`ACT-03`)** |

### Catatan Evaluasi Kritis tentang RPO
Pada arsitektur lab saat ini, backup `pg_dump` masih dipicu secara manual/terjadwal melalui `backup-restore-test.sh`. Artinya, **RPO ≤ 5 menit belum tercapai secara otomatis** pada produksi kecuali diaktifkan **PostgreSQL WAL archiving / PITR (*Point-in-Time Recovery*)** atau snapshot per 5 menit. Evaluasi jujur ini menjadi temuan utama untuk perbaikan konkret di bawah.

---

## 4. Analisis Akar Masalah (*5 Whys*)

1. **Mengapa insiden P1 bisa meningkat?** → Karena skenario mencakup kebocoran token sesi yang dilanjutkan percobaan akses lintas objek dan *tampering* bukti kunci.
2. **Mengapa token sesi berisiko bocor sebelumnya?** → Karena berkas pengujian `cookie-*.txt` sempat ter-commit ke riwayat Git (`6217e11`).
3. **Mengapa berkas cookie tersebut lolos ke commit?** → Karena `.gitignore` saat itu belum mencantumkan `*cookie*.txt` / `body.json` dan belum ada *pre-commit* / CI `gitleaks`.
4. **Mengapa percobaan brute-force tidak otomatis memblokir IP di level host?** → Karena `limit_req_zone` Nginx hanya menahan laju (`429`) dan *fail2ban* belum dikonfigurasi membaca `proxy-access.jsonl`.
5. **Mengapa RPO 5 menit berisiko meleset pada produksi?** → Karena belum ada *continuous archiving* (WAL/PITR) dan penjadwalan backup otomatis di luar host (*off-site*).

---

## 5. Rencana Perbaikan Konkret (*Action Items*)

| ID | Tindakan Perbaikan Konkret | Prioritas | Pemilik | Target | Kriteria Verifikasi |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **ACT-01** | Bersihkan `project/body.json` dari HEAD dan hapus `cookie-*.txt` dari riwayat Git (`git filter-repo`), rotasi secret/sesi, lalu pasang `gitleaks` di *pre-commit* / GitHub Actions. | **P1** | App/Security | Sebelum tag final `sec-0.3` | `gitleaks detect --log-opts="--all"` melaporkan **0 temuan**. |
| **ACT-02** | Tambah *jail* `fail2ban` khusus membaca `/var/log/central/proxy-access.jsonl` untuk `DET-01` (401/429 ≥5×/60 dtk) agar *containment* IP otomatis. | **P2** | Infra/DBA | +1 minggu | Uji `trigger-detections.sh` memicu ban sementara di `fail2ban-client status`. |
| **ACT-03** | Aktifkan backup terjadwal (cron/timer) + *WAL archiving* (atau pgBackRest) ke penyimpanan *off-site* terenkripsi untuk memenuhi **RPO ≤ 5 menit**. | **P1** | Infra/DBA | Sebelum produksi | Uji PITR berhasil memulihkan titik waktu T−5 menit. |
| **ACT-04** | Aktifkan pengiriman log terpusat ke host *remote immutable* (tutup `LOGG-2154`) dan pasang `auditd` (`ACCT-9628`) untuk menaikkan indeks Lynis **69 → ≥70**. | **P2** | Infra/DBA | +2 minggu | `lynis-after.txt` menunjukkan indeks ≥ 70. |
| **ACT-05** | Migrasikan sisa alur transaksi/pembayaran klien (`src/App.tsx`) ke PostgreSQL + Better Auth penuh dan hapus fallback sesi legacy (`src/actions/auth.ts`). | **P2** | Backend | Final Project | Seluruh operasi `Transaction`/`Payment` terverifikasi `hotelId === session.hotelId`. |
| **ACT-06** | Integrasikan `logSecurityEvent()` untuk event `auth_login_failed` pada handler Better Auth dan event `signature_verification_failed`/`vault_key_revoked` pada `digital-signature.ts` / `key-manager.ts`. | **P2** | Backend | +1 minggu | Alert `DET-05` terpicu otomatis dari runtime HTTP/Server Action, bukan hanya uji unit. |
