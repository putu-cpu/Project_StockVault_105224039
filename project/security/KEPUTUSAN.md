# Keputusan Arsitektur Kriptografi StokVault (v0.3 — Tugas 3)

Dokumen ini menetapkan keputusan desain kriptografi untuk **StokVault (LockFaktur)** dalam melindungi integritas, *non-repudiation*, dan kerahasiaan data konsinyasi antara **CV. Alam Zempol** dan hotel mitra. Seluruh implementasi hanya memakai primitif standar dari `node:crypto` (**tidak menciptakan algoritma kriptografi baru**).

> **Evolusi arsitektur:** `v0.1` menggunakan SHA-256 tanpa kunci → `v0.2` meningkat ke HMAC-SHA256 simetris (`src/utils/crypto.ts`) → **`v0.3` (Tugas 3)** mengintegrasikan tanda tangan digital asimetris **Ed25519** (Bagian A) dan brankas bukti pembayaran terenkripsi berbasis **HKDF-SHA256 + AES-256-GCM** dengan siklus hidup kunci penuh (Bagian B).

---

## Bagian A — Tanda Tangan Digital Kunci Publik pada Alur Utama (`lockDeliveryAction`)

### A.1 Kebutuhan & Alasan Memilih Ed25519

Pada alur utama **Verifiable Consignment Locking** (`src/actions/transactions.ts` → `lockDeliveryAction`), staf hotel mitra memverifikasi jumlah barang yang tiba lalu mengunci catatan tersebut secara permanen sebagai dasar penagihan (*auto-invoicing*).

Mekanisme HMAC-SHA256 (v0.2) memiliki keterbatasan penting: kunci bersifat **simetris** sehingga pihak pemasok/server yang memegang kunci juga mampu memalsukan persetujuan hotel. Oleh karena itu, v0.3 berpindah ke **tanda tangan digital asimetris Ed25519 (RFC 8032)** agar:
- Hanya pemegang **kunci privat** yang dapat membuat tanda tangan penguncian pengiriman.
- Siapa pun (pemasok CV. Alam Zempol, hotel mitra, maupun auditor eksternal) dapat memverifikasi keaslian hanya dengan **kunci publik**.
- Perubahan satu bit pada payload, konteks (`aad`), peran penanda tangan, atau waktu penandatanganan langsung menggagalkan verifikasi (*fail-closed*).

### A.2 Perbandingan Alternatif Mekanisme Bagian A

| Aspek | **Ed25519 (Dipilih)** | ECDSA P-256 | RSA-PSS (3072-bit) | HMAC-SHA256 (Legacy v0.2) |
| :--- | :--- | :--- | :--- | :--- |
| **Jenis kunci** | Asimetris (kunci publik) | Asimetris (kunci publik) | Asimetris (kunci publik) | Simetris (kunci bersama) |
| ***Non-repudiation*** | **Ya** | Ya | Ya | **Tidak** (semua pemegang kunci bisa memalsukan) |
| **Ukuran tanda tangan & kunci** | Ringkas (64 byte sig, 32 byte key) | 64 byte sig | Besar (384 byte sig) | 32 byte MAC |
| **Risiko *nonce reuse* saat sign** | **Tidak ada** (deterministik internal RFC 8032) | Tinggi bila CSPRNG lemah (bocor kunci privat) | Tidak relevan (PSS salt) | Tidak ada |
| **Kecepatan & dukungan `node:crypto`** | Sangat cepat, bawaan Node.js | Cepat, bawaan Node.js | Lambat saat penandatanganan | Sangat cepat |
| **Keputusan** | **Dipilih untuk `lockDeliveryAction`** | Alternatif valid, namun risiko nonce ECDSA | Terlalu besar untuk payload ledger JSON | Hanya untuk integritas internal; ditolak sebagai sig Ed25519 (anti-downgrade) |

### A.3 Tabel Peran Kunci (Bagian A)

