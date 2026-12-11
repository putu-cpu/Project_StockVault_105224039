# Dokumen Teknis Modul 9 — Konsumsi Layanan dan Pengujian API

- **Nama/NIM**   : 105224039
- **Repositori** : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Branch**     : `praktikum/modul-09`
- **Aplikasi**   : LockFaktur / StokVault (`Product` & layanan cuaca eksternal)

---

## 1. Layanan Eksternal

- **Nama layanan**: Open-Meteo Weather Forecast API
- **URL dokumentasi**: https://open-meteo.com/en/docs
- **Data yang diambil**:
  - `current.temperature_2m` $\to$ dipetakan menjadi `suhuC` (angka suhu udara terkini dalam °C).
  - `current.time` $\to$ dipetakan menjadi `waktu` (string waktu pengamatan pada zona waktu `Asia/Jakarta`).
  - Koordinat default yang diminta pada [lib/eksternal/cuaca.ts](../../lib/eksternal/cuaca.ts): `lat = -6.23`, `lon = 106.78`, parameter `current=temperature_2m`, dan `timezone=Asia/Jakarta`.
- **Ketentuan pemakaian**: API publik Open-Meteo dapat diakses tanpa API key untuk keperluan non-komersial/pembelajaran dengan batas pemakaian wajar (*fair-use*) serta mencantumkan atribusi sumber `Open-Meteo` pada tampilan antarmuka.
- **Nama *environment variable* (tanpa nilai rahasia)**:
  - `CUACA_API_URL` (alamat endpoint layanan cuaca; pada pengembangan mengarah ke Open-Meteo, sedangkan pada `.env.test` diarahkan ke domain `.invalid` untuk mencegah panggilan jaringan tak sengaja saat uji).
  - `CUACA_API_KEY` (disiapkan sebagai komentar opsional bila di kemudian hari memakai layanan eksternal berkunci).
  - Variabel lain proyek: `DATABASE_URL`, `SESSION_SECRET`, `STOKVAULT_SECRET_KEY`.
- **Isi `.env.example`** ([.env.example](../../.env.example)):

![gambar 1 ](img1.png)

> Aturan `!.env.example` berada tepat di bawah `.env*` pada [.gitignore](../../.gitignore) sehingga templat variabel aman ikut ter-commit, sementara `.env.local` dan `.env.test` tetap terabaikan.

- **Timeout, validasi, dan *fallback*** ([lib/eksternal/cuaca.ts](../../lib/eksternal/cuaca.ts) & [src/app/api/v1/cuaca/route.ts](../../src/app/api/v1/cuaca/route.ts)):
  - **Isolasi server**: Baris pertama `lib/eksternal/cuaca.ts` memakai `import "server-only";` agar modul tidak pernah terimpor di Client Component.
  - **Timeout**: Permintaan `fetch(url, { signal: AbortSignal.timeout(3000) })` dibatasi maksimal **3.000 ms**.
  - **Validasi**: Status HTTP diperiksa dengan `if (!res.ok)` (mencatat `console.error("cuaca: status", res.status)` lalu `return null`), kemudian body JSON divalidasi dengan skema Zod `z.object({ current: z.object({ time: z.string(), temperature_2m: z.number() }) })` via `safeParse` (jika gagal mencatat `console.error("cuaca: format respons berubah")` lalu `return null`).
  - **Fallback**: Seluruh galat jaringan/timeout ditangkap di blok `catch`, mencatat `console.error("cuaca: gagal", errorName)` (mis. `cuaca: gagal TypeError`), dan selalu mengembalikan `null` tanpa melempar eksepsi. Route Handler `GET /api/v1/cuaca` memetakan nilai `null` menjadi respons `503 Service Unavailable` bertipe `application/problem+json` via `serviceUnavailableProblem()`, sedangkan komponen UI `KartuCuaca` menampilkan pesan peringatan agar halaman katalog tetap dapat digunakan.

### Keluaran `curl` Status `200` dan `503`

#### a. `GET /api/v1/cuaca` (`200 OK`)

![gambar 2 ](img2.png)

#### b. `GET /api/v1/cuaca` (`503 Service Unavailable` saat `CUACA_API_URL` diarahkan ke domain `.invalid`)


![gambar 3 ](img3.png)

---

## 2. Strategi Cache

### Isi `next.config.ts` ([next.config.ts](../../next.config.ts))

![gambar 4 ](img4.png)

### Pemetaan Data Bersama vs Data Dinamis / Per Permintaan

