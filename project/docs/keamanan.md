# Dokumentasi Keamanan Aplikasi — StokVault / LockFaktur (v0.3)

Dokumen ini mendokumentasikan mekanisme autentikasi, matriks kontrol akses berbasis peran (*Role-Based Access Control* / RBAC), kontrol kepemilikan objek, pemetaan risiko **OWASP Top 10:2025**, mitigasi yang telah diterapkan, laporan pengujian keamanan, keterbatasan implementasi, serta risiko residual yang akan ditangani pada *Final Project*.

---

## 1. Arsitektur Autentikasi & Pengelolaan Sesi

1. **Penyedia Autentikasi Utama (Server-Side):** Menggunakan **Better Auth** (`better-auth@1.7.30`) dengan adapter PostgreSQL (`@prisma/adapter-pg` + Prisma ORM `7.10.1`) yang dikonfigurasi pada `lib/auth.ts`.
   - Metode masuk: email dan kata sandi (`minPasswordLength: 8`, `maxPasswordLength: 128`).
   - Penyimpanan sesi persisten pada tabel `session`, `account`, dan `verification` di PostgreSQL (`prisma/schema.prisma`).
   - Cookie sesi (`better-auth.session_token`) dikelola dengan atribut keamanan **`HttpOnly`** dan **`SameSite=Lax`** melalui plugin `nextCookies()`.
   - Field sensitif (`role`, `supplierId`, `hotelId`) ditetapkan dengan **`input: false`** sehingga klien tidak dapat menyuntikkan peran atau tenant saat registrasi.
2. **Data Access Layer (`lib/dal.ts`):**
   - `ambilSesi()` memvalidasi sesi di server per permintaan menggunakan `auth.api.getSession({ headers: await headers() })` (di-memoize per render dengan `React.cache`).
   - `sesiWajib()` memaksa redirect ke `/masuk` bagi rute halaman terproteksi (`/dasbor`).
   - Pemetaan peran di server: peran basis data `"ADMIN"` dipetakan ke `"ADMIN"`, sedangkan peran terautentikasi lainnya (`"BUYER"`, `"SELLER"`, `"PENGGUNA"`) dipetakan ke `"PENGGUNA"` pada lapisan otorisasi `lib/otorisasi.ts`.
3. **Perlindungan Lapisan Routing (`src/proxy.ts`):**
   - Memeriksa keberadaan cookie sesi untuk pola `/dasbor/:path*` dan `/admin/:path*` lalu mengarahkan ke `/masuk` bila tidak ada.
   - Karena pengecekan proxy bersifat *optimistic*, setiap halaman terproteksi, Route Handler API, dan Server Action tetap memvalidasi sesi dan izin secara penuh di sisi server (*defense in depth*).
4. **Konfigurasi Rahasia:**
   - Variabel lingkungan (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `SESSION_SECRET`, `STOKVAULT_SECRET_KEY`, `CUACA_API_URL`, `CUACA_API_KEY`) tidak disimpan di repository; contoh tanpa nilai rahasia tersedia di `project/.env.example`.

---

## 2. Matriks Hak Akses RBAC (`lib/otorisasi.ts`)

Sistem menerapkan prinsip ***deny-by-default***: fungsi `boleh(pengguna, izin)` selalu mengembalikan `false` apabila `pengguna` bernilai `null`/`undefined` atau perannya tidak terdaftar secara eksplisit dalam peta `IZIN`.

