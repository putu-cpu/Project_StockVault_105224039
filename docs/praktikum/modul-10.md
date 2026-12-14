# Dokumen Teknis Praktikum Modul 10 — Autentikasi, Otorisasi, dan Keamanan Akses

## Identitas

- **Nama / NIM**        : Ni Putu Haruka Ikeda / 105224039
- **Repositori**        : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Branch**            : `praktikum/modul-10`
- **Aplikasi**          : LockFaktur / StokVault (Next.js `16.4.6` + Prisma `7.10.1` + PostgreSQL)
- **Pustaka Auth**      : `better-auth@1.7.30` (terverifikasi via `npm ls better-auth` dan `package.json`)

---

## 1. Rancangan Autentikasi

Konfigurasi inti autentikasi didefinisikan pada `lib/auth.ts` menggunakan `betterAuth(...)` dengan adaptor Prisma PostgreSQL (`prismaAdapter(prisma, { provider: "postgresql" })`) dan diekspos melalui Route Handler `src/app/api/auth/[...all]/route.ts` (`toNextJsHandler(auth)`).

- **Metode Masuk:** Autentikasi berbasis email dan kata sandi (`emailAndPassword.enabled: true`) pada tabel `user` dan `account` di PostgreSQL.
- **Penyimpanan & Masa Berlaku Sesi:** Sesi disimpan secara persisten di basis data PostgreSQL pada model `Session` (`@@map("session")`) dengan masa berlaku default **7 hari** (`Max-Age=604800`), sehingga mendukung pencabutan sesi di sisi server (*server-side revocation*) saat pengguna keluar (`auth.api.signOut`).
- **Cookie Sesi:** Menggunakan cookie `better-auth.session_token` dengan atribut keamanan **`HttpOnly; SameSite=Lax; Path=/`** (dikelola di Server Action melalui plugin `nextCookies()` sebagai elemen terakhir array `plugins`).
- **Hashing Kata Sandi:** Better Auth menggunakan algoritma **`scrypt`** secara bawaan dengan batas panjang kata sandi **8–128 karakter** (`minPasswordLength: 8`, `maxPasswordLength: 128`), diterapkan baik di konfigurasi Better Auth maupun skema Zod (`SkemaDaftar` dan `SkemaMasuk`).
- **Pembuatan Akun `ADMIN`:** Akun `ADMIN` tidak dapat dibuat dari formulir atau endpoint pendaftaran publik; promosi akun dilakukan secara eksplisit di sisi server melalui skrip CLI `npx tsx prisma/jadikan-admin.ts <email>` yang menggunakan `PrismaPg` + `PrismaClient` untuk memperbarui kolom `user.role` menjadi `"ADMIN"`.
- **Proteksi Injeksi Peran (`input: false` & Zod):**
  - Pada `lib/auth.ts`, `user.additionalFields.role` dikonfigurasi dengan `type: ["BUYER", "SELLER", "ADMIN"]`, `defaultValue: "BUYER"`, `required: false`, dan **`input: false`**, sehingga Better Auth mengabaikan field `role` bila dikirim langsung ke `/api/auth/sign-up/email`.
  - Pada Server Action `daftar` (`src/app/(auth)/actions.ts`), payload divalidasi dengan `SkemaDaftar` (`z.object({ name, email, password })`) sehingga properti tambahan seperti `role` otomatis dibuang sebelum diteruskan ke `auth.api.signUpEmail`.
  - Untuk kredensial login yang gagal (baik gagal validasi Zod maupun `isAPIError`), Server Action `masuk` selalu mengembalikan pesan netral `"Email atau kata sandi salah."` untuk mencegah *account enumeration*.

---

## 2. Matriks Akses & Aturan Kepemilikan Data

### a. Matriks Izin `resource:aksi`

> Matriks berikut juga disalin ke [docs/keamanan.md](../keamanan.md). Pada DAL (`lib/dal.ts`), peran `"ADMIN"` dipetakan menjadi `"ADMIN"`, sedangkan peran pengguna terautentikasi lainnya (`"BUYER"`, `"SELLER"`, `"PENGGUNA"`) dipetakan menjadi `"PENGGUNA"`.

