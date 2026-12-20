# Dokumen Teknis Praktikum Modul 11 — Audit Keamanan Aplikasi & OWASP Top 10:2025

- **Nama / NIM**   : Ni Putu Haruka Ikeda / 105224039
- **Repositori**   : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Aplikasi**     : LockFaktur / StokVault (Next.js `16.4.6` + Prisma `7.10.1` + Better Auth `1.7.30`)

---

## 1. Matriks Akses Produk (`PENGGUNA` & `ADMIN`, termasuk Route Handler Modul 8)

Pada [lib/dal.ts](../../lib/dal.ts), peran DB `"ADMIN"` dipetakan ke `"ADMIN"`, sedangkan peran terautentikasi lainnya (`"BUYER"`, `"SELLER"`, `"PENGGUNA"`) dipetakan ke `"PENGGUNA"` untuk lapisan otorisasi di [lib/otorisasi.ts](../../lib/otorisasi.ts).

| Aksi / Operasi | Rute atau Server Action | `PENGGUNA` | `ADMIN` | Aturan Kepemilikan & Penegakan |
| :--- | :--- | :---: | :---: | :--- |
| Daftar / masuk / keluar | `/daftar`, `/masuk`, `daftar`, `masuk`, `keluar` ([src/app/(auth)/actions.ts](../../src/app/%28auth%29/actions.ts)), `/api/auth/[...all]` | Ya | Ya | `role` memiliki `input: false` di [lib/auth.ts](../../lib/auth.ts); `SkemaDaftar` membuang field tambahan. |
| Lihat dasbor & item cakupan | `/dasbor` ([src/app/dasbor/page.tsx](../../src/app/dasbor/page.tsx)) | Ya (milik sendiri) | Ya (semua) | `sesiWajib()` + `daftarItemMilik(p)` memakai `cakupanItem(p)` (`{ pemilikId: p.id }` vs `{}`). |
| Buat item terlingkup | Server Action `buatItem` ([src/app/dasbor/actions.ts](../../src/app/dasbor/actions.ts)) | Ya | Ya | `ambilSesi()` + `boleh(p, "item:buat")`; `buatItemMilik` memaksa `pemilikId: p.id` dari sesi. |
| Hapus item terlingkup | Server Action `hapusItem` ([src/app/dasbor/actions.ts](../../src/app/dasbor/actions.ts)) | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` + `hapusItemMilik(p, id)` memakai `deleteMany({ where: { id, ...cakupanItem(p) } })`. |
| Baca / ubah / hapus item API | `GET`, `PATCH`, `DELETE /api/v1/items/[id]` ([src/app/api/v1/items/[id]/route.ts](../../src/app/api/v1/items/%5Bid%5D/route.ts)) | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` (`401`), validasi CUID (`400`), klausa `cakupanItem(p)` (`404` bila milik pengguna lain). |
| Lihat daftar pengguna | `GET /api/v1/pengguna` ([src/app/api/v1/pengguna/route.ts](../../src/app/api/v1/pengguna/route.ts)) | Ditolak (`403`) | Ya (`200`) | `ambilSesi()` (`401`) + `boleh(p, "pengguna:lihat")` (`403`), DTO `{ id, name, email, role }`. |
| Promosi peran ke `ADMIN` | Skrip CLI [prisma/jadikan-admin.ts](../../prisma/jadikan-admin.ts) | Tidak | Ya (server CLI) | Hanya dijalankan administrator di server melalui `npx tsx prisma/jadikan-admin.ts <email>`. |
| **Modul 8:** Daftar produk katalog | `GET /api/v1/products` ([src/app/api/v1/products/route.ts](../../src/app/api/v1/products/route.ts)), `/katalog` ([src/app/katalog/page.tsx](../../src/app/katalog/page.tsx)) | Ya | Ya | Publik untuk baca katalog (`daftarProductPublik` / filter query Zod); produk nonaktif pada rancangan [modul-10.md](modul10/modul-10.md) dibatasi hanya untuk pemasok/admin. |
| **Modul 8:** Tambah produk master | `POST /api/v1/products` ([src/app/api/v1/products/route.ts](../../src/app/api/v1/products/route.ts)) & `createProduct` ([src/app/actions/catalog.ts](../../src/app/actions/catalog.ts)) | Terbatas (`SELLER` di Server Action) | Ya (rancangan target) | `createProduct` memeriksa `isAuthorized(user, "catalog:write")` (`SELLER`); pada Route Handler `POST /api/v1/products` kode Modul 8/9 belum menegakkan guard sesi/kepemilikan `supplierId` (target mitigasi: wajib `ambilSesi()` + `supplierId` dari sesi). |
| **Modul 8:** Detail / ubah / hapus produk | `GET`, `PATCH`, `DELETE /api/v1/products/[id]` ([src/app/api/v1/products/[id]/route.ts](../../src/app/api/v1/products/%5Bid%5D/route.ts)) & `updateProduct` / `deleteProduct` | Terbatas (`SELLER` di Server Action) | Ya (rancangan target) | Server Action memakai `isAuthorized(..., "catalog:write")`; pada Route Handler `/api/v1/products/[id]` saat ini baru memvalidasi CUID & relasi `transactionItems` (target mitigasi: `ambilSesi()` + filter `supplierId`/`cakupanItem`). |
| **Modul 8:** Riwayat transaksi produk | `GET /api/v1/products/[id]/transaction-items` ([src/app/api/v1/products/[id]/transaction-items/route.ts](../../src/app/api/v1/products/%5Bid%5D/transaction-items/route.ts)) | Ditolak untuk `BUYER` (rancangan) | Ya (rancangan target) | Saat ini baru memvalidasi CUID dan mengembalikan riwayat `transactionItems`; menurut rancangan akses, harus dibatasi ke `SELLER` pemilik `supplierId` / `ADMIN`. |
| **Modul 9:** Cek cuaca eksternal | `GET /api/v1/cuaca` ([src/app/api/v1/cuaca/route.ts](../../src/app/api/v1/cuaca/route.ts)) | Ya | Ya | Publik `no-store`; tidak membaca data privat tenant. |