| Izin / Operasi (`resource:aksi`) | Endpoint / Server Action / Rute | Tamu (Tanpa Sesi) | `PENGGUNA` (`BUYER` / `SELLER`) | `ADMIN` | Penegakan Server & Respons |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `katalog:baca-publik` | `GET /api/v1/products`, `GET /api/v1/products/[id]`, `/katalog` | Ya | Ya | Ya | Publik untuk menampilkan katalog umum CV. Alam Zempol |
| `cuaca:baca-publik` | `GET /api/v1/cuaca`, `KartuCuaca` | Ya | Ya | Ya | Publik (`Cache-Control: no-store`), tidak membaca data tenant |
| `item:baca-milik` | `/dasbor`, `GET /api/v1/items/[id]` | 401 / Redirect `/masuk` | Ya (milik sendiri) | Ya (semua) | `sesiWajib()` / `ambilSesi()` + `cakupanItem(p)` (`404` lintas pemilik) |
| `item:buat` | `buatItem`, `createProduct`, `POST /api/v1/products` | 401 / Error sesi | 403 / Error izin | Ya (201) | `ambilSesi()` + `boleh(p, "item:buat")`; `pemilikId` diisi dari `p.id` |
| `item:ubah` | `updateProduct`, `PATCH /api/v1/products/[id]`, `PATCH /api/v1/items/[id]` | 401 / Error sesi | 403 / Error izin | Ya (200) | `ambilSesi()` + `boleh(p, "item:ubah")` + `cakupanItem(p)` |
| `item:hapus` | `hapusItem`, `deleteProduct`, `DELETE /api/v1/products/[id]`, `DELETE /api/v1/items/[id]` | 401 / Error sesi | 403 / Error izin | Ya (204) | `ambilSesi()` + `boleh(p, "item:hapus")` + `hapusItemMilik(p, id)` |
| `item:kelola-semua` | `cakupanItem(p)` → `{}` | Ditolak | Dibatasi `{ pemilikId: p.id }` | Ya | Didefinisikan di `lib/otorisasi.ts` |
| `transaksi:lihat-riwayat` | `GET /api/v1/products/[id]/transaction-items` | 401 | 403 | Ya (200) | `ambilSesi()` + `boleh(p, "transaksi:lihat-riwayat")` |
| `pengguna:lihat` | `GET /api/v1/pengguna` | 401 | 403 | Ya (200) | `ambilSesi()` + `boleh(p, "pengguna:lihat")`, DTO `{ id, name, email, role }` |
| `pengguna:ubah-peran` | CLI server `prisma/jadikan-admin.ts` | Ditolak | Ditolak (`input: false`) | Ya (CLI server) | Tidak ada endpoint publik pengubah peran |

---

## 3. Kontrol Kepemilikan Data (`pemilikId` & Anti-IDOR)

- Model `Product` pada `prisma/schema.prisma` memuat kolom `pemilikId String?` yang berelasi ke `User.id` (`onDelete: Cascade`, `@@index([pemilikId])`).
- Pada pembuatan item (`buatItemMilik` di `lib/layanan/item.ts` dan `POST /api/v1/products`), `pemilikId` **selalu diisi di sisi server dari `p.id`** pada sesi terautentikasi, sehingga nilai `pemilikId` yang mungkin disuntikkan klien diabaikan.
- Fungsi `cakupanItem(p)` pada `lib/otorisasi.ts`:
  - `ADMIN` (`boleh(p, "item:kelola-semua") === true`) → `{}` (dapat melihat/mengelola seluruh item).
  - `PENGGUNA` → `{ pemilikId: p.id }` (seluruh kueri baca/ubah/hapus dibatasi pada baris milik pengguna tersebut).
- Pada `GET /api/v1/items/[id]`, permintaan dari `PENGGUNA B` terhadap `item` milik `PENGGUNA A` mengembalikan **`404 Not Found`** (bukan `403`) guna mencegah kebocoran informasi keberadaan ID (*ID enumeration*).
- Makna kode status penolakan:
  - **`401 Unauthorized`**: Belum terautentikasi atau cookie sesi tidak valid/kedaluwarsa.
  - **`403 Forbidden`**: Terautentikasi dengan sesi valid, tetapi peran tidak memiliki izin.
  - **`404 Not Found`**: Resource tidak ditemukan atau berada di luar cakupan kepemilikan pengguna.

---

## 4. Identifikasi Risiko & Pemetaan OWASP Top 10:2025

Berikut 7 kategori **OWASP Top 10:2025** yang paling relevan dengan produk StokVault / LockFaktur (melebihi syarat minimum 5 kategori):

