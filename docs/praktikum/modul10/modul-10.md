# Dokumen Teknis Modul 10 — Rancangan Autentikasi, Otorisasi, dan Keamanan Akses

- **Nama/NIM**   : Ni Putu Haruka Ikeda / 105224039
- **Repositori** : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Aplikasi**   : LockFaktur / StokVault (`Product`, `Transaction`, `Invoice`, & `Payment`)

---

## 1. Matriks Akses Produk

Peran mengacu pada `User.role` di [prisma/schema.prisma](../../../prisma/schema.prisma) dan [src/types/index.ts](../../../src/types/index.ts) (`BUYER` untuk mitra hotel, `SELLER` untuk pemasok `CV. Alam Zempol`), ditambah peran **Tamu** (belum terautentikasi) serta `ADMIN` (administrator platform).

| Izin (`resource:aksi`) | Tamu | `BUYER` (Mitra Hotel) | `SELLER` (Pemasok) | `ADMIN` (Platform) |
| :--- | :---: | :---: | :---: | :---: |
| `product:read_public` (`GET /api/v1/products`, `/katalog` dengan `isActive: true`) | Ya | Ya | Ya | Ya |
| `product:read_inactive` (produk `isActive: false` / internal supplier) | 404 | 404 | Ya | Ya |
| `product:create` (`POST /api/v1/products` / `createProduct`) | 401 | 403 | Ya | Ya |
| `product:update` (`PATCH /api/v1/products/{id}` / `updateProduct`) | 401 | 403 | Ya | Ya |
| `product:delete` (`DELETE /api/v1/products/{id}` / `deleteProduct`) | 401 | 403 | Ya | Ya |
| `product_history:read` (`GET /api/v1/products/{id}/transaction-items`) | 401 | 403 | Ya | Ya |
| `transaction:create` (`createHotelOrder`) | 401 | Ya | 403 | Ya |
| `transaction:read_own` (transaksi milik `hotelId` / `supplierId` sendiri) | 401 | Ya | Ya | Ya |
| `transaction:read_other` (transaksi milik hotel / supplier lain) | 401 | 404 | 404 | Ya |
| `transaction:ship` (`updateDeliveryStatusAction`) | 401 | 403 | Ya | Ya |
| `delivery:lock` & `stock:opname` (kunci penerimaan & hitung `remainingStock`) | 401 | Ya | 403 | Ya |
| `payment:confirm` (konfirmasi `Invoice` & `Payment`) | 401 | Ya | 403 | Ya |

> **Catatan kondisi kode saat ini:** Pengecekan sesi dan peran baru diterapkan pada Server Actions ([src/app/actions/catalog.ts](../../../src/app/actions/catalog.ts) dan [src/actions/transactions.ts](../../../src/actions/transactions.ts)) melalui `getSessionUser()` dan `isAuthorized()`. Route Handler `/api/v1/products/**` belum menegakkan status `401` dan `403` sesuai matriks di atas.

---

## 2. Aturan Kepemilikan Data

- **Data yang hanya boleh dibaca atau diubah pemiliknya:**
  - **Resource `Product`:** operasi tulis (`POST`, `PATCH`, `DELETE` pada `/api/v1/products/**`), produk berstatus `isActive: false`, serta riwayat pemakaian produk lintas transaksi (`GET /api/v1/products/{id}/transaction-items`) hanya boleh diakses/diubah oleh pemasok pemilik katalog.
  - **Resource `Transaction`, `TransactionItem`, `Invoice`, `Payment`, dan `AuditEvent`:** data pesanan konsinyasi, jumlah stok tersisa (`remainingStock`), tagihan bulanan, serta bukti pembayaran (`receiptStorageKey`) bersifat privat per mitra hotel dan pemasok terkait, sehingga tidak boleh diakses oleh hotel pesaing.
- **Nama kolom yang menyimpan pemilik di [prisma/schema.prisma](../../../prisma/schema.prisma):**
  - **`supplierId`** — kolom kepemilikan organisasi pemasok pada model `Product`, `Transaction`, dan `User`.
  - **`hotelId`** — kolom kepemilikan organisasi mitra hotel pada model `Transaction` dan `User`.
  - **`createdById`** (`Transaction`), **`countedById`** (`TransactionItem`), **`processedById`** (`Payment`), serta **`actorId`** (`AuditEvent`) — kolom kepemilikan/aktor tingkat individu (`User.id`).
- **Peran yang boleh melewati aturan kepemilikan (*ownership bypass*):**
  - **Pada skema peran saat ini (`SELLER` | `BUYER`):** peran **`SELLER`** (pemasok utama `CV. Alam Zempol`) boleh membaca seluruh transaksi lintas hotel melalui `getSupplierDashboardData()` ([src/lib/transactions.ts](../../../src/lib/transactions.ts)), tetapi tetap terbatas pada cakupan `supplierId`-nya.
  - **Untuk skenario multi-tenant penuh:** peran **`ADMIN`** (administrator platform) ditetapkan sebagai peran yang boleh melewati batasan kepemilikan `supplierId` maupun `hotelId`, dengan setiap akses dicatat ke `AuditEvent`.