| Jenis Data | Lokasi Kode | Strategi / Direktif | Profil `cacheLife` | Tag (`cacheTag`) | Fungsi Pembatalan / Mekanisme |
|:--|:--|:--|:--|:--|:--|
| **Data bersama** — daftar master `Product` publik | [lib/layanan/product.ts](../../lib/layanan/product.ts) (`daftarProductPublik()`) | `"use cache"` | `"hours"` (`Revalidate 1h, Expire 1d`) | `"product"` | `revalidateTag("product", "max")` pada jalur sukses `POST`, `PATCH`, dan `DELETE` di `/api/v1/products/**` |
| **Data eksternal real-time** — suhu sekitar kampus | [src/components/KartuCuaca.tsx](../../src/components/KartuCuaca.tsx) & [src/app/api/v1/cuaca/route.ts](../../src/app/api/v1/cuaca/route.ts) | Tidak di-cache (`await connection()`, dibungkus `<Suspense>` di `/katalog`) | — | — | Header `Cache-Control: no-store` pada `/api/v1/cuaca`; selalu dieksekusi ulang per permintaan |
| **Data dinamis per permintaan** — verifikasi transaksi | [src/app/transactions/[id]/page.tsx](../../src/app/transactions/%5Bid%5D/page.tsx) | Tidak di-cache (`params`, `new Date()`, signature HMAC-SHA256 dibungkus `<Suspense>`) | — | — | Di-stream secara dinamis melalui `<Suspense fallback={...}>` (PPR `◐`) agar tidak memblokir rute |

### Hasil Pengamatan Empat Waktu `"Data diambil pukul"` di `/katalog`


---
1. **Kondisi memuat (`loading.tsx`)** — [src/app/katalog/loading.tsx](../../src/app/katalog/loading.tsx) (`<main aria-busy="true">`, teks `.sr-only` `"Memuat katalog…"`, kerangka judul dan grid kartu `animate-pulse`):

  ![gambar 6 ](img6.png)

2. **Kondisi sebagian (`KartuCuaca` gagal / layanan cuaca mati)** — katalog tetap tampil normal dengan `<p role="status">` border amber bertuliskan `"Data suhu kampus belum tersedia. Katalog tetap dapat digunakan."`:

  ![gambar 7 ](img7.png)

3. **Kondisi galat (`error.tsx`)** — [src/app/katalog/error.tsx](../../src/app/katalog/error.tsx) (`<main role="alert">`, judul `"Katalog gagal dimuat"`, pesan `"Periksa koneksi Anda, lalu coba lagi."`, dan tombol `"Coba lagi"` yang memanggil `retry()`):

  ![gambar 8 ](img8.png)
---
## 3. Kondisi Antarmuka

Halaman `/katalog` ([src/app/katalog/page.tsx](../../src/app/katalog/page.tsx)) menyediakan tiga kondisi antarmuka terpisah:

1. **Kondisi memuat (`loading.tsx`)** — [src/app/katalog/loading.tsx](../../src/app/katalog/loading.tsx) (`<main aria-busy="true">`, teks `.sr-only` `"Memuat katalog…"`, kerangka judul dan grid kartu `animate-pulse`):

   ![gambar 6 ](img6.png)

2. **Kondisi sebagian (`KartuCuaca` gagal / layanan cuaca mati)** — katalog tetap tampil normal dengan `<p role="status">` border amber bertuliskan `"Data suhu kampus belum tersedia. Katalog tetap dapat digunakan."`:

    ![gambar 7 ](img7.png)

3. **Kondisi galat (`error.tsx`)** — [src/app/katalog/error.tsx](../../src/app/katalog/error.tsx) (`<main role="alert">`, judul `"Katalog gagal dimuat"`, pesan `"Periksa koneksi Anda, lalu coba lagi."`, dan tombol `"Coba lagi"` yang memanggil `retry()`):

   ![gambar 8 ](img8.png)

---

## 4. Pengujian API

Konfigurasi uji terpisah ditempatkan di [vitest.config.mts](../../vitest.config.mts) (`environment: "node"`, `include: ["tests/**/*.test.ts"]`, `env: loadEnv(mode, process.cwd(), "")`, `fileParallelism: false`, `unstubGlobals: true`), sehingga seluruh uji API produk berjalan terhadap basis data uji terisolasi `produk_test` ([.env.test](../../.env.test)) tanpa menyentuh basis data pengembangan `stokvault` (terverifikasi **7 baris** di tabel `"Product"` sebelum dan sesudah pengujian).

### Tabel Rencana & Hasil Uji (Mengacu ke [docs/api/openapi.yaml](../api/openapi.yaml))