| Kode OWASP 2025 | Kategori Risiko | Ancaman pada StokVault | Kontrol Mitigasi & Alasan Pemilihan | Bukti Implementasi |
| :--- | :--- | :--- | :--- | :--- |
| **A01:2025** | Broken Access Control | Pengguna tanpa sesi atau `PENGGUNA` biasa menambah/mengubah/menghapus produk, membaca riwayat transaksi, mengakses daftar pengguna, atau melakukan IDOR pada item milik pengguna lain. | *Deny-by-default* RBAC (`boleh()`), pengecekan sesi & izin di setiap Route Handler dan Server Action, serta filter kepemilikan `cakupanItem(p)` di query Prisma (`404` lintas pemilik). Mencegah *broken access* walau klien mem-bypass UI atau `proxy.ts`. | `lib/otorisasi.ts`, `lib/layanan/item.ts`, `src/app/api/v1/products/route.ts`, `src/app/api/v1/products/[id]/route.ts`, `src/app/api/v1/products/[id]/transaction-items/route.ts`, `src/app/api/v1/items/[id]/route.ts`, `src/app/api/v1/pengguna/route.ts`, `src/app/dasbor/actions.ts` |
| **A02:2025** | Security Misconfiguration | Kebocoran stack trace atau struktur database pada respons error, cookie sesi tanpa atribut keamanan, atau kredensial/cookie ikut ter-commit ke repository. | Standardisasi error RFC 9457 (`application/problem+json`) tanpa stack trace, cookie `HttpOnly; SameSite=Lax` via Better Auth, `.env*` dan `*cookie*.txt` di `.gitignore`, serta template `.env.example` tanpa nilai rahasia. | `lib/api/problem.ts`, `lib/auth.ts`, `project/.gitignore`, `project/.env.example` |
| **A03:2025** | Software Supply Chain Failures | Risiko kerentanan pada dependensi pihak ketiga (mis. framework Next.js, ORM, library auth). | Versi paket terkunci di `package-lock.json`, penggunaan Next.js `16.4.6` (setelah perbaikan bypass middleware CVE-2025-29927), `better-auth@1.7.30`, serta inventarisasi SBOM CycloneDX awal. | `project/package.json`, `project/package-lock.json`, `project/security/sbom.cdx.json` |
| **A05:2025** | Injection | SQL Injection melalui filter pencarian `q` pada `GET /api/v1/products` atau manipulasi parameter `[id]` pada endpoint detail/hapus. | Seluruh kueri menggunakan Prisma ORM terparameterisasi (`contains`, `where`), tanpa `$queryRawUnsafe`. Parameter `[id]` divalidasi ketat dengan Zod `cuidIdSchema` sebelum menyentuh database. | `lib/validations.ts`, `lib/api/problem.ts` (`parseIdParam`), `src/app/api/v1/products/route.ts` |
| **A06:2025** | Insecure Design | *Resource exhaustion* akibat permintaan list tanpa batas pagination, atau integritas data transaksi rusak akibat produk yang dirujuk transaksi ikut terhapus. | Pembatasan `batas` pagination `1..50` di Zod `productListQuerySchema`, integritas relasi `onDelete: Restrict` pada `TransactionItem` (`409 Conflict`), serta penguncian tanda tangan SHA-256 pada data penerimaan stok. | `lib/validations.ts`, `prisma/schema.prisma`, `src/app/api/v1/products/[id]/route.ts`, `src/utils/crypto.ts` |
| **A07:2025** | Authentication Failures | Pemalsuan peran saat pendaftaran (`role: "ADMIN"`), penggunaan sesi palsu/kedaluwarsa, atau kebocoran `passwordHash` pada respons API pengguna. | Better Auth dengan tabel `session` PostgreSQL, `input: false` pada `role`/`supplierId`/`hotelId`, validasi panjang kata sandi `8..128`, DTO minimal `{ id, name, email, role }` di `GET /api/v1/pengguna`, serta `scrypt` (`N=16384, r=8, p=1`) + `timingSafeEqual` pada utilitas kata sandi. | `lib/auth.ts`, `lib/dal.ts`, `src/app/api/v1/pengguna/route.ts`, `src/lib/password.ts` |
| **A10:2025** | Mishandling of Exceptional Conditions | Layanan cuaca eksternal Open-Meteo timeout, mengembalikan HTTP 5xx, atau mengubah format JSON sehingga aplikasi crash atau membocorkan error mentah. | Timeout eksplisit `AbortSignal.timeout(3000)`, validasi skema respons eksternal dengan Zod, penanganan `null` pada `ambilCuaca()`, status RFC 9457 `503 Service Unavailable` pada `GET /api/v1/cuaca`, serta fallback UI anggun (`role="status"`) pada `KartuCuaca`. | `lib/eksternal/cuaca.ts`, `src/app/api/v1/cuaca/route.ts`, `src/components/KartuCuaca.tsx`, `src/app/katalog/error.tsx` |

---

## 5. Laporan Pengujian Keamanan & Fungsional

Seluruh pengujian menggunakan **data sintetis** (`a@contoh.test`, `b@contoh.test`, `admin@contoh.test`, item uji tiruan) pada lingkungan pengujian lokal dan basis data terisolasi **`produk_test`** (bukan data pribadi nyata maupun database produksi).

