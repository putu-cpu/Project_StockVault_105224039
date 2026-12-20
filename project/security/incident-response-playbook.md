# Playbook Incident Response — StokVault (`sec-0.3`)

Dokumen ini memenuhi kriteria **Bagian B — Playbook Incident Response (10 poin, C3)**: peran, *decision points*, langkah penahanan (*containment*) dan pemulihan (*recovery*), serta target **RTO/RPO**.

---

## 1. Peran & Tanggung Jawab

| Peran | Tanggung Jawab Utama | Kontak / Pengganti (Tim Kecil / Solo) |
| :--- | :--- | :--- |
| **Incident Commander (IC)** | Memimpin keputusan eskalasi, menetapkan severity, menyetujui *containment* berisiko tinggi (blokir massal / *take-offline* / rotasi kunci). | Pemilik Proyek / Tech Lead *(saat demo: mahasiswa)* |
| **Security Analyst (SOC)** | Triage peringatan (`evaluate-alerts.py`), membedakan TP vs FP, melestarikan bukti log (`sha256sum`), menyusun linimasa. | Analis Keamanan *(rotasi)* |
| **App / Backend Engineer** | Mencabut sesi Better Auth, memverifikasi integritas Ed25519 (`PublicKeyRegistry`), melakukan rotasi keyring Vault (`rotateKey()` + `reEncryptVaultRecord()`), menambal bug aplikasi. | Pengembang Backend |
| **Infra / DBA** | Mengelola firewall (`ufw` / `DOCKER-USER`), restart/isolasi container, melakukan backup darurat dan `pg_restore` terverifikasi. | Administrator Infra/DB |
| **Comms / Liaison** | Mencatat pemberitahuan ke pihak CV. Alam Zempol / hotel mitra terdampak bila terjadi insiden data/layanan (P1/P2). | Koordinator Proyek |

---

## 2. Klasifikasi Severity & Target RTO / RPO

| Level | Contoh Insiden StokVault | Waktu Triage Awal | Target **RTO** | Target **RPO** |
| :---: | :--- | :---: | :---: | :---: |
| **P1 — Kritis** | Kebocoran kunci privat Ed25519 / keyring Vault, kompromi DB PostgreSQL, *tampering* massal transaksi `LOCKED` (`DET-05`), ransomware / penghapusan data. | ≤ 5 menit | **≤ 15 menit (900 dtk)** | **≤ 5 menit (300 dtk)** |
| **P2 — Tinggi** | *Brute-force* berhasil / pengambilalihan akun (`DET-01`), kebocoran token sesi (`cookie-*.txt`), eksploitasi RBAC (`DET-02`), serangan injeksi aktif (`DET-04`). | ≤ 15 menit | **≤ 30 menit (1800 dtk)** | **≤ 5 menit (300 dtk)** |
| **P3 — Sedang** | *IDOR enumeration sweep* (`DET-03`) yang berhasil diblokir (`404`), *recon/scanner* otomatis yang tidak menembus autentikasi. | ≤ 60 menit | **≤ 2 jam** | Tidak ada kehilangan data |
| **P4 — Rendah** | *False positive* terkonfirmasi, percobaan tunggal salah kata sandi, peringatan *healthcheck*. | 1 hari kerja | — | — |

---

## 3. Alur Keputusan (*Decision Points*)

```mermaid
flowchart TD
    A["Alert Masuk (DET-01..DET-05)"] --> B["DP-1: Validasi Bukti Log (UTC, request_id, src_ip)"]
    B --> C{"True Positive?"}
    C -- Tidak --> D["Tandai FP + Evaluasi Tuning Rule di detection-rules.yaml"]
    C -- Ya --> E["Lestarikan Bukti (sha256sum central logs)"]
    E --> F["DP-2: Klasifikasi Severity (P1 / P2 / P3)"]
    F --> G["Containment Jaringan: Blokir IP (UFW / DOCKER-USER / Nginx)"]
    G --> H{"DP-3: Sesi / Akun Terkompromi?"}
    H -- Ya --> I["Revoke Sesi di PostgreSQL + Paksa Reset Password"]
    H -- Tidak --> J{"DP-4: Kunci Kripto / Secret Bocor?"}
    I --> J
    J -- Ya --> K["Rotasi BETTER_AUTH_SECRET, Cabut Ed25519 (REVOKED), rotateKey() & reEncrypt Vault"]
    J -- Tidak --> L{"DP-5: Integritas Data / DB Terganggu?"}
    K --> L
    L -- Ya --> M["Restore DB dari Backup Terenkripsi (backup-restore-test.sh / pg_restore)"]
    L -- Tidak --> N["Verifikasi Layanan & Uji Regresi (Vitest + Health + Alert Monitoring)"]
    M --> N
    N --> O["Post-Incident Review: Nilai RTO/RPO + Perbaikan Konkret"]
```