| Berkas Uji | Endpoint | Skenario | Status Harapan (OpenAPI) | Hasil |
|:--|:--|:--|:--:|:--:|
| `tests/api/product.test.ts` | `GET /api/v1/products` | Mengambil daftar produk (1 data sintetis dari `beforeEach`) beserta `meta` paginasi | `200` | Lulus |
| `tests/api/product.test.ts` | `GET /api/v1/products?batas=500` | Parameter query `batas` melebihi batas maksimum `50` | `400` (`application/problem+json`) | Lulus |
| `tests/api/product.test.ts` | `POST /api/v1/products` | Membuat produk baru valid + header `Location: /api/v1/products/{id}` + `revalidateTag("product", "max")` | `201` (+ `Location`) | Lulus |
| `tests/api/product.test.ts` | `POST /api/v1/products` | Payload JSON rusak (`'{"name": '`) tanpa `revalidateTag` | `400` (`application/problem+json`) | Lulus |
| `tests/api/product.test.ts` | `POST /api/v1/products` | Field wajib kosong (`name: ""`, `size: ""`, `unitPrice: 0`) tanpa `revalidateTag` | `422` (`application/problem+json`) | Lulus |
| `tests/api/product.test.ts` | `POST /api/v1/products` | Nilai `category` di luar enum `ProductCategory` tanpa `revalidateTag` | `422` (`application/problem+json`) | Lulus |
| `tests/api/product.test.ts` | `POST /api/v1/products` | SKU duplikat (`P2002`) tanpa `revalidateTag` | `409` (`application/problem+json`) | Lulus |
| `tests/api/product-id.test.ts` | `GET /api/v1/products/{id}` | Mengambil detail produk berdasarkan ID CUID yang ada | `200` | Lulus |
| `tests/api/product-id.test.ts` | `GET /api/v1/products/{id}` | ID CUID valid yang tidak ditemukan di basis data | `404` (`application/problem+json`) | Lulus |
| `tests/api/product-id.test.ts` | `GET /api/v1/products/{id}` | Format ID bukan CUID (`bukan-cuid`) | `400` (`application/problem+json`) | Lulus |
| `tests/api/product-id.test.ts` | `PATCH /api/v1/products/{id}` | Pembaruan parsial valid (`{ unitPrice: 72000 }`) + `revalidateTag("product", "max")` | `200` | Lulus |
| `tests/api/product-id.test.ts` | `PATCH /api/v1/products/{id}` | Body kosong `{}` (melanggar `minProperties: 1`) tanpa `revalidateTag` | `422` (`application/problem+json`) | Lulus |
| `tests/api/product-id.test.ts` | `DELETE /api/v1/products/{id}` | Hapus produk tanpa relasi + `revalidateTag`, lalu `GET` ulang pada ID sama | `204` lalu `404` | Lulus |
| `tests/api/product-id.test.ts` | `DELETE /api/v1/products/{id}` | Hapus produk dengan ID CUID valid yang tidak ada tanpa `revalidateTag` | `404` (`application/problem+json`) | Lulus |
| `tests/eksternal/cuaca.test.ts` | `ambilCuaca()` | Respons Open-Meteo valid mengembalikan `{ suhuC: 31.2, waktu: "2026-10-16T15:30" }` & URL memuat `current=temperature_2m` | Nilai `Cuaca` | Lulus |
| `tests/eksternal/cuaca.test.ts` | `ambilCuaca()` | Layanan eksternal membalas status `503` | `null` | Lulus |
| `tests/eksternal/cuaca.test.ts` | `ambilCuaca()` | Format JSON berubah (`{ current: { temp: "panas" } }`) | `null` | Lulus |
| `tests/eksternal/cuaca.test.ts` | `ambilCuaca()` | `fetch` melempar `DOMException("habis", "TimeoutError")` | `null` | Lulus |
| `tests/api/cuaca.test.ts` | `GET /api/v1/cuaca` | `ambilCuaca` tiruan mengembalikan data $\to$ `Cache-Control: no-store` & body sesuai | `200` (`Cache-Control: no-store`) | Lulus |
| `tests/api/cuaca.test.ts` | `GET /api/v1/cuaca` | `ambilCuaca` tiruan mengembalikan `null` | `503` (`application/problem+json`) | Lulus |



### Keluaran `npm run test:run` dan `npx @redocly/cli lint docs/api/openapi.yaml`

Keluaran terbaru `npm run test:run`:

![gambar 5 ](img5.png)


Keluaran terbaru `npx @redocly/cli lint docs/api/openapi.yaml`:

![gambar 9 ](img9.png)

### Bukti Uji Mutasi (Sebelum dan Sesudah)

1. **Sebelum mutasi dikembalikan** (status validasi body `POST /api/v1/products` diubah sementara dari `422` ke `400`):