| Izin / Operasi (`resource:aksi`) | Tamu (Belum Masuk) | `PENGGUNA` | `ADMIN` | Penegakan Server & Kode Status |
| :--- | :---: | :---: | :---: | :--- |
| `katalog:baca-publik` (`GET /api/v1/products`, `/katalog`) | Ya | Ya | Ya | Publik |
| `item:buat` (`buatItem` di `/dasbor`) | 401 / Redirect `/masuk` | Ya | Ya | `ambilSesi()` + `boleh(p, "item:buat")` + `pemilikId: p.id` |
| `item:baca-milik` (`/dasbor`, `GET /api/v1/items/[id]`) | 401 / Redirect `/masuk` | Ya (milik sendiri) | Ya (semua) | `sesiWajib()` / `ambilSesi()` + `cakupanItem(p)` (`404` lintas pemilik) |
| `item:ubah-milik` (`PATCH /api/v1/items/[id]`) | 401 | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` + `where: { id, ...cakupanItem(p) }` (`404` lintas pemilik) |
| `item:hapus-milik` (`hapusItem`, `DELETE /api/v1/items/[id]`) | 401 / Error sesi | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` + `hapusItemMilik(p, id)` (`404` / `"Item tidak ditemukan."`) |
| `item:kelola-semua` (`cakupanItem(p)` = `{}`) | 401 | 404 (terbatas ke `pemilikId`) | Ya | Matriks `IZIN` di `lib/otorisasi.ts` |
| `pengguna:lihat` (`GET /api/v1/pengguna`) | 401 | 403 | Ya | `ambilSesi()` (`401`) + `boleh(p, "pengguna:lihat")` (`403`) |
| `pengguna:ubah-peran` (`prisma/jadikan-admin.ts`) | Ditolak | Ditolak (`input: false`) | Ya (CLI server) | `input: false` di `lib/auth.ts` & Zod `SkemaDaftar` |

### b. Aturan Kepemilikan `pemilikId`

- Model `Product` pada `prisma/schema.prisma` memiliki kolom `pemilikId String?` dengan relasi `pemilik User? @relation(fields: [pemilikId], references: [id], onDelete: Cascade)` serta indeks `@@index([pemilikId])`, dan model `User` memiliki relasi `products Product[]`.
- `buatItemMilik(p, data)` di `lib/layanan/item.ts` selalu mengisi `pemilikId: p.id` dari sesi terautentikasi di server.
- `cakupanItem(p)` di `lib/otorisasi.ts` mengembalikan `{}` bila `boleh(p, "item:kelola-semua")` bernilai `true` (`ADMIN`), dan `{ pemilikId: p.id }` untuk peran `PENGGUNA`.

### c. Kode Status Penolakan

- **`401 Unauthorized`**: Identitas klien belum terautentikasi (tanpa cookie sesi, cookie palsu, atau sesi kedaluwarsa/dicabut).
- **`403 Forbidden`**: Pengguna sudah terautentikasi dengan sesi sah, tetapi tidak memiliki izin peran pada matriks `IZIN` (misal `PENGGUNA` mengakses `GET /api/v1/pengguna`).
- **`404 Not Found`**: Resource tidak ditemukan atau berada di luar cakupan `pemilikId` pengguna yang meminta.

---

## 3. Penegakan di Server (*Defense in Depth*)

### a. Daftar Halaman, Server Action, dan Route Handler

