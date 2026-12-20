# AI Log — StokVault Development

Dokumen ini mencatat penggunaan kecerdasan buatan (AI) selama perencanaan, perancangan antarmuka, pembuatan prompt, dan implementasi kode pada proyek **StokVault**.

---

## Ringkasan Penggunaan AI

* **Model AI yang Digunakan:** Gemini (Google AI) / Claude / ChatGPT / Copilot SDK
* **Tujuan Utama:**
  1. Merumuskan alur bisnis *immutable consignment ledger* antara **CV. Alam Zempol** dan hotel mitra.
  2. Menyusun *Master System Prompt* dalam bahasa Inggris untuk pembuatan antarmuka React + TypeScript + Tailwind CSS.
  3. Memperbaiki masalah antarmuka modal/pop-up dan penyederhanaan alur *delivery* serta penguncian data (*Locked*).
  4. Merancang komponen kriptografi **SHA-256** (`v0.1`), **HMAC-SHA256** (`v0.2`), serta **Ed25519 Digital Signature + Encrypted Consignment Vault & Key Lifecycle Manager** (`v0.3` — Tugas 3) beserta *unit/integration test* otomatis (Vitest).

---

## Catatan Aktivitas & Conversational Prompting

### **1. Tahap Konseptualisasi & Alur Bisnis**
* **Prompt/Instruksi:** Diskusi interaktif mengenai konsep penguncian data (*Locked*), alur *Stock Opname*, kalkulasi tagihan otomatis, serta perizinan *Edit Request Approval* antara Seller dan Hotel.
* **Hasil AI:**
  * Penjelasan alur kerja penguncian data (*Locked*) dari sisi pembeli/hotel untuk mencegah penundaan pembayaran (*payment delay*).
  * Perumusan rumus kalkulasi tagihan otomatis:
    $$\text{Total Tagihan} = (\text{Barang Diterima} - \text{Sisa Stok}) \times \text{Harga Satuan}$$
  * Kesepakatan alur *Fresh Start* (0 data dummy transaksi di awal) di mana dashboard dimuat dari kondisi *empty state* yang bersih.

---

### **2. Tahap Perancangan UI/UX & Refinement Modal**
* **Prompt/Instruksi:** Penyesuaian antarmuka untuk mengatasi modal katalog yang terpotong, penghilangan *scrollbar* ganda, penambahan efek *backdrop blur*, serta pemastian logo **StokVault** sebagai navigasi utama ke halaman Home.
* **Hasil AI:**
  * Penyesuaian komponen `ProductCatalogModal.tsx` menggunakan `max-h-[85vh] overflow-y-auto` dan `backdrop-blur-sm`.
  * Pemisahan fungsi tombol profil pengguna dari navigasi utama.

---

### **3. Tahap Pembuatan Master System Prompt**
* **Prompt/Instruksi:** Menyusun *Master System Prompt* komprehensif dalam bahasa Inggris yang mencakup seluruh kebutuhan teknis, struktur file, konfigurasi server Vite port 3000, serta kredensial akun demo.
* **Hasil AI:**
  * Prompt terstruktur lengkap yang siap digunakan pada AI Coding Assistant.

---

### **4. Tahap Implementasi Kriptografi & Testing (Milestone v0.1)**
* **Prompt/Instruksi:** Penyesuaian tugas kriptografi dasar menggunakan hashing **SHA-256** untuk menjamin integritas data transaksi penerimaan barang yang dikunci (*Immutable Ledger*).
* **Hasil AI:**
  * Pembuatan modul `src/utils/crypto.ts` menggunakan SHA-256 dari `@noble/hashes`.
  * Penyusunan 4 skenario *unit test* otomatis (`src/utils/crypto.test.ts`) dengan 3 uji positif dan 1 uji negatif/manipulasi data.

---

### **5. Tahap Analisis Keamanan Siber & Risk Register (Penanda sec-0.1)**
* **Prompt/Instruksi:** Analisis ancaman STRIDE, penentuan *Trust Boundaries*, Data Flow Diagram (DFD), dan pembuatan *Risk Register* berdasarkan fitur aplikasi StokVault.
* **Hasil AI:**
  * Penyusunan `asset-inventory.md` mencakup 6 aset utama.
  * Pembuatan `dfd.md` dengan 2 *Trust Boundaries* dan ID elemen terstruktur.
  * Identifikasi 10 ancaman spesifik pada `threat-model.md` dengan kategori STRIDE.
  * Penilaian matriks risiko dan penyusunan rencana kontrol 5 risiko prioritas di `risk-register.md` yang dipetakan ke Tugas 2 dan Tugas 3.

---

## Milestone v0.2 — Tanda Tangan Transaksi Terautentikasi