---

## 3. Perbedaan Status `401`, `403`, dan `404`

| Kode Status | Makna | Kondisi Penerapan | Contoh Endpoint Produk |
| :--- | :--- | :--- | :--- |
| **`401 Unauthorized`** | *Unauthenticated* — identitas klien belum diketahui (cookie sesi tidak ada, format token salah, tanda tangan tidak valid, atau kedaluwarsa). | Klien wajib melakukan autentikasi terlebih dahulu sebelum izinnya dapat dievaluasi. | `POST /api/v1/products` dipanggil oleh klien tanpa cookie `session_id` atau dengan token sesi yang sudah melewati masa berlaku (`> 24 jam`). |
| **`403 Forbidden`** | *Unauthorized* — pengguna sudah terautentikasi dan sesinya valid, tetapi peran atau kepemilikannya tidak diizinkan menjalankan aksi tersebut. | Melakukan login ulang dengan akun yang sama tetap ditolak karena hak akses tidak mencukupi. | `DELETE /api/v1/products/{id}` dipanggil oleh akun yang sudah login dengan peran `BUYER` (`hotel@grandhyatt.com`); hanya `SELLER` pemilik `supplierId` yang diizinkan menghapus produk. |
| **`404 Not Found`** | *Resource Not Found* (atau *concealed*) — resource tidak ditemukan di basis data, atau sengaja disembunyikan agar tidak membocorkan keberadaan ID milik tenant lain. | Resource memang tidak ada, atau akses lintas-pemilik pada data privat yang keberadaannya harus dirahasiakan. | `GET /api/v1/products/{id}` dipanggil dengan ID CUID yang tidak ada di tabel `Product` (sudah ditangani `notFoundProblem` di [lib/api/problem.ts](../../../lib/api/problem.ts)), atau saat `BUYER` meminta detail produk `isActive: false` milik pemasok. |

---

## 4. Mengapa Pemeriksaan di `proxy.ts` Tidak Cukup (Studi Kasus **CVE-2025-29927**)

Pada Next.js 16, konvensi `proxy.ts` menggantikan `middleware.ts` untuk menangani redirect, rewrite, atau modifikasi header sebelum permintaan selesai. Sesuai dokumentasi resmi Next.js 16, `proxy.ts` hanya ditujukan untuk pemeriksaan cepat (*optimistic checks*) dan **tidak** dirancang sebagai solusi manajemen sesi atau otorisasi utama.

Risiko mengandalkan lapisan ini sebagai satu-satunya pengamanan terlihat jelas pada kerentanan **CVE-2025-29927** (CVSS **9.1 / Critical**):

1. **Akar masalah:** Untuk mencegah *infinite loop* saat melakukan redirect atau render internal, Next.js menggunakan header internal `x-middleware-subrequest`. Pada versi sebelum tambalan (`12.3.5`, `13.5.9`, `14.2.25`, `15.2.3`), khususnya pada deployment *self-hosted* (`next start` atau `output: standalone`), server mempercayai header `x-middleware-subrequest` yang dikirim langsung oleh klien eksternal.
2. **Mekanisme bypass:** Penyerang dapat menyisipkan header `x-middleware-subrequest` pada permintaan HTTP sehingga Next.js menganggap permintaan tersebut sebagai sub-permintaan internal dan **melewati eksekusi middleware/`proxy.ts` sepenuhnya**.
3. **Dampak pada LockFaktur / StokVault:** Jika validasi sesi (`session_id`) atau pengecekan peran (`SELLER`/`BUYER`) hanya diletakkan di `proxy.ts`, penyerang tetap bisa mengakses langsung Route Handler seperti `POST /api/v1/products` atau `DELETE /api/v1/products/{id}` tanpa terblokir.
4. **Solusi (*Defense in Depth*):** Pemeriksaan autentikasi, peran, dan kepemilikan (`supplierId`/`hotelId`) wajib tetap dijalankan langsung di **Route Handler**, **Server Action**, dan **Data Access Layer** yang memanggil basis data.

---

## 5. Tiga Risiko Awal Autentikasi & Otorisasi (OWASP A01:2025 / A07:2025) dan Rencana Mitigasinya