| Peran / Kunci | Format & Ukuran | Pemegang | Lokasi Penyimpanan | Hak Penggunaan | Dampak Jika Bocor / Dicabut |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kunci Privat Penanda Tangan** (`STOKVAULT_SIGNING_PRIVATE_KEY_PEM`) | PKCS#8 PEM, Ed25519 (256-bit) | Layanan penandatangan terotorisasi (sisi server / identitas hotel) | Variabel lingkungan server / *Secret Manager* (tidak pernah di Git atau browser) | **Hanya** menandatangani payload `lockDeliveryAction` | Penyerang dapat memalsukan penguncian baru → segera tandai `keyId` sebagai `REVOKED` di registry kunci publik dan terbitkan pasangan kunci baru |
| **Kunci Publik Verifikator** (`STOKVAULT_SIGNING_PUBLIC_KEY_PEM` / `PublicKeyRegistry`) | SPKI PEM, Ed25519 (256-bit) + SHA-256 fingerprint | Pemasok CV. Alam Zempol, auditor, dan halaman verifikasi | Registry kunci publik (`ACTIVE` / `ROTATED` / `REVOKED`) & konfigurasi env | **Hanya** memverifikasi tanda tangan & mencocokkan `publicKeyFingerprint` | Tidak membahayakan kerahasiaan tanda tangan; integritas distribusi tetap dijaga lewat pencocokan fingerprint & `keyId` |
| **Nonce 128-bit** | 16 byte CSPRNG (32 hex) | Dihasilkan per transaksi | Disimpan bersama amplop `hashSignature` | Mencegah kesamaan tanda tangan untuk payload berulang & memperkuat audit | Publik; bukan kunci rahasia (tidak menggantikan pemeriksaan replay di database) |
| **AAD** (`hotelId:timestamp:transactionId`) | String kontekstual tervalidasi Zod | Dibentuk ulang oleh verifikator | Disimpan & dihitung ulang saat verifikasi | Mencegah pemindahan tanda tangan lintas hotel/waktu/transaksi | Publik; ketidakcocokan menggagalkan verifikasi (`aad_mismatch`) |

### A.4 Alur Data (Bagian A)

```mermaid
sequenceDiagram
    actor Hotel as Staf Hotel (BUYER)
    participant Action as lockDeliveryAction<br/>(Server Action)
    participant Signer as digital-signature.ts<br/>(Ed25519)
    participant DB as PostgreSQL<br/>(Transaction.hashSignature)
    participant Auditor as Verifikator / Pemasok<br/>(Hanya Kunci Publik)

    Hotel->>Action: Konfirmasi qty diterima (status ARRIVED)
    Action->>Action: Validasi sesi, RBAC (delivery:lock), kepemilikan hotel, Zod
    Action->>Signer: signDeliveryPayload(payloadSnapshot, { signerRole: "BUYER" })
    Signer->>Signer: Canonical JSON + domain separator + SHA-256 digest + nonce 128-bit + AAD
    Signer-->>Action: DigitalSignatureEnvelope (algorithm: "Ed25519", keyId, fingerprint, signature)
    Action->>DB: Simpan status = LOCKED & hashSignature (JSON amplop)
    Auditor->>DB: Ambil transaksi LOCKED & amplop hashSignature
    Auditor->>Signer: verifyDeliverySignature(payload, envelope, PublicKeyRegistry)
    Signer->>Signer: Cek status kunci (≠REVOKED), AAD, hotelId, fingerprint, Ed25519 verify
    Signer-->>Auditor: valid: true / false (fail-closed)
```

### A.5 Parameter & Penanganan Kegagalan (Bagian A)