---

## 2. Pemetaan Titik Masuk Produk ke OWASP Top 10:2025

| Kategori Titik Masuk | Lokasi pada Proyek | Kategori OWASP Top 10:2025 | Penjelasan Risiko |
| :--- | :--- | :--- | :--- |
| **Formulir** | `form-daftar.tsx`, `form-masuk.tsx`, `form-tambah-item.tsx` | **A07:2025 – Authentication Failures** & **A01:2025 – Broken Access Control** | Penyisipan field terlarang (`role: "ADMIN"`, `pemilikId` milik pengguna lain), pesan gagal masuk yang membocorkan eksistensi akun, atau *brute-force*. |
| **Parameter URL** | `[id]` pada `/api/v1/items/[id]`, `/api/v1/products/[id]`, `/hotel/[id]`, `/transactions/[id]` | **A01:2025 – Broken Access Control** & **A05:2025 – Injection** | IDOR (*Insecure Direct Object Reference*) bila `[id]` tidak dicocokkan dengan `pemilikId`/`hotelId`/`supplierId`, serta manipulasi tipe/format parameter ID. |
| **Route Handler** | `/api/v1/pengguna`, `/api/v1/items/[id]`, `/api/v1/products/**`, `/api/v1/cuaca` | **A01:2025 – Broken Access Control** & **A10:2025 – Mishandling of Exceptional Conditions** | Endpoint privat dipanggil tanpa sesi/peran memadai, atau kebocoran stack trace saat layanan eksternal/DB gagal. |
| **Server Action** | `buatItem`, `hapusItem` ([dasbor/actions.ts](../../src/app/dasbor/actions.ts)), `daftar`, `masuk`, `createProduct` | **A01:2025 – Broken Access Control** & **A07:2025 – Authentication Failures** | Pemanggilan langsung endpoint `POST` Server Action yang melewati UI serta `src/proxy.ts` jika pengecekan sesi dan kepemilikan tidak dilakukan di dalam action. |
| **Pencarian & Query List** | `GET /api/v1/products?q=...&halaman=...&batas=...` ([products/route.ts](../../src/app/api/v1/products/route.ts)) | **A05:2025 – Injection** & **A06:2025 – Insecure Design** | Injeksi pada filter pencarian `q` jika memakai query string mentah, serta *resource exhaustion* bila `batas` pagination tidak dibatasi (`productListQuerySchema` membatasi `1..50`). |
| **Dependensi** | `next@16.4.6`, `better-auth@1.7.30`, `prisma@7.10.1`, `@prisma/adapter-pg`, `zod`, `pg` ([package.json](../../package.json)) | **A03:2025 – Software Supply Chain Failures** | Celah pada paket pihak ketiga (contoh historis: bypass middleware `x-middleware-subrequest` pada Next.js sebelum tambalan **CVE-2025-29927**) atau dependensi rentan. |