| Komponen / Endpoint | Berkas | Pemeriksaan Sesi | Pemeriksaan Izin (`IZIN`) | Pemeriksaan Kepemilikan (`cakupanItem`) |
| :--- | :--- | :--- | :--- | :--- |
| Halaman `/masuk` & `/daftar` | `src/app/(auth)/masuk/page.tsx`, `daftar/page.tsx` | Publik (dikecualikan dari matcher `proxy.ts`) | — | — |
| Server Action `daftar`, `masuk`, `keluar` | `src/app/(auth)/actions.ts` | `keluar` memanggil `auth.api.signOut({ headers })` | Zod membuang field ekstra (`role`) + `input: false` | — |
| Halaman `/dasbor` | `src/app/dasbor/page.tsx` | `sesiWajib()` di dalam `<Suspense>` (redirect `/masuk`) | `boleh(p, "item:buat")`, `boleh(p, "item:kelola-semua")` | `daftarItemMilik(p)` memfilter dengan `cakupanItem(p)` |
| Server Action `buatItem` | `src/app/dasbor/actions.ts` | `ambilSesi()` | `boleh(p, "item:buat")` | `buatItemMilik(p, ...)` memaksa `pemilikId: p.id` |
| Server Action `hapusItem` | `src/app/dasbor/actions.ts` | `ambilSesi()` | Validasi CUID via `cuidIdSchema` | `hapusItemMilik(p, id)` memakai `{ id, ...cakupanItem(p) }` |
| `GET/PATCH/DELETE /api/v1/items/[id]` | `src/app/api/v1/items/[id]/route.ts` | `ambilSesi()` di baris awal (`401` bila null) | Validasi CUID (`400` bila tidak valid) | `cakupanItem(p)` / `hapusItemMilik(p, id)` (`404` lintas pemilik, `204` sukses `DELETE`) |
| `GET /api/v1/pengguna` | `src/app/api/v1/pengguna/route.ts` | `ambilSesi()` (`401` bila null) | `boleh(p, "pengguna:lihat")` (`403` bila ditolak) | DTO minimal `{ id, name, email, role }` |
| `GET/POST /api/auth/[...all]` | `src/app/api/auth/[...all]/route.ts` | Handler Better Auth (`get-session`, `sign-up`, `sign-in`, `sign-out`) | `role` berproperti `input: false` | Sesi di tabel `session` |

### b. Peran Optimistik `src/proxy.ts` dan Hasil Uji Cookie Palsu

- Pada Next.js 16 dengan direktori `src/app/`, `src/proxy.ts` mengekspor fungsi `proxy(request)` yang hanya memeriksa keberadaan cookie melalui `getSessionCookie(request)` dari `better-auth/cookies` untuk matcher `["/dasbor/:path*", "/admin/:path*"]`.
- Pemeriksaan ini bersifat **optimistik** (sekadar pengalihan cepat di tepi sebelum render, tanpa kueri database maupun validasi tanda tangan kriptografis), sehingga tidak pernah dijadikan satu-satunya kontrol akses (memitigasi risiko bypass middleware seperti **CVE-2025-29927** maupun pemalsuan cookie).
- **Hasil pengujian nyata:**
  - Tamu tanpa cookie ke `/dasbor` dan `/admin/uji` langsung dialihkan oleh `src/proxy.ts` (`HTTP 307 Location: /masuk`), sementara `/masuk`, `/daftar`, dan `/api/auth/get-session` tetap `HTTP 200`.
  - Permintaan `GET /dasbor` dengan cookie palsu (`Cookie: better-auth.session_token=palsu.tidak.valid`) lolos dari cek optimistik `src/proxy.ts`, namun tetap **ditolak oleh `sesiWajib()` di `lib/dal.ts`** (`hasProtectedContent=false`, `hasMasukRedirect=true`), sehingga konten dasbor dan daftar item tidak pernah dirender.

---

## 4. Bukti Uji Akses Tidak Sah

### a. Tabel Skenario Uji

| Kode | Skenario Uji | Subjek / Kondisi | Hasil yang Diharapkan | Status Teramati |
| :---: | :--- | :--- | :--- | :--- |
| U1 | Injeksi `role: "ADMIN"` saat registrasi | `POST /api/auth/sign-up/email` (`injeksi@contoh.test`) | Field `role` diabaikan (`input: false`); tersimpan sebagai `BUYER` | **Lulus** (`role: "BUYER"`) |
| U2 | Akses tamu & cookie palsu ke `/dasbor` | Tamu tanpa cookie; cookie palsu `palsu.tidak.valid` | Tamu `307 -> /masuk`; cookie palsu ditolak `sesiWajib()` | **Lulus** (`hasProtectedContent=false`) |
| U3 | `DELETE /api/v1/items/[id]` tanpa sesi | `ambilSesi()` -> `null` | `401 Unauthorized` (`application/problem+json`) | **Lulus** (`401`) |
| U4 | `DELETE /api/v1/items/[id]` lintas pemilik (IDOR) | `PENGGUNA B` menghapus item milik `A` | `404 Not Found`; baris DB tetap utuh | **Lulus** (`404`) |
| U5 | `DELETE /api/v1/items/[id]` oleh pemilik & admin | Pemilik `A` / `ADMIN` | `204 No Content`; baris terhapus | **Lulus** (`204`) |
| U6 | `GET /api/v1/pengguna` (tanpa sesi, `PENGGUNA`, `ADMIN`) | 3 kondisi peran | `401`, `403`, dan `200` (DTO `{ id, name, email, role }`) | **Lulus** (`401`, `403`, `200`) |
| U7 | Server Action `hapusItem` langsung (`null`, `B`, `A`) | `FormData` dengan `id` item `A` | Gagal pada `null` & `B` (sisa `1` baris); sukses pada `A` (sisa `0` baris) | **Lulus** (`3/3`) |