![gambar 10 ](img10.png)

2. **Sesudah mutasi dikembalikan** (`validationProblem` dipulihkan dan diperiksa ulang lewat `git diff` + `npm run test:run`):


![gambar 11 ](img11.png)

---

## 5. Keputusan Teknis

1. **Pemilihan profil `cacheLife("hours")` pada `daftarProductPublik()`:**
   - Data katalog master (`Product`) bersifat bersama (*shared data*) dan frekuensi perubahannya relatif rendah dibanding transaksi atau status pengiriman. Profil `"hours"` menjaga respons halaman `/` dan `/katalog` tetap cepat tanpa memukul PostgreSQL di setiap pemuatan, namun perubahan data tetap segera tersinkronisasi karena setiap mutasi API (`POST`, `PATCH`, `DELETE`) memanggil `revalidateTag("product", "max")`.
2. **Pemilihan `revalidateTag("product", "max")` daripada `{ expire: 0 }`:**
   - Pada Next.js 16, argumen kedua `"max"` menerapkan semantik ***stale-while-revalidate* (SWR)**: pemanggilan `revalidateTag("product", "max")` menandai entri bertag `"product"` sebagai *stale*, sehingga permintaan berikutnya langsung dilayani cepat dari cache lama sambil meregenerasi data baru di latar belakang untuk permintaan sesudahnya.
   - Sebaliknya, `{ expire: 0 }` membuat entri langsung kedaluwarsa secara sinkron dan memblokir permintaan klien berikutnya sambil menunggu kueri ulang ke basis data (pola *read-your-own-writes* langsung yang pada Next.js 16 ditujukan untuk `updateTag` di Server Action, bukan Route Handler API).
3. **Teknik tiruan (*mocking* dan *stubbing*) yang dipakai pada pengujian:**
   - **`vi.mock("server-only", () => ({}))`**: mencegat impor `"server-only"` pada uji unit `ambilCuaca` dan uji integrasi Prisma agar kode server Next.js dapat diimpor di lingkungan Node Vitest tanpa melempar galat komponen klien.
   - **`vi.mock("next/cache", ...)` dan `vi.mock("next/server", ...)`**: mengganti `revalidateTag`, `cacheLife`, `cacheTag`, dan `connection` yang bergantung pada *request/static generation store* Next.js, sekaligus memungkinkan asersi bahwa `revalidateTag("product", "max")` dipanggil hanya pada mutasi sukses.
   - **`vi.mock("@/lib/eksternal/cuaca", ...)` pada `tests/api/cuaca.test.ts`**: mengisolasi pengujian kontrak HTTP `GET /api/v1/cuaca` (`200` vs `503`) dari logika internal `ambilCuaca()`.
   - **`vi.stubGlobal("fetch", vi.fn(...))` pada `tests/eksternal/cuaca.test.ts`**: mengganti `fetch` global saat runtime sehingga seluruh logika pembentukan URL (`current=temperature_2m`), parsing Zod, dan penanganan `TimeoutError` di `lib/eksternal/cuaca.ts` benar-benar dieksekusi secara deterministik tanpa melakukan panggilan jaringan nyata ke Open-Meteo.

---

## 6. Kendala dan Penyelesaian

1. **Kompatibilitas `cacheComponents: true` dengan rute eksisting:**
   - *Kendala*: Setelah `cacheComponents: true` diaktifkan di `next.config.ts`, `src/app/page.tsx` gagal dikompilasi karena masih memiliki `export const dynamic = "force-dynamic";`, `src/app/transactions/[id]/page.tsx` memicu galat *blocking-prerender-dynamic* saat `next build` karena membaca `params` dan `new Date()` di luar `<Suspense>`, serta `GET /api/v1/cuaca` sempat dievaluasi saat proses static generation build.
   - *Penyelesaian*: Menghapus `export const dynamic` dari `src/app/page.tsx` dan memindahkannya ke `daftarProductPublik()`, membungkus konten dinamis `/transactions/[id]` ke dalam `<Suspense fallback={...}>`, dan menambahkan `await connection()` pada `GET /api/v1/cuaca` agar selalu dijalankan per permintaan.
2. **Konflik konfigurasi Vitest dan batas runtime Next.js di pengujian:**
   - *Kendala*: Berkas lama `vitest.config.ts` dari Modul 8 membayangi `vitest.config.mts` dan memunculkan peringatan ESM/CJS; selain itu penambahan `revalidateTag` dan `connection` menyebabkan uji handler di Vitest gagal bila *store* Next.js tidak di-mock.
   - *Penyelesaian*: Mengganti `vitest.config.ts` dengan `vitest.config.mts` yang memakai `tsconfigPaths()` dan `loadEnv`, serta menambahkan `vi.mock("next/cache", ...)` pada `routes.test.ts` / `product*.test.ts` dan `vi.mock("next/server", ...)` untuk `connection` pada `tests/api/cuaca.test.ts`.
