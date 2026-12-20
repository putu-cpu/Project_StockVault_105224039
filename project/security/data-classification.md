# Klasifikasi Data, Perlindungan, Backup & Pemulihan — StokVault (`sec-0.3`)

Dokumen ini memenuhi kriteria **Bagian A — Perlindungan Data, Backup, dan Pemulihan (10 poin, C3)** dengan mengklasifikasikan seluruh data pada basis data PostgreSQL (`project/prisma/schema.prisma`), kunci kriptografi, rahasia operasional, dan log keamanan.

---

## 1. Skema Tingkat Klasifikasi

| Kelas | Definisi | Dampak Jika Bocor / Rusak |
| :--- | :--- | :--- |
| **Publik** | Informasi yang sengaja terbuka untuk umum atau hotel calon mitra. | Rendah (risiko reputasi minor). |
| **Internal** | Metadata operasional yang hanya boleh diakses staf terautentikasi. | Sedang (pengintaian bisnis / enumerasi). |
| **Rahasia (*Confidential*)** | Data bisnis/finansial per tenant, kontrak, pembayaran, dan identitas pengguna. | Tinggi (kebocoran lintas hotel, sengketa tagihan, pelanggaran privasi). |
| **Sangat Rahasia (*Restricted*)** | Kredensial, token sesi, kunci privat Ed25519, *master keyring* Vault, dan variabel lingkungan rahasia. | Kritis (pengambilalihan akun, pemalsuan tanda tangan ledger, dekripsi seluruh arsip). |

---

## 2. Matriks Klasifikasi & Perlindungan Aset Data

| Aset / Tabel Prisma | Kelas Data | Perlindungan *In-Transit* | Perlindungan *At-Rest* | Kontrol Akses & Minimisasi | Aturan Log & Retensi |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **Product** (katalog umum CV. Alam Zempol) | **Publik** (baca) / **Internal** (tulis) | TLS 1.2/1.3 (Nginx) | PostgreSQL internal (`backend` network) | Baca publik; tulis hanya `ADMIN` (`item:buat/ubah/hapus`) | Tanpa field sensitif; retensi aktif + backup 30 hari |
| **Supplier**, **Hotel** | **Internal** | TLS 1.2/1.3 | PostgreSQL internal, port 5432 tertutup | Akses terautentikasi; kontak hanya untuk pihak terkait | Masking email/telepon di log aplikasi |
| **User** (`email`, `name`, `role`, `supplierId`, `hotelId`) | **Rahasia** | TLS 1.2/1.3 | PostgreSQL internal; `passwordHash` di-hash lambat (`scrypt` `N=16384, r=8, p=1` / Better Auth) | `input: false` pada `role/supplierId/hotelId`; DTO minimal `{id, name, email, role}` di `GET /api/v1/pengguna` | Dilarang mencetak `passwordHash` di log/respons |
| **Transaction**, **TransactionItem** | **Rahasia** | TLS 1.2/1.3 | PostgreSQL internal + tanda tangan digital **Ed25519** (`hashSignature`) pada status `LOCKED` | RBAC `delivery:lock` (khusus `BUYER`); integritas relasi `onDelete: Restrict` | Catat `transactionId`, `actorId`, status — bukan payload finansial penuh |
| **Invoice**, **InvoiceLine** | **Rahasia** | TLS 1.2/1.3 | PostgreSQL internal | Isolasi tenant per hotel/supplier *(catatan: alur klien demo masih residual hingga migrasi penuh DB)* | Retensi audit bisnis 5 tahun (kebijakan target) |
| **Payment** (`amount`, `receiptName`, `receiptStorageKey`, `providerReference`) | **Rahasia** | TLS 1.2/1.3 | **Enkripsi aplikasi HKDF-SHA256 + AES-256-GCM** dengan AAD per tenant (`src/utils/vault-crypto.ts`) + backup terenkripsi | Hanya pemegang keyring valid (`ACTIVE`/`ROTATED`); kunci `REVOKED` fail-closed | **Dilarang** mencatat nominal/nomor referensi/bukti di log plaintext |
| **AuditEvent** (`previousHash`, `eventHash`) | **Internal / Bukti Audit** | TLS 1.2/1.3 | *Hash chain* SHA-256 (`eventHash` unik) | *Append-only* secara konseptual; hanya `ADMIN`/auditor | Retensi minimal 90 hari (target produksi: 1 tahun) |
| **Session**, **Account**, **Verification** | **Sangat Rahasia** | TLS 1.2/1.3; cookie `HttpOnly; SameSite=Lax` | PostgreSQL internal; tidak pernah diekspos ke API publik | Validasi sisi server via Better Auth (`lib/dal.ts`) | **Dilarang** disimpan di Git atau dicetak ke log (`[REDACTED]`) |
| **Ed25519 Private Key** (`STOKVAULT_SIGNING_PRIVATE_KEY_PEM`) | **Sangat Rahasia** | Tidak pernah dikirim ke klien | Env server / *Secret Manager*; di luar Git (`*.pem` di `.gitignore`) | Hanya layanan penanda tangan server | Rotasi berkala / cabut segera lewat `PublicKeyRegistry` (`REVOKED`) |
| **Vault Keyring** (`STOKVAULT_VAULT_KEYRING`) | **Sangat Rahasia** | Tidak pernah dikirim ke klien | Env server tervalidasi Zod; `zeroization` memori setelah pakai | `listMetadata()` tanpa `keyHex` | Rotasi 90 hari (`rotateKey()` + `reEncryptVaultRecord()`) |
| **Log Keamanan Terpusat** (`proxy-access.jsonl`, `syslog-central.jsonl`, app NDJSON) | **Internal** | TCP loopback/internal `logging` network | Volume terisolasi `central_logs`, redaksi field sensitif (`lib/security-logger.ts`) | Akses baca khusus analis/admin; integritas dibuktikan `sha256sum` sebelum analisis | Sinkron UTC (NTP `chronyd`); rotasi + retensi 90 hari |
| **Artefak Backup DB** (`*.dump.enc`) | **Rahasia – Sangat Rahasia** | Enkripsi sebelum keluar host | **AES-256-CBC + PBKDF2 (200.000 iterasi)** + SHA-256 checksum, mode berkas `0600` | Passphrase hanya dari env `BACKUP_PASSPHRASE` (tidak di Git) | Uji pemulihan rutin; raw `.dump` dihapus (`shred -u`) setelah terenkripsi |