### b. Keluaran `npx vitest run` (10 Pengujian Akses + Suite Lengkap)

Keluaran 10 pengujian pada `tests/api/aksesitem.test.ts` dan `tests/aksi/hapus-item.test.ts`:

```text
 RUN  v4.1.12 C:/Pemweb/haruka-project/Project_Pemweb/project

 ✓ tests/api/aksesitem.test.ts (7 tests) 407ms
     ✓ DELETE /api/v1/items/[id] untuk 'tanpa sesi' mengembalikan 401  336ms
 ✓ tests/aksi/hapus-item.test.ts (3 tests) 383ms
     ✓ hapusItem oleh 'tanpa sesi' menghasilkan sukses=false dan sisa baris=1  357ms

 Test Files  2 passed (2)
      Tests  10 passed (10)
```

Keluaran penuh seluruh suite `npx vitest run`:

```text
 Test Files  10 passed (10)
      Tests  46 passed (46)
```

### c. Keluaran Uji Regresi IDOR (`cakupanItem` Sementara Mengembalikan `{}`)

Saat `cakupanItem` di `lib/otorisasi.ts` diubah sementara menjadi `return {}`, skenario anti-IDOR langsung gagal sebagaimana diharapkan:

```text
 ❯ tests/api/aksesitem.test.ts (7 tests | 1 failed) 648ms
     ✓ DELETE /api/v1/items/[id] untuk 'tanpa sesi' mengembalikan 401  487ms
     × DELETE /api/v1/items/[id] untuk 'pengguna lain B (IDOR)' mengembalikan 404 55ms
     ✓ DELETE /api/v1/items/[id] untuk 'pemilik A' mengembalikan 204 23ms
     ✓ DELETE /api/v1/items/[id] untuk 'ADMIN' mengembalikan 204 23ms
     ✓ GET /api/v1/pengguna untuk 'tanpa sesi' mengembalikan 401 15ms
     ✓ GET /api/v1/pengguna untuk 'PENGGUNA A' mengembalikan 403 16ms
     ✓ GET /api/v1/pengguna untuk 'ADMIN' mengembalikan 200 23ms
 ❯ tests/aksi/hapus-item.test.ts (3 tests | 1 failed) 588ms
     ✓ hapusItem oleh 'tanpa sesi' menghasilkan sukses=false dan sisa baris=1  533ms
     × hapusItem oleh 'pengguna lain B (IDOR)' menghasilkan sukses=false dan sisa baris=1 27ms
     ✓ hapusItem oleh 'pemilik A' menghasilkan sukses=true dan sisa baris=+0 19ms

 FAIL  tests/api/aksesitem.test.ts > Matriks akses API (DELETE /api/v1/items/[id] & GET /api/v1/pengguna) > DELETE /api/v1/items/[id] untuk 'pengguna lain B (IDOR)' mengembalikan 404
AssertionError: expected 204 to be 404 // Object.is equality
```

Setelah `cakupanItem` dikembalikan seperti semula, `npx vitest run`, `npx tsc --noEmit`, dan `npm run lint` seluruhnya lulus tanpa galat.

### d. Keluaran `curl -i` (`401`, `403`, `200`) dan Uji Injeksi `role: "ADMIN"`

- **Tanpa cookie (`GET http://localhost:3000/api/v1/pengguna` → `401`):**