---

## 3. Skenario Uji Mandiri (A01, A05, dan A02) pada Produk Sendiri

### a. A01:2025 – Broken Access Control (IDOR & Eskalasi Peran)
- **Langkah:** Login sebagai `b@contoh.test` (`PENGGUNA B`), ambil cookie `better-auth.session_token`, lalu coba hapus item milik `a@contoh.test` (`<ITEM_MILIK_A>`) dan akses daftar seluruh pengguna.
- **Payload / Permintaan:**
  ```bash
  curl -i -X DELETE -H "Cookie: better-auth.session_token=<COOKIE_B>" \
    http://localhost:3000/api/v1/items/<ITEM_MILIK_A>

  curl -i -H "Cookie: better-auth.session_token=<COOKIE_B>" \
    http://localhost:3000/api/v1/pengguna
  ```
- **Hasil bila rentan:** `DELETE` mengembalikan `204 No Content` dan item milik `A` terhapus dari basis data; `GET /api/v1/pengguna` mengembalikan `200 OK` beserta daftar seluruh akun.
- **Hasil bila sudah aman:** `DELETE` mengembalikan `404 Not Found` (`application/problem+json`, `"Item tidak ditemukan."`) dengan baris item `A` tetap utuh; `GET /api/v1/pengguna` mengembalikan `403 Forbidden`.

### b. A05:2025 – Injection (Query Pencarian & Parameter ID)
- **Langkah:** Kirim string payload SQL injection ke query `q` pada `GET /api/v1/products` dan ke parameter `[id]` pada `DELETE /api/v1/items/[id]` dengan cookie sesi valid.
- **Payload / Permintaan:**
  ```bash
  curl -i "http://localhost:3000/api/v1/products?q=' OR '1'='1"

  curl -i -X DELETE -H "Cookie: better-auth.session_token=<COOKIE_A>" \
    "http://localhost:3000/api/v1/items/1'%20OR%201=1--"
  ```
- **Hasil bila rentan:** Kueri DB gagal dengan error sintaks SQL PostgreSQL pada respons `500`, atau kondisi `OR '1'='1'` tereksekusi sebagai sintaks SQL sehingga seluruh baris terekspose/terhapus.
- **Hasil bila sudah aman:** `GET /api/v1/products` memproses `q` melalui Prisma `contains` terparameterisasi sebagai teks literal (`200 OK` tanpa error SQL); `DELETE /api/v1/items/...` ditolak oleh validasi `cuidIdSchema` pada `parseIdParam` dengan `400 Bad Request` (`application/problem+json`) sebelum menyentuh basis data.

### c. A02:2025 – Security Misconfiguration (Cookie, Error Exposure, & Konfigurasi)
- **Langkah:** Periksa atribut `Set-Cookie` saat login, kirim payload JSON rusak ke API, dan uji kondisi upstream cuaca gagal (`CUACA_API_URL="https://api.cuaca.invalid"`).
- **Payload / Permintaan:**
  ```bash
  curl -i -X POST http://localhost:3000/api/auth/sign-in/email \
    -H "Content-Type: application/json" \
    -d '{"email":"a@contoh.test","password":"PasswordAman123!"}'

  curl -i -X POST http://localhost:3000/api/v1/products \
    -H "Content-Type: application/json" -d '{rusak'

  curl -i http://localhost:3000/api/v1/cuaca
  ```
- **Hasil bila rentan:** Cookie sesi tidak memiliki flag `HttpOnly`/`SameSite`, respons error menampilkan stack trace atau kredensial/detail internal server, atau berkas `.env` ikut ter-commit ke Git.
- **Hasil bila sudah aman:** Header `Set-Cookie` menyertakan `HttpOnly; SameSite=Lax`, JSON rusak dan kegagalan cuaca mengembalikan Problem Details RFC 9457 (`400` dan `503`) tanpa stack trace, serta `.env` diabaikan oleh `.gitignore`.

---

## 4. Perbedaan `$queryRaw` (Tagged Template) vs `$queryRawUnsafe` (Template Literal)