1. **Endpoint REST `/api/v1/products/**` belum memiliki verifikasi sesi dan otorisasi (`A01:2025 – Broken Access Control`)**
   - **Temuan kode:** Pada [src/app/api/v1/products/route.ts](../../../src/app/api/v1/products/route.ts), [src/app/api/v1/products/[id]/route.ts](../../../src/app/api/v1/products/%5Bid%5D/route.ts), dan [src/app/api/v1/products/[id]/transaction-items/route.ts](../../../src/app/api/v1/products/%5Bid%5D/transaction-items/route.ts), handler `POST`, `PATCH`, `DELETE`, serta endpoint riwayat `transaction-items` belum memanggil `getSessionUser()` atau mengecek peran `SELLER` dan `supplierId` (selain itu `POST` masih menerima `supplierId` dari body JSON klien).
   - **Rencana mitigasi:**
     - Tambahkan guard sesi dan peran pada setiap handler mutasi dan endpoint privat (`401` bila belum login, `403` bila `role !== "SELLER"`).
     - Ambil `supplierId` dari sesi pengguna terautentikasi di server, bukan dari payload permintaan.
     - Batasi kueri `update` dan `delete` dengan klausa kepemilikan `where: { id, supplierId }`.

2. **Potensi IDOR pada rute dinamis `/hotel/[id]` dan `/transactions/[id]` (`A01:2025 – Broken Access Control`)**
   - **Temuan kode:** Rute [src/app/hotel/[id]/page.tsx](../../../src/app/hotel/%5Bid%5D/page.tsx) dan [src/app/transactions/[id]/page.tsx](../../../src/app/transactions/%5Bid%5D/page.tsx) dapat dirender berdasarkan parameter URL `[id]` tanpa memverifikasi sesi login maupun pencocokan `user.hotelId` / `supplierId`. Selain itu, `isAuthorized()` pada [src/lib/access-control.ts](../../../src/lib/access-control.ts) baru memeriksa peran secara umum tanpa menerima ID pemilik resource.
   - **Rencana mitigasi:**
     - Wajibkan pemeriksaan `getSessionUser()` dan pencocokan kepemilikan (`hotelId` untuk `BUYER`, `supplierId` untuk `SELLER`) sebelum memuat data halaman atau API detail.
     - Perluas helper otorisasi agar menerima target kepemilikan resource, dan kembalikan `notFound()` (`404`) ketika pengguna mengakses ID milik tenant lain.

3. **Sesi HMAC *stateless* tanpa *revocation* & autentikasi berbasis daftar demo statis (`A07:2025 – Authentication Failures`)**
   - **Temuan kode:** Pada [src/lib/session.ts](../../../src/lib/session.ts) dan [src/actions/auth.ts](../../../src/actions/auth.ts), token sesi `sv_sess_{userId}_{issuedAt}_{hmac}` diverifikasi secara *stateless* tanpa tabel sesi di basis data, sehingga `logoutAction()` hanya menghapus cookie di browser dan token yang sempat bocor tetap sah hingga 24 jam. Selain itu, login masih mencocokkan kredensial ke array statis `demoUsers` / `demoPasswordHashes` tanpa pembatasan percobaan gagal (*rate limiting*).
   - **Rencana mitigasi:**
     - Simpan sesi aktif pada tabel `Session` di PostgreSQL agar mendukung *server-side revocation* saat logout, rotasi token, atau perubahan kata sandi.
     - Wajibkan `SESSION_SECRET` / `AUTH_SECRET` statis melalui environment variable dan autentikasi langsung ke tabel `User` di Prisma.
     - Terapkan *rate limiting* dan penguncian sementara terhadap percobaan login gagal berulang (*brute-force* / *credential stuffing*).

---

## 6. Pilihan Pustaka Autentikasi: **Better Auth 1.x**

Untuk aplikasi **LockFaktur / StokVault**, pustaka yang dipilih adalah **Better Auth 1.x** (dibanding Auth.js v5) dengan dua alasan berikut:

1. **Dukungan TypeScript penuh untuk field domain kustom (`role`, `supplierId`, `hotelId`) bersama Prisma**  
   Skema `User` pada [prisma/schema.prisma](../../../prisma/schema.prisma) menyimpan atribut bisnis khusus (`role`, `supplierId`, `hotelId`) yang perlu tersedia di Server Components, Server Actions, dan Route Handlers. Better Auth 1.x menyediakan konfigurasi *additional fields* dengan inferensi tipe otomatis dari ujung ke ujung, sehingga tidak memerlukan deklarasi *module augmentation* manual (`next-auth.d.ts`) yang rawan tidak sinkron seperti pada Auth.js v5.
2. **Sesi berbasis database & alur autentikasi Email/Password siap pakai**  
   LockFaktur / StokVault bertumpu pada PostgreSQL + Prisma 7 (`@prisma/adapter-pg`) serta autentikasi kredensial email–kata sandi internal (bukan sekadar OAuth pihak ketiga). Better Auth 1.x secara bawaan mendukung sesi tersimpan di database (termasuk *session revocation* untuk menutup risiko `A07:2025`), alur email/kata sandi, dan *rate limiting* di atas Prisma adapter — sedangkan Auth.js v5 secara default menggunakan JWT *stateless* dan menuntut implementasi manual untuk alur kredensial serta manajemen pencabutan sesi di database.