```http
HTTP/1.1 401 Unauthorized
content-type: application/problem+json

{"type":"https://lockfaktur.local/problems/unauthorized","title":"Unauthorized","status":401,"detail":"Autentikasi diperlukan untuk mengakses daftar pengguna.","instance":"/api/v1/pengguna"}
```

- **Cookie sesi `PENGGUNA` (`a@contoh.test`, nilai cookie disamarkan → `403`):**

```http
HTTP/1.1 403 Forbidden
content-type: application/problem+json

{"type":"https://lockfaktur.local/problems/forbidden","title":"Forbidden","status":403,"detail":"Anda tidak memiliki izin untuk melihat daftar pengguna.","instance":"/api/v1/pengguna"}
```

- **Cookie sesi `ADMIN` (`admin@contoh.test`, nilai cookie disamarkan → `200`):**

```http
HTTP/1.1 200 OK
content-type: application/json

{"data":[{"id":"Qtgv3cOxPIE4N5jduWLb9kkNFv79bQEt","name":"Penguji Injeksi","email":"injeksi@contoh.test","role":"BUYER"},{"id":"Ie5FgRESmQj5BQPh5mpHBjeSQ6KcscXC","name":"Admin Uji","email":"admin@contoh.test","role":"ADMIN"},{"id":"yrHQ6JJWX3bxDCJof2AhPr4IDXEqmG4B","name":"Akun B","email":"b@contoh.test","role":"BUYER"},{"id":"HsBnJEaZ7pJrCvMrMUYcmkUoHeoZqYei","name":"Akun A","email":"a@contoh.test","role":"BUYER"},{"id":"cmxii533x00014kiym318m724","name":"Rani Wirawan","email":"hotel@ayana.com","role":"BUYER"},{"id":"cmxii533f00004kiydqc7rw1j","name":"Maya Pratama","email":"hotel@grandhyatt.com","role":"BUYER"},{"id":"cmwysxt9x0000i8iypxomx2cy","name":"Admin CV. Alam Zempol","email":"seller@alamzempol.com","role":"SELLER"}]}
```

- **Uji injeksi peran (`POST /api/auth/sign-up/email` dengan `"role": "ADMIN"`):**
  Respons mengembalikan `"role":"BUYER"` (bukan `"ADMIN"`), dan pemeriksaan langsung pada tabel `"user"` di PostgreSQL mengonfirmasi `injeksi@contoh.test` tersimpan sebagai `BUYER`, sedangkan `admin@contoh.test` menjadi `ADMIN` hanya setelah menjalankan `npx tsx prisma/jadikan-admin.ts admin@contoh.test`.

---

## 5. Keputusan Teknis

1. **Mengapa memilih Better Auth 1.x dibanding Auth.js v5:**
   - **Skema `additionalFields` bertipe kuat end-to-end:** Model `User` pada aplikasi ini menyimpan kolom domain khusus (`role`, `supplierId`, `hotelId`). Better Auth 1.x secara otomatis menurunkan tipe TypeScript sampai ke `auth.api.getSession` tanpa deklarasi *module augmentation* manual (`next-auth.d.ts`) yang rentan tidak sinkron.
   - **Sesi database & alur Email/Password bawaan:** Better Auth 1.x langsung menyediakan sesi berbasis tabel PostgreSQL (`Session`), hash kata sandi `scrypt`, serta plugin `nextCookies()` untuk Server Actions Next.js 16 di atas `@prisma/adapter-pg`, sedangkan Auth.js v5 berfokus pada JWT *stateless* dan OAuth sehingga membutuhkan implementasi manual untuk kredensial dan pencabutan sesi di basis data.

2. **Mengapa memilih status `404 Not Found` dibanding `403 Forbidden` untuk akses objek milik pengguna lain:**
   - Mengembalikan `403` saat pengguna `B` mengakses ID milik `A` membocorkan fakta bahwa ID tersebut valid dan eksis di basis data (*existence oracle* / *ID enumeration*).
   - Dengan menggabungkan filter kepemilikan langsung pada klausa `WHERE` (`{ id, ...cakupanItem(p) }`), item yang tidak ada maupun item milik tenant lain sama-sama menghasilkan `0` baris dan respons `404 Not Found` yang identik.