- **`prisma.$queryRaw` (Tagged Template Literal):**
  - Bentuk: ``prisma.$queryRaw`SELECT ... WHERE name = ${input}` ``.
  - Mekanisme: JavaScript memisahkan array string SQL statis dan daftar nilai interpolasi `${input}`, lalu Prisma mengonversi setiap nilai menjadi **parameter terikat** (`$1`, `$2`, ...) pada *prepared statement* PostgreSQL. Nilai masukan selalu diperlakukan murni sebagai data literal, bukan sintaks SQL.
- **`prisma.$queryRawUnsafe` (Template Literal Biasa):**
  - Bentuk: ``prisma.$queryRawUnsafe(`SELECT ... WHERE name = '${input}'`)``.
  - Mekanisme: JavaScript menggabungkan template literal menjadi **satu string SQL utuh** terlebih dahulu sebelum dikirim ke PostgreSQL, sehingga tanda kutip, titik koma, atau komentar SQL di dalam `input` dapat mengubah struktur kueri (SQL Injection).

- **Contoh masukan yang aman pada `$queryRaw`, tetapi berbahaya pada `$queryRawUnsafe`:**
  ```ts
  const cari = "sabun'; DELETE FROM \"Product\"; --";

  // AMAN: dikirim sebagai parameter $1 = "sabun'; DELETE FROM \"Product\"; --"
  const aman = await prisma.$queryRaw`
    SELECT id, name FROM "Product" WHERE name = ${cari}
  `;

  // BERBAHAYA (SQL Injection): string menjadi
  // SELECT id, name FROM "Product" WHERE name = 'sabun'; DELETE FROM "Product"; --'
  const berbahaya = await prisma.$queryRawUnsafe(
    `SELECT id, name FROM "Product" WHERE name = '${cari}'`,
  );
  ```

---

## 5. Data yang Boleh dan Tidak Boleh Dicatat pada Log Kejadian Keamanan

| Boleh Dicatat pada Log Keamanan | Tidak Boleh Dicatat pada Log Keamanan |
| :--- | :--- |
| Timestamp kejadian (ISO 8601 / UTC) | Kata sandi mentah maupun `passwordHash` |
| Kode/jenis kejadian (`AUTH_LOGIN_FAILED`, `ACCESS_DENIED`, `ITEM_DELETED`) dan status HTTP (`401`/`403`/`404`) | Nilai cookie atau token sesi (`better-auth.session_token`, `session_id`, token verifikasi/reset) |
| Rute / metode HTTP / nama Server Action (`instance`) | Rahasia konfigurasi (`BETTER_AUTH_SECRET`, `SESSION_SECRET`, `DATABASE_URL` beserta kredensial PostgreSQL, API key) |
| `userId` aktor (atau penanda anonim) dan peran terpetakan (`PENGGUNA` / `ADMIN`) | Isi payload permintaan sensitif secara penuh |
| `targetId` / tipe resource (`Product`, `User`) dan nama kelas galat ringkas (mis. `cuaca: gagal TypeError` pada [lib/eksternal/cuaca.ts](../../lib/eksternal/cuaca.ts)) | Stack trace lengkap atau kueri SQL mentah yang bocor ke klien |

---

## 6. Pernyataan Batas Etis Pengujian

1. **Target:** Pengujian keamanan hanya dilakukan terhadap aplikasi dan endpoint milik sendiri (`StokVault` / `LockFaktur` pada proyek praktikum ini), tidak pernah menyasar sistem, domain, atau layanan pihak lain tanpa izin tertulis.
2. **Lingkungan:** Seluruh pengujian otomatis, uji regresi destruktif, dan verifikasi HTTP hanya dijalankan pada lingkungan lokal (`http://localhost:3000`) serta basis data uji terisolasi (`produk_test` melalui `.env.test`), bukan pada server produksi.
3. **Data:** Pengujian hanya menggunakan akun dan data sintetis (misalnya domain `@contoh.test` dan item uji tiruan), tanpa menggunakan kredensial asli atau data pribadi orang lain.
4. **Tindakan bila menemukan celah pada produk orang lain:** Segera menghentikan pengujian pada titik temuan, tidak melakukan eksploitasi lanjutan maupun mengakses, mengubah, mengunduh, atau menghapus data milik pengguna lain, tidak menyebarluaskan eksploit, serta melaporkan temuan secara bertanggung jawab (*responsible disclosure*) kepada pemilik sistem atau dosen/asisten praktikum dengan bukti minimal yang diperlukan untuk perbaikan.