- **Algoritma:** Ed25519 (`node:crypto`, `crypto.sign(null, message, privateKey)` / `crypto.verify(null, message, publicKey, sig)`).
- **Pemisahan domain:** `StokVault:delivery-lock-ed25519:v3` untuk mencegah *cross-protocol signature confusion*.
- **Anti-downgrade:** Paket legacy HMAC-SHA256 (v0.2) yang hanya memiliki `authTag` tanpa `signature` **secara eksplisit ditolak** oleh `verifyDeliverySignatureDetailed()` dengan alasan `unsupported_algorithm`.
- **Fail-closed:** Bila `STOKVAULT_SIGNING_PRIVATE_KEY_PEM` tidak diatur atau tidak valid, `lockDeliveryAction` membatalkan transaksi dan mengembalikan pesan kesalahan aman tanpa mengubah database.
- **Berkas implementasi:** `project/src/utils/digital-signature.ts`, `project/src/actions/transactions.ts`, `project/src/app/transactions/[id]/page.tsx`, `project/src/views/HotelDashboardPage.tsx`.
- **Berkas uji:** `project/tests/crypto/bagian-a-ed25519.test.ts` (9 skenario: 5 positif + 4 negatif).

---

## Bagian B — Brankas Bukti Pembayaran Terenkripsi & Pengelolaan Kunci (*Encrypted Consignment Vault*)

### B.1 Kebutuhan Pengguna Produk (`RSK-01` / `THR-05`)

Sesuai `project/security/risk-register.md`, metadata bukti pembayaran (`Payment`: nominal IDR, nomor referensi bank, nama berkas bukti transfer, catatan internal) dan catatan kontrak konsinyasi bersifat **rahasia per tenant** (hotel mitra). Jika terjadi kebocoran cadangan basis data atau salah konfigurasi akses penyimpanan objek, penyerang tidak boleh dapat membaca informasi finansial tersebut maupun memindahkan ciphertext milik satu hotel ke rekaman hotel lain.

Selain itu, pengelola sistem StokVault membutuhkan **siklus hidup kunci** yang terkendali: pembangkitan kunci kuat, penyimpanan di luar repository, **rotasi berkala** tanpa memutus pembacaan data historis, serta **pencabutan (*revocation*)** darurat bila kunci diduga bocor.

### B.2 Perbandingan Alternatif Desain (Bagian B)

| Kriteria | **Alternatif 1: HKDF-SHA256 + AES-256-GCM + KeyRingManager (Dipilih)** | Alternatif 2: AES-256-CBC + HMAC-SHA256 (Kunci Statis) | Alternatif 3: Enkripsi Asimetris Langsung RSA-OAEP |
| :--- | :--- | :--- | :--- |
| **Kerahasiaan & Integritas** | AEAD terpadu (AES-256-GCM, Auth Tag 128-bit) dengan AAD kontekstual | Membutuhkan dua primitif terpisah; rawan kesalahan *encrypt-then-mac* & *padding oracle* | Tidak memiliki autentikasi konteks/AAD bawaan yang setara AEAD |
| **Isolasi kunci per tenant & record** | **Ya** — HKDF-SHA256 menurunkan DEK 256-bit unik per `(hotelId, resourceType, resourceId, salt)` | **Tidak** — satu kunci global dipakai seluruh record | Tidak praktis untuk multi-tenant & dokumen besar |
| **Batas ukuran payload** | Bebas (streaming/block besar efisien) | Bebas | Sangat terbatas oleh ukuran modulus RSA |
| **Rotasi & pencabutan kunci** | **Bawaan** (`ACTIVE` → `ROTATED` decrypt-only → `REVOKED` fail-closed + `reEncryptVaultRecord`) | Tidak tersedia tanpa re-desain | Sulit mengelola rotasi massal tanpa *envelope encryption* |
| **Kinerja** | Sangat cepat (hardware AES-NI / OpenSSL) | Cepat | Lambat untuk enkripsi/dekripsi berulang |
| **Keputusan** | **DIPILIH** — aman, terisolasi per hotel, siap rotasi & pencabutan | Ditolak — lebih kompleks & rawan salah implementasi | Ditolak — tidak cocok untuk enkripsi payload aplikasi |

### B.3 Pengelolaan Siklus Hidup Kunci (`src/utils/key-manager.ts`)