---

## 4. Langkah Operasional (*Runbook*)

### Fase 1 — Persiapan & Preservasi Bukti
1. Pastikan jam host & container sinkron UTC:
   ```bash
   bash project/infra/logging/chrony-check.sh
   ```
2. Salin & hitung hash bukti log **sebelum** melakukan restart/rotasi log:
   ```bash
   STAMP=$(date -u +%Y%m%dT%H%M%SZ)
   docker exec stokvault-proxy cat /var/log/nginx/proxy-access.jsonl > "project/security/evidence/inc-proxy-${STAMP}.jsonl"
   docker logs stokvault-app > "project/security/evidence/inc-app-${STAMP}.log" 2>&1
   docker logs stokvault-db  > "project/security/evidence/inc-db-${STAMP}.log" 2>&1
   sha256sum project/security/evidence/inc-*-"${STAMP}".* > "project/security/evidence/inc-${STAMP}.sha256"
   ```

### Fase 2 — Penahanan (*Containment*)
- **Blokir IP penyerang di layer host/Docker:**
  ```bash
  sudo ufw insert 1 deny from <ATTACKER_IP> to any comment "INC containment"
  sudo iptables -I DOCKER-USER -s <ATTACKER_IP> -j DROP
  ```
- **Cabut sesi pengguna yang dicurigai di PostgreSQL (Better Auth):**
  ```sql
  -- Cabut satu pengguna terdampak
  DELETE FROM session WHERE "userId" = '<TARGET_USER_ID>';
  -- Atau cabut semua sesi (darurat P1/P2 bila secret bocor)
  TRUNCATE TABLE session;
  ```
- **Isolasi darurat (khusus P1 jika eksploit aktif):**
  ```bash
  docker compose -f project/compose.yaml stop proxy
  ```
  *(Jangan menghentikan `db` atau menghapus volume sebelum forensik selesai jika integritas disk perlu diperiksa.)*

### Fase 3 — Eradikasi (*Eradication*) & Rotasi Rahasia
1. **Secret aplikasi:** Perbarui `BETTER_AUTH_SECRET`, `SESSION_SECRET`, dan `STOKVAULT_SECRET_KEY` di `.env` (nilai acak 32+ byte baru), lalu recreate container `app`.
2. **Tanda tangan Ed25519 (jika kunci privat bocor):**
   - Tandai `keyId` lama sebagai `REVOKED` pada `PublicKeyRegistry` (`project/src/utils/digital-signature.ts`).
   - Terbitkan pasangan kunci Ed25519 baru dan injeksikan via env server.
3. **Brankas Bukti Pembayaran (jika keyring bocor):**
   - Jalankan `rotateKey()` → migrasi record dengan `reEncryptVaultRecord()` → panggil `revokeKey(oldKeyId, reason)` (`project/src/utils/key-manager.ts`).
4. **Patch & bersihkan celah:** Jika insiden berasal dari bug kode atau riwayat Git (mis. artefak cookie), perbaiki kode / bersihkan riwayat Git dengan `git filter-repo` sebelum rilis ulang.

### Fase 4 — Pemulihan (*Recovery*)
1. Jika database rusak/dimodifikasi secara tidak sah, pulihkan dari backup terenkripsi terverifikasi terakhir:
   ```bash
   # Verifikasi terlebih dahulu di DB terisolasi
   BACKUP_PASSPHRASE='<passphrase>' bash project/scripts/security/backup-restore-test.sh
   # Lalu lakukan pg_restore terarah ke DB produksi setelah backup forensik diambil
   ```
2. Pastikan container kembali sehat dan tidak ada port internal terekspos:
   ```bash
   docker compose -f project/compose.yaml up -d --build
   bash project/scripts/security/verify-network-tls-secrets.sh
   ```
3. Jalankan uji verifikasi otomatis & cek integritas tanda tangan transaksi:
   - `npm --prefix project run test:run`
   - `curl -sk https://localhost/api/health` → `HTTP 200`

### Fase 5 — Pascainsiden (*Post-Incident Review*)
- Hitung **MTTD** (*Mean Time to Detect*), **MTTC** (*Contain*), **MTTR** (*Recover*), dan bandingkan dengan target **RTO/RPO**.
- Dokumentasikan **5 Whys** (akar masalah) dan daftar perbaikan konkret (*owner*, *due date*, *kriteria selesai*).
- Perbarui `risk-comparison-sec-0.3.md` dan `detection-rules.yaml` bila ditemukan celah deteksi.