---

## 3. Kebijakan Backup & Pemulihan (Target RTO/RPO)

| Parameter | Target StokVault (`sec-0.3`) | Mekanisme Teknis |
| :--- | :--- | :--- |
| **RPO (*Recovery Point Objective*)** | **≤ 5 menit** (produksi) / **terukur per drill** (lab) | Backup logis `pg_dump -Fc` terenkripsi + rencana WAL archiving kontinu pada produksi. |
| **RTO (*Recovery Time Objective*)** | **≤ 15 menit** (900 detik) untuk P1 DB restore | Dekripsi `openssl` → verifikasi SHA-256 → `pg_restore` ke DB bersih → verifikasi jumlah baris per tabel. |
| **Strategi 3-2-1** | 3 salinan, 2 media berbeda, 1 *off-site* terenkripsi | Target produksi: volume DB lokal + backup terenkripsi lokal + object storage *off-site* (immutability/versioning). |
| **Skrip Uji Pemulihan** | Otomatis & terukur (ms/s) | `project/scripts/security/backup-restore-test.sh` |

---

## 4. Hasil Uji Pemulihan Backup

> **Status Eksekusi Saat Ini:** **PASS (tereksekusi live di WSL Ubuntu `stokvault-db`).** Bukti mentah lengkap tersimpan di `project/security/evidence/backup-restore-latest.txt`.

| Tanggal (UTC) | Skrip / Perintah | Artefak & Ukuran | Checksum SHA-256 (raw dump) | Durasi Backup | Durasi Restore + Verifikasi | Paritas Baris | Target RTO (900s) |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `2026-12-20T09:17:21Z` | `backup-restore-test.sh` (`stokvault` → `stokvault_restore_test`) | `stokvault-20261220T091721Z.dump.enc` (`37,696 B`, AES-256-CBC + PBKDF2 200k iter) | `05a5be2a2ab17603...16af49b8a` (**PASS**) | **`0.766s` (`766 ms`)** | **`1.967s` (`1967 ms`)** | **PASS** (13/13 tabel cocok: `AuditEvent=1`, `Hotel=1`, `Product=2`, `Supplier=1`, lainnya `0`) | **PASS** (`1.967s <= 900s`) |

### Cara Menjalankan & Memverifikasi Saat Demo
```bash
export BACKUP_PASSPHRASE='<passphrase-kuat-sementara>'
bash project/scripts/security/backup-restore-test.sh
cat project/security/evidence/backup-restore-latest.txt
```
Skrip otomatis membuat database uji terisolasi `stokvault_restore_test`, membandingkan jumlah baris **semua tabel** di skema `public`, mengukur durasi dalam milidetik, menghapus `.dump` mentah, dan menghapus DB uji setelah selesai.