| Tahap | Mekanisme Implementasi | Jaminan Keamanan |
| :--- | :--- | :--- |
| **1. Pembangkitan (*Generation*)** | `generateKeyEntry()` menggunakan `crypto.randomBytes(32)` (256-bit CSPRNG), `keyId` unik (`<prefix>-v<n>-<uuid8>`), `version` inkremental, dan `expiresAt` (default TTL 90 hari). | Kunci berentropi tinggi; tidak pernah memakai kunci statis, tanggal, atau kata sandi manusia. |
| **2. Penyimpanan (*Storage*)** | `KeyRingManager.fromEnv("STOKVAULT_VAULT_KEYRING")` memuat JSON konfigurasi kunci yang divalidasi ketat dengan Zod (maksimal 1 kunci `ACTIVE`, tanpa duplikat ID/versi). Tidak ada kunci di repo/kode. | `listMetadata()` hanya mengembalikan `keyId`, `version`, `status`, dan `keyFingerprint` (SHA-256 terpotong); **`keyHex` tidak pernah bocor ke log/UI**. |
| **3. Rotasi (*Rotation*)** | `rotateKey()` menurunkan kunci `ACTIVE` lama ke status `ROTATED` (masih dapat **mendekripsi** data lama, tetapi tidak dipakai untuk enkripsi baru), lalu membuat kunci `ACTIVE` baru (`version + 1`). `reEncryptVaultRecord()` memigrasikan record lama ke kunci terbaru dengan `salt` dan `iv` baru. | Zero-downtime rotation; rekaman historis tetap terbaca sambil membatasi *blast radius* kunci lama. |
| **4. Pencabutan (*Revocation*)** | `revokeKey(keyId, reason)` mengubah status kunci menjadi `REVOKED`, mencatat `revokedAt` + alasan, dan melakukan *zeroization* (`Buffer.fill(0)`) best-effort di memori. | Fail-closed: `getKeyForDecryption()` melempar `KeyRevokedError` dan menolak enkripsi maupun dekripsi dengan kunci tercabut. |

### B.4 Parameter Kriptografi & AAD (Bagian B)

- **Key Derivation:** `HKDF-SHA256` (RFC 5869) dengan `salt` acak **128-bit (16 byte)** per record dan `info` berisi `StokVault:consignment-vault-dek:v1`, `hotelId`, `resourceType`, `resourceId`, `keyId`, dan `v<version>`.
- **Enkripsi Terautentikasi:** `AES-256-GCM` dengan:
  - **IV/Nonce:** **96-bit (12 byte)** acak dari CSPRNG pada setiap enkripsi (tidak pernah diulang).
  - **Auth Tag:** **128-bit (16 byte)** penuh.
  - **AAD:** `${hotelId}:${resourceType}:${resourceId}:${keyId}:v${keyVersion}` — memblokir *ciphertext transplantation attack* lintas hotel maupun lintas ID pembayaran.
- **Pembersihan memori:** Buffer `dek` dan salinan `keyMaterial` dibersihkan (`fill(0)`) di blok `finally` setiap operasi enkripsi/dekripsi.
- **Berkas implementasi:** `project/src/utils/key-manager.ts`, `project/src/utils/vault-crypto.ts`, `project/src/lib/vault-service.ts`.
- **Berkas uji:** `project/tests/crypto/bagian-b-vault.test.ts` (9 skenario: 4 positif + 5 negatif).

---

## Kebijakan Rahasia & Data Uji

1. Tidak ada kunci privat (`*.pem`), token, kata sandi, secret produksi, atau data pribadi nyata di dalam repository.
2. Seluruh variabel rahasia didokumentasikan tanpa nilai di `project/.env.example`.
3. Seluruh pengujian otomatis membangkitkan pasangan kunci Ed25519 dan keyring AES-256-GCM secara **efemeral saat runtime** menggunakan data sintetis.

---

## Catatan Kompatibilitas Legacy (`v0.2`)

Modul `project/src/utils/crypto.ts` (HMAC-SHA256) tetap dipertahankan untuk menjaga kompatibilitas pengujian regresi `v0.2` (`src/utils/crypto.test.ts`) serta mengekspor skema `TransactionPayloadSchema`. Alur utama `lockDeliveryAction` pada `v0.3` **tidak lagi** memanggil HMAC-SHA256 dan telah bermigrasi penuh ke tanda tangan digital asimetris Ed25519.
