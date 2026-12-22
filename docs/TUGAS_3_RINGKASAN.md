# Ringkasan Pengumpulan & Panduan Demo — Tugas 3 (Rubrik R3)

Dokumen ini memetakan berkas implementasi, pengujian, dan dokumentasi **StokVault (LockFaktur)** ke kriteria **Rubrik R3 (100 poin)** sekaligus menjadi pegangan demonstrasi individual (±3 menit).

---

## 1. Pemetaan Rubrik R3 ke Berkas

| Kriteria | Poin | Penunjuk Berkas Utama | Ringkasan Pemenuhan |
| :--- | :---: | :--- | :--- |
| **A1. Integrasi kunci publik ke alur utama** | 20 | `project/src/utils/digital-signature.ts`, `project/src/actions/transactions.ts`, `project/src/app/transactions/[id]/page.tsx`, `project/src/views/HotelDashboardPage.tsx` | Alur penguncian pengiriman `lockDeliveryAction` bermigrasi dari HMAC simetris ke tanda tangan digital asimetris **Ed25519** (`node:crypto`, domain separation, nonce 128-bit, AAD, anti-downgrade). |
| **A2. Peran kunci dan alur data** | 10 | `project/security/KEPUTUSAN.md` (Bagian A.3 & A.4) | Tabel peran kunci lengkap (privat, publik, nonce, AAD, dampak kebocoran/pencabutan) dan diagram alur data `mermaid`. |
| **A3. Uji alur utama** | 20 | `project/tests/crypto/bagian-a-ed25519.test.ts` | 9 skenario uji nyata (5 positif + 4 negatif): pembangkitan & sign, verifikasi kunci publik, nonce unik, integrasi end-to-end `lockDeliveryAction`, registry `ROTATED`, tampering, salah kunci publik, replay/AAD & `REVOKED`, anti-downgrade HMAC & missing env. |
| **B1. Rancangan fitur berbasis kebutuhan** | 15 | `project/security/KEPUTUSAN.md` (Bagian B.1), `project/src/lib/vault-service.ts` | **Brankas Bukti Pembayaran Terenkripsi** menjawab risiko `RSK-01`/`THR-05` (kebocoran metadata finansial & bukti transfer lintas hotel). |
| **B2. Keputusan desain dan alternatif** | 10 | `project/security/KEPUTUSAN.md` (Bagian B.2) | Membandingkan **3 alternatif** (HKDF-SHA256 + AES-256-GCM + KeyRingManager [dipilih] vs AES-256-CBC + HMAC statis vs RSA-OAEP langsung) tanpa menciptakan algoritma baru. |
| **B3. Implementasi fitur dan pengelolaan kunci** | 15 | `project/src/utils/key-manager.ts`, `project/src/utils/vault-crypto.ts`, `project/src/lib/vault-service.ts` | Siklus hidup kunci lengkap: pembangkitan (`randomBytes(32)`), penyimpanan env tervalidasi Zod tanpa bocor `keyHex`, rotasi (`ACTIVE` → `ROTATED` + `reEncryptVaultRecord`), pencabutan (`REVOKED` fail-closed + zeroization memori). |
| **B4. Uji fitur** | 10 | `project/tests/crypto/bagian-b-vault.test.ts` | 9 skenario uji nyata (4 positif + 5 negatif): metadata tanpa `keyHex`, round-trip bukti pembayaran, salt/IV unik, rotasi + re-enkripsi, pencabutan kunci, modifikasi ciphertext/authTag, serangan lintas hotel (AAD), kunci tak dikenal/kedaluwarsa, validasi `fromEnv()`. |
| **AI Log** | — | `project/docs/AI_LOG.md` | Mencatat alat AI, tujuan, ringkasan prompt, berkas yang dibuat/diubah, dan perintah verifikasi. |

---

## 2. Alur Demonstrasi Individual (±3 Menit)

1. **(±45 detik) Bagian A — Alur Utama Ed25519:**
   - Jelaskan masalah HMAC v0.2 (simetris → tidak *non-repudiation*) lalu tunjukkan tabel peran kunci & diagram di `project/security/KEPUTUSAN.md`.
   - Tunjukkan `signDeliveryPayload()` di `lockDeliveryAction` (`project/src/actions/transactions.ts`) dan `verifyDeliverySignatureDetailed()` di `project/src/utils/digital-signature.ts`.
2. **(±45 detik) Bagian B — Brankas Konsinyasi & Siklus Hidup Kunci:**
   - Jelaskan kebutuhan `RSK-01`/`THR-05` dan alasan memilih HKDF-SHA256 + AES-256-GCM dibanding alternatif di `KEPUTUSAN.md`.
   - Tunjukkan pembangkitan, `rotateKey()`, `revokeKey()`, dan `listMetadata()` (tanpa `keyHex`) di `project/src/utils/key-manager.ts` serta isolasi AAD lintas hotel di `project/src/utils/vault-crypto.ts`.
3. **(±60 detik) Eksekusi Pengujian Langsung:**
   - Jalankan:
     ```bash
     cd project
     npx vitest run tests/crypto/bagian-a-ed25519.test.ts tests/crypto/bagian-b-vault.test.ts
     ```
   - Sorot uji integrasi `A4` (`lockDeliveryAction` → verifikasi kunci publik), uji negatif `A6`–`A9` (tampering, salah kunci, revoked, anti-downgrade), serta `B4`–`B7` (rotasi, pencabutan, modifikasi GCM tag, serangan lintas hotel).
4. **(±30 detik) Kebersihan Repository:**
   - Pastikan tidak ada kunci privat (`*.pem`), `.env.local`, atau data pribadi di Git; semua contoh kunci kosong di `project/.env.example`.

---

## 3. Draf Teks Daring Pengumpulan

> - **Tautan Repository:** `https://github.com/putu-cpu/Project_StockVault_105224039`
> - **Tag:** *(isi sesuai tag final setelah diputuskan: `v0.3` atau tag khusus)*
> - **Penunjuk Berkas Bagian A (Tanda Tangan Digital Ed25519):**
>   - Implementasi: `project/src/utils/digital-signature.ts`
>   - Integrasi alur utama: `project/src/actions/transactions.ts` (`lockDeliveryAction`)
>   - Halaman verifikasi: `project/src/app/transactions/[id]/page.tsx`
>   - Tabel peran kunci & alur data: `project/security/KEPUTUSAN.md` (Bagian A)
>   - Pengujian (9 skenario): `project/tests/crypto/bagian-a-ed25519.test.ts`
> - **Penunjuk Berkas Bagian B (Brankas Bukti Pembayaran & Pengelolaan Kunci):**
>   - Pengelolaan kunci: `project/src/utils/key-manager.ts`
>   - Kriptografi brankas (HKDF-SHA256 + AES-256-GCM): `project/src/utils/vault-crypto.ts`
>   - Layanan fitur produk: `project/src/lib/vault-service.ts`
>   - Keputusan desain & alternatif: `project/security/KEPUTUSAN.md` (Bagian B)
>   - Pengujian (9 skenario): `project/tests/crypto/bagian-b-vault.test.ts`
> - **Log AI:** `project/docs/AI_LOG.md`