| ID Uji | Kategori | Skenario | Hasil yang Diharapkan | Hasil Aktual | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| SEC-01 | Tanpa Sesi (401) | `POST /api/v1/products` tanpa cookie sesi | `401 Unauthorized` (`application/problem+json`), `revalidateTag` tidak dipanggil | `401 Unauthorized`, `application/problem+json`, `revalidateTag` tidak dipanggil (`tests/api/product.test.ts`) | PASS |
| SEC-02 | Tanpa Sesi (401) | `PATCH` & `DELETE /api/v1/products/[id]` tanpa cookie sesi | `401 Unauthorized` (`application/problem+json`) | `401 Unauthorized`, `application/problem+json` (`tests/api/product-id.test.ts`) | PASS |
| SEC-03 | Tanpa Sesi (401) | `GET /api/v1/products/[id]/transaction-items` tanpa cookie sesi | `401 Unauthorized` (`application/problem+json`) | `401 Unauthorized`, `application/problem+json` (`tests/api/product-transaction-items.test.ts`) | PASS |
| SEC-04 | Tanpa Sesi (401) | `DELETE /api/v1/items/[id]` & `GET /api/v1/pengguna` tanpa cookie sesi | `401 Unauthorized` (`application/problem+json`) | `401 Unauthorized`, `application/problem+json` (`tests/api/items-id.test.ts`, `tests/api/aksesitem.test.ts`, `tests/api/pengguna.test.ts`) | PASS |
| SEC-05 | Peran Tidak Sesuai (403) | `PENGGUNA` memanggil `POST /api/v1/products`, `PATCH`/`DELETE /api/v1/products/[id]` | `403 Forbidden` (`application/problem+json`), tidak ada perubahan DB | `403 Forbidden`, `application/problem+json`, `revalidateTag` tidak dipanggil (`tests/api/product.test.ts`, `tests/api/product-id.test.ts`) | PASS |
| SEC-06 | Peran Tidak Sesuai (403) | `PENGGUNA` memanggil `GET /api/v1/products/[id]/transaction-items` | `403 Forbidden` (`application/problem+json`) | `403 Forbidden`, `application/problem+json` (`tests/api/product-transaction-items.test.ts`) | PASS |
| SEC-07 | Peran Tidak Sesuai (403) | `PENGGUNA` memanggil `GET /api/v1/pengguna` | `403 Forbidden` (`application/problem+json`) | `403 Forbidden`, `application/problem+json` (`tests/api/pengguna.test.ts`, `tests/api/aksesitem.test.ts`) | PASS |
| SEC-08 | Peran Tidak Sesuai (403) | `PENGGUNA` (termasuk pemilik A) memanggil `PATCH`/`DELETE /api/v1/items/[id]` & Server Action `buatItem`/`hapusItem` | `403 Forbidden` pada API; `success` undefined & jumlah baris DB tetap utuh pada Server Action | `403 Forbidden` pada API; `success` undefined & sisa baris DB utuh pada Server Action (`tests/api/items-id.test.ts`, `tests/api/aksesitem.test.ts`, `tests/aksi/hapus-item.test.ts`) | PASS |
| SEC-09 | Lintas Pemilik / IDOR (404) | `PENGGUNA B` memanggil `GET /api/v1/items/[id]` milik `PENGGUNA A` | `404 Not Found` (tidak membocorkan keberadaan ID); `PENGGUNA A` mendapat `200 OK` | `PENGGUNA B` mendapat `404 Not Found`; `PENGGUNA A` mendapat `200 OK` (`tests/api/items-id.test.ts`) | PASS |
| SEC-10 | DTO Minimal | `ADMIN` memanggil `GET /api/v1/pengguna` | `200 OK`, hanya field `{ id, name, email, role }`, `passwordHash` tidak bocor | `200 OK`, kunci tepat `["email","id","name","role"]`, `passwordHash` undefined (`tests/api/pengguna.test.ts`) | PASS |
| SEC-11 | Validasi & Injeksi | `GET /api/v1/products?batas=500`, JSON rusak pada `POST`, field tidak valid, ID bukan CUID | `400` / `422` (`application/problem+json`) tanpa stack trace | `400`/`422` `application/problem+json` tanpa stack trace (`tests/api/product.test.ts`, `tests/api/product-id.test.ts`, `tests/api/items-id.test.ts`, `tests/api/product-transaction-items.test.ts`) | PASS |
| SEC-12 | Konflik Integritas Relasi | `DELETE /api/v1/products/[id]` untuk produk yang masih dirujuk `TransactionItem` / SKU duplikat | `409 Conflict` (`application/problem+json`) | `409 Conflict` (`application/problem+json`) (`tests/api/product.test.ts`, `tests/api/product-id.test.ts`) | PASS |
| SEC-13 | Layanan Eksternal | `GET /api/v1/cuaca` saat Open-Meteo sukses, HTTP 503, format berubah, atau `TimeoutError` | `200 OK` (`no-store`) saat valid; `503` Problem Details saat gagal | `200 OK` (`Cache-Control: no-store`) & `503` Problem Details (`tests/api/cuaca.test.ts`, `tests/eksternal/cuaca.test.ts`) | PASS |