3. **Kendala pribadi saat pengerjaan Modul 9:**
    tidak ada 
---

## 7. Catatan Pemanfaatan AI

| Aspek | Rincian |
|:--|:--|
| **Alat** | **Antigravity** (Google DeepMind — agen pengembang AI dengan model Gemini 4 Hydrogen) |
| **Ringkasan perintah utama per bagian** | 1. **Eksplorasi awal**: mempelajari struktur proyek, menentukan entitas asli (`Product`), memetakan 5 endpoint Modul 8 dan skema `ProblemDetails`, serta membuat branch `praktikum/modul-09`.<br>2. **Persiapan**: memverifikasi `tsc` & endpoint Modul 8, memasang `server-only`, `vitest`, `vite`, `vite-tsconfig-paths`, `dotenv-cli`, membuat database `produk_test` pada PostgreSQL 18, menyiapkan `.env.test`, serta menjalankan `npm run db:test` dan `prisma generate`.<br>3. **Bagian 1 (Layanan Eksternal)**: mengisi `.env.local` & `.env.example`, membuat `lib/eksternal/cuaca.ts` dan `GET /api/v1/cuaca`, memperbarui `docs/api/openapi.yaml`, serta memverifikasi respons `200`/`503` dan Redocly lint.<br>4. **Bagian 2 (Cache Components)**: mengaktifkan `cacheComponents` & `partialPrefetching`, membuat `daftarProductPublik()` di `lib/layanan/product.ts`, memperbarui halaman katalog dengan timestamp WIB, menambahkan `revalidateTag("product", "max")`, memperbaiki *blocking-route*, dan menyusun langkah pengamatan manual.<br>5. **Bagian 3 (Kondisi Antarmuka)**: membuat `KartuCuaca.tsx`, membungkusnya dengan `<Suspense>` di `/katalog`, membuat `loading.tsx` dan `error.tsx`, serta menyusun panduan uji 3 kondisi tangkapan layar.<br>6. **Bagian 4 & 5 (Pengujian API & Mutasi)**: membuat `vitest.config.mts`, menyusun tabel rencana uji dari `openapi.yaml`, menulis `tests/api/product.test.ts`, `tests/api/product-id.test.ts`, `tests/eksternal/cuaca.test.ts`, dan `tests/api/cuaca.test.ts`, menjalankan uji mutasi `422` $\to$ `400`, serta melakukan verifikasi akhir.<br>7. **Dokumentasi**: menyusun `docs/praktikum/modul-09.md` berbasis bukti aktual repositori dan penanda `[ISI: ...]` untuk data non-repositori. |
| **Bagian yang digunakan** | - Pembuatan modul `lib/eksternal/cuaca.ts`, `lib/layanan/product.ts`, `src/app/api/v1/cuaca/route.ts`, `src/app/katalog/{page,loading,error}.tsx`, `src/components/KartuCuaca.tsx`, dan 4 berkas uji Vitest di `tests/`.<br>- Penyesuaian `next.config.ts`, `src/app/transactions/[id]/page.tsx`, `docs/api/openapi.yaml`, dan `vitest.config.mts`.<br>- Penyusunan draf dokumen teknis [modul-09.md](modul-09.md). |
| **Cara memverifikasi** | 1. Menjalankan `npm run test:run` $\to$ **4 berkas uji, 20 pengujian lulus** terhadap database terpisah `produk_test`.<br>2. Menjalankan `npx tsc --noEmit` dan `npm run lint` $\to$ keduanya keluar dengan kode `0`.<br>3. Menjalankan `npx next build` $\to$ seluruh rute terkompilasi bersih (`/katalog` bertipe `◐ Partial Prerender` `1h/1d`, `/api/v1/cuaca` bertipe `ƒ Dynamic`).<br>4. Menjalankan `npx @redocly/cli lint docs/api/openapi.yaml` $\to$ valid tanpa galat maupun peringatan.<br>5. Memverifikasi `curl.exe -i http://localhost:3000/api/v1/cuaca` (`200 OK` dengan `cache-control: no-store` dan `503` saat URL `.invalid`), uji mutasi `422` $\to$ `400`, serta memeriksa jumlah baris `"Product"` di database pengembangan `stokvault` tetap `7` sebelum dan sesudah pengujian. |