- **AI tool:** Copilot SDK di VS Code.
- **Tujuan:** Mengimplementasikan HMAC-SHA256 di server, validasi payload ketat, nonce CSPRNG, pengikatan konteks AAD, serta pengujian fail-closed.
- **Ringkasan prompt:** Membuat dokumen keputusan `KEPUTUSAN.md`, mengganti hash SHA-256 tanpa kunci dengan HMAC, menambah empat skenario Vitest, menjaga `.env.local` tetap di luar Git, dan mendokumentasikan penggunaan data sintetis.
- **File yang diubah:** `src/utils/crypto.ts`, `src/utils/crypto.test.ts`, `security/KEPUTUSAN.md`, `docs/AI_LOG.md`, `.gitignore`, `.env.example`, `tsconfig.json`, `src/actions/transactions.ts`, `src/App.tsx`, `src/views/HotelDashboardPage.tsx`, dan `src/app/transactions/[id]/page.tsx`.
- **Verifikasi:** `npm run test` lulus (38 tes); suite kriptografi lulus 4/4 tes.

---

## Tugas 3 (v0.3) — Bagian A (Ed25519) & Bagian B (Encrypted Consignment Vault + Key Lifecycle)

- **AI tool:** Antigravity (Gemini Helium High).
- **Tujuan:** Mengintegrasikan mekanisme tanda tangan digital kunci publik **Ed25519** ke alur utama `lockDeliveryAction` (Bagian A) serta membangun fitur **Brankas Bukti Pembayaran Terenkripsi** menggunakan **HKDF-SHA256 + AES-256-GCM** dengan pengelolaan siklus hidup kunci lengkap: pembangkitan, penyimpanan berbasis env tanpa bocor, rotasi, dan pencabutan (Bagian B).
- **Ringkasan perintah/prompt:** Menyusun dan mengimplementasikan spesifikasi Tugas 3 (rubrik R3: A1–A3 dan B1–B4) di atas proyek StokVault tanpa menciptakan algoritma baru, tanpa menyimpan kunci privat/secret di repository, menggunakan data sintetis, melengkapi `KEPUTUSAN.md` (tabel peran kunci, alur data, dan perbandingan ≥2 alternatif), menambahkan uji positif & negatif otomatis untuk Bagian A (≥5 skenario) dan Bagian B (≥2 skenario), serta mencatat penggunaan AI di `AI_LOG.md`.
- **Berkas yang dibuat / diubah:**
  - *Bagian A:* `project/src/utils/digital-signature.ts` (baru), `project/src/actions/transactions.ts` (diubah — migrasi `lockDeliveryAction` dari HMAC ke Ed25519), `project/src/app/transactions/[id]/page.tsx` (diubah — sertifikat verifikasi Ed25519 kunci publik), `project/src/views/HotelDashboardPage.tsx` (diubah — label Ed25519), `project/tests/crypto/bagian-a-ed25519.test.ts` (baru — 9 skenario).
  - *Bagian B:* `project/src/utils/key-manager.ts` (baru), `project/src/utils/vault-crypto.ts` (baru), `project/src/lib/vault-service.ts` (baru), `project/tests/crypto/bagian-b-vault.test.ts` (baru — 9 skenario).
  - *Test regresi yang disesuaikan:* `project/src/actions/transactions.test.ts`, `project/tests/actions/transactions.test.ts`.
  - *Konfigurasi & dokumentasi:* `project/.env.example` (variabel kosong tanpa secret), `project/security/KEPUTUSAN.md`, `project/docs/AI_LOG.md`, `project/docs/TUGAS_3_RINGKASAN.md`.
- **Cara memeriksa:**
  - Pemeriksaan tipe: `npm --prefix project run check` (`tsc --noEmit`) → **exit code 0 (0 error)**.
  - Pengujian otomatis penuh: `npm --prefix project run test:run` → **13 test files passed (13/13), 75 tests passed (75/75)**.
  - Pengujian terfokus kriptografi Tugas 3: `cd project; npx vitest run tests/crypto/bagian-a-ed25519.test.ts tests/crypto/bagian-b-vault.test.ts` → **18/18 lulus** (Bagian A: 9/9, Bagian B: 9/9).

---

## Pernyataan Keamanan & Etika Data

1. **Tanpa kredensial riil:** Tidak ada kunci privat produksi, token, kata sandi riil, atau rahasia produksi yang disimpan di repository.
2. **Penggunaan data sintetis:** Seluruh payload uji, pasangan kunci Ed25519, dan keyring AES-256-GCM pada Vitest dibangkitkan secara efemeral saat runtime menggunakan data sintetis.
3. **Data pribadi:** Tidak ada data pribadi riil yang digunakan dalam kode, pengujian, maupun dokumentasi.
4. **Verifikasi manusia:** Mahasiswa meninjau seluruh kode kriptografi, dokumentasi `KEPUTUSAN.md`, dan hasil pengujian sebelum pengumpulan dan demonstrasi pekan 13.