**Ringkasan Eksekusi Otomatis Terbaru (Vitest `4.1.12`):** `npm --prefix project run test:run` — **11 test files passed (11/11), 57 tests passed (57/57)**; `npm --prefix project run check` (`tsc --noEmit`) — **exit code 0 (0 errors)**.

> Catatan bukti historis: uji regresi mutasi `cakupanItem` dan validasi `422` pada praktikum sebelumnya terdokumentasi di `project/notes/modul-09-bukti.md` dan `project/notes/modul-10-bukti.md`.

---

## 6. Batasan Etis Pengujian

1. Pengujian hanya dilakukan terhadap aplikasi dan endpoint milik sendiri (`StokVault` / `LockFaktur`) pada lingkungan lokal (`localhost:3000`) dan database uji terisolasi (`produk_test`).
2. Seluruh akun, sesi, dan item yang digunakan adalah data sintetis (tanpa data pribadi nyata).
3. Tidak ada eksploitasi terhadap layanan pihak ketiga termasuk Open-Meteo (kegagalan diuji menggunakan `vi.stubGlobal("fetch")` dan URL invalid).

---

## 7. Keterbatasan Implementasi & Risiko Residual (Rencana Final Project)

1. **Artefak cookie lokal sempat ter-track di riwayat Git:** Pada cabang sebelumnya, berkas `cookie-admin.txt`, `cookie-user.txt`, `cookies-admin.txt`, dan `cookies.txt` sempat tersimpan di Git. Meski telah ditambahkan aturan `*cookie*.txt` di `.gitignore`, berkas tersebut harus dihapus dari tracking (`git rm -f`) dan sesi terkait harus dirotasi/dicabut sebelum rilis final.
2. **Alur transaksi & pembayaran masih sebagian prototipe lokal:** Model `Transaction`, `Invoice`, dan `Payment` sudah tersedia di skema Prisma PostgreSQL, tetapi beberapa tampilan dasbor hotel/penjual masih menggunakan state prototipe klien (`src/App.tsx`). Pada Final Project, seluruh transaksi wajib dipersistensikan di database dengan pemeriksaan kepemilikan tenant (`transaction.hotelId === session.hotelId` atau `transaction.supplierId === session.supplierId`).
3. **Koeksistensi auth Better Auth & utilitas sesi demo lama (`src/actions/auth.ts`):** `src/app/actions/catalog.ts` masih memiliki fallback `getSessionUser()` untuk kompatibilitas unit test Milestone 2. Pada Final Project, jalur sesi demo legacy harus dihapus sepenuhnya sehingga hanya Better Auth yang menjadi sumber kebenaran autentikasi.
4. **Rate limiting & proteksi brute-force:** Belum ada *rate limiter* terdistribusi (mis. Redis / Upstash) pada endpoint `/api/auth/sign-in/email` dan endpoint API publik. Direkomendasikan pada Final Project untuk memitigasi *brute-force* dan penyalahgunaan kuota.
5. **Audit keamanan container & host (Lynis / image scan):** Berkas `security/lynis-*.txt` dan `security/image-scan-*.txt` belum dijalankan di VM Linux/Docker target dan akan dilengkapi pada tahap deployment Final Project.
6. **Cakupan pengujian otomatis:** Pengujian unit/integrasi Vitest dijalankan melalui `npm run test:run` (`tests/**/*.test.ts`). Pengujian *end-to-end* browser menggunakan Playwright untuk alur login, RBAC UI, dan *error boundary* dapat ditambahkan pada Final Project.
7. **HTTP Security Headers & CSRF tambahan:** Header keamanan produksi seperti `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, dan `Referrer-Policy` perlu dikonfigurasi penuh saat deployment HTTPS di Final Project.