---

## 6. Kendala dan Penyelesaian

1. **`import "server-only"` saat menjalankan `npx auth@latest generate`:**
   - **Kendala:** CLI Better Auth menolak memuat `lib/auth.ts` dan `lib/prisma.ts` karena keduanya mengimpor `"server-only"` yang melempar error di luar lingkungan bundler Next.js.
   - **Penyelesaian:** Impor `"server-only"` dilepas sementara selama eksekusi CLI `npx auth@latest generate`, lalu langsung dikembalikan setelah skema Prisma selesai dihasilkan.

2. **Pemetaan tabel `"User"` eksisting ke `@@map("user")` dan kolom `passwordHash`:**
   - **Kendala:** Proyek sudah memiliki tabel `"User"` berisi 3 baris seed dengan kolom `passwordHash String` wajib, sehingga `prisma migrate dev` memperingatkan penghapusan tabel `"User"` dan Better Auth CLI memperingatkan penolakan insert tanpa `passwordHash`.
   - **Penyelesaian:** Kolom `passwordHash` diubah menjadi opsional (`String?`), `role` diberi `@default("BUYER")`, dan berkas migrasi `20261211091500_authdan_pemilik` melakukan `ALTER TABLE "User" RENAME TO "user"` beserta penyesuaian nama constraint/indeks agar data dan relasi tetap utuh.

3. **Next.js 16 `cacheComponents: true` & lokasi `src/proxy.ts`:**
   - **Kendala:** Akses `headers()` pada `SiteHeader` (`layout.tsx`) dan `dasbor/page.tsx` memerlukan batas `<Suspense>` agar tidak gagal saat prerendering, dan Next.js 16 pada proyek dengan folder `src/app/` mencari `src/proxy.ts` (bukan `proxy.ts` di root).
   - **Penyelesaian:** Membungkus `SiteHeader` dan `DasborContent` dalam `<Suspense>`, serta menempatkan berkas proxy di `src/proxy.ts`.

4. **Hoisting `vi.mock` pada Vitest:**
   - **Kendala:** Variabel mock top-level tidak dapat diakses langsung di dalam callback `vi.mock(...)` karena `vi.mock` di-hoist ke atas modul.
   - **Penyelesaian:** Mendeklarasikan `vi.mock("@/lib/dal", () => ({ ambilSesi: vi.fn() }))` dan menggunakan `vi.mocked(ambilSesi)` di dalam pengujian.

---

## 7. Catatan Pemanfaatan AI & Cara Verifikasinya

- **Pemanfaatan AI:** Asisten AI digunakan untuk membantu perancangan dan penulisan implementasi inti (`lib/auth.ts`, `lib/otorisasi.ts`, `lib/dal.ts`, `lib/layanan/item.ts`, `src/proxy.ts`, Server Actions di `src/app/(auth)/actions.ts` dan `src/app/dasbor/actions.ts`, Route Handlers `/api/v1/items/[id]` & `/api/v1/pengguna`, serta rangkaian pengujian Vitest dan dokumen teknis).
- **Cara Verifikasi Mandiri:**
  1. Memeriksa kompilasi TypeScript dan lint melalui `npx tsc --noEmit` dan `npm run lint` (keduanya keluar dengan kode `0`).
  2. Memverifikasi skema dan tabel pada basis data dev (`stokvault`) serta uji (`produk_test`) melalui `prisma migrate status`, `prisma migrate diff`, dan kueri PostgreSQL langsung.
  3. Menjalankan `npx vitest run` (46 tes pada 10 berkas lulus) serta menguji mutasi regresi dengan mengubah `cakupanItem` sementara menjadi `{}` hingga kegagalan `expected 204 to be 404` teramati.
  4. Menjalankan server lokal dan memverifikasi langsung perilaku HTTP via `curl.exe -i` dan skrip Node untuk `GET /api/auth/get-session`, injeksi `role: "ADMIN"`, cookie `HttpOnly`, penolakan cookie palsu di `/dasbor`, serta respons `401`/`403`/`200` pada `/api/v1/pengguna` dan `401`/`400`/`404`/`204` pada `/api/v1/items/[id]`.
