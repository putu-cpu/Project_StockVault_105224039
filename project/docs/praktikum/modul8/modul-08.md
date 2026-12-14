# Dokumen Teknis Modul 8 — RESTful API dengan Route Handlers

- **Nama/NIM**   : Ni Putu Haruka Ikeda / 105224039
- **Repositori** : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Aplikasi**   : LockFaktur / StokVault (`Product` & `TransactionItem`)

---

## 1. Daftar Endpoint

> **Catatan pemetaan kebutuhan:** Berkas `docs/kebutuhan.md` belum tersedia di repositori ini. Oleh karena itu, kolom **Kebutuhan** di bawah memetakan setiap endpoint ke fitur pengelolaan katalog master (`Product`) dan riwayat item konsinyasi (`TransactionItem`) pada [README.md](../../../README.md) dan [docs/rancangan-data.md](../../rancangan-data.md).

Semua endpoint diimplementasikan di bawah prefix `/api/v1` pada Next.js App Router (`src/app/api/v1/`).

| No | Metode | Path | Kebutuhan yang Dilayani | Kode Status yang Mungkin |
|:--:|:---|:---|:---|:---|
| 1 | `GET` | `/api/v1/products` | Master Catalog Management — membaca daftar produk dengan filter (`category`, `isActive`, `supplierId`, `q`) dan paginasi (`halaman`, `batas`) | `200`, `400`, `500` |
| 2 | `POST` | `/api/v1/products` | Master Catalog Management — menambahkan produk baru ke katalog pemasok (`Product`) | `201` (+ `Location`), `400`, `404`, `409`, `422`, `500` |
| 3 | `GET` | `/api/v1/products/{id}` | Master Catalog Management — membaca detail satu produk berdasarkan ID CUID | `200`, `400`, `404`, `500` |
| 4 | `PATCH` | `/api/v1/products/{id}` | Master Catalog Management — memperbarui sebagian atribut produk (`sku`, `name`, `category`, `size`, `unitPrice`, `isActive`) | `200`, `400`, `404`, `409`, `422`, `500` |
| 5 | `DELETE` | `/api/v1/products/{id}` | Master Catalog Management & Integritas Referensial — menghapus produk yang belum memiliki relasi `TransactionItem` (`onDelete: Restrict`) | `204`, `400`, `404`, `409`, `500` |
| 6 | `GET` | `/api/v1/products/{id}/transaction-items` | Relasi Konsinyasi — mengambil daftar `TransactionItem` beserta ringkasan `Transaction` yang merujuk ke suatu `Product` | `200`, `400`, `404`, `500` |

> **Perilaku metode non-ekspor:** Permintaan dengan metode HTTP yang tidak diekspor pada suatu rute (misalnya `PUT /api/v1/products/{id}`) ditangani otomatis oleh Next.js dengan status `405 Method Not Allowed`, sedangkan `OPTIONS` mengembalikan `204 No Content` beserta header `Allow: DELETE, GET, HEAD, OPTIONS, PATCH`.

---

## 2. Implementasi Route Handler dan Validasi

### a. Struktur Folder `src/app/api/v1` dan Helper Pendukung

Proyek ini menggunakan direktori `src/app/` (sesuai konfigurasi alias `@/*` di [tsconfig.json](../../../tsconfig.json)) sehingga berkas Route Handler terpisah sepenuhnya dari berkas halaman (`page.tsx`):

```text
├── lib/
│   ├── validations.ts                              # Skema Zod bersama (Server Actions & API)
│   └── api/
│       ├── problem.ts                              # Helper Problem Details (RFC 9457) & parser
│       └── products.ts                             # Proyeksi select Prisma & deteksi kode galat
└── src/
    └── app/
        └── api/
            └── v1/
                └── products/
                    ├── route.ts                    # GET (daftar + paginasi) & POST (buat produk)
                    ├── routes.test.ts              # 8 unit test Vitest untuk seluruh handler
                    └── [id]/
                        ├── route.ts                # GET (detail), PATCH (ubah parsial), DELETE
                        └── transaction-items/
                            └── route.ts            # GET daftar TransactionItem milik Product
```

Ringkasan isi [lib/api/problem.ts](../../../lib/api/problem.ts):
- Konstanta `PROBLEM_CONTENT_TYPE = "application/problem+json"` dan interface `ProblemDetails` (`type`, `title`, `status`, `detail`, opsional `instance` dan `errors`).
- `createProblemResponse(problem, extraHeaders?)`: membangun `Response` dengan header `Content-Type: application/problem+json`.
- `formatZodErrors(error)`: memetakan `error.issues` menjadi array `{ field, message }` (menggunakan `"_root"` jika `issue.path` kosong).
- Helper pembangun respons galat: `invalidJsonProblem` (`400`), `invalidQueryProblem` (`400`), `invalidIdProblem` (`400`), `validationProblem` (`422`), `notFoundProblem` (`404`), `conflictProblem` (`409`), `methodNotAllowedProblem` (`405`), dan `internalErrorProblem` (`500`).
- `parseJsonBody(request)`: membaca `await request.json()` secara aman; JSON rusak langsung dikembalikan sebagai `{ ok: false, response: invalidJsonProblem(instance) }` (`400`).
- `parseIdParam(rawId, schema, instance)`: memvalidasi parameter path yang sebelumnya diperoleh dari `await context.params` menggunakan `productIdSchema`.
- `getRequestPathname(request)`: mengekstrak path permintaan untuk mengisi field `instance`.

Ringkasan isi [lib/api/products.ts](../../../lib/api/products.ts):
- `productSelect`: proyeksi kolom aman `Product` (`id`, `supplierId`, `sku`, `name`, `category`, `size`, `unitPrice`, `isActive`, `createdAt`, `updatedAt`).
- `productTransactionItemSelect`: proyeksi kolom `TransactionItem` beserta ringkasan `transaction` (`id`, `reference`, `status`, `deliveryStatus`).
- `getPrismaErrorCode(error)`: mengekstrak `error.code` (seperti `P2002`, `P2003`, `P2025`) secara aman tanpa membocorkan pesan internal Prisma ke klien.

### b. Skema Zod yang Dipakai ([lib/validations.ts](../../../lib/validations.ts))

Aturan dasar field produk (`productNameSchema`, `productCategorySchema`, `productSizeSchema`, `productUnitPriceSchema`) didefinisikan sekali di `lib/validations.ts` dan dipakai bersama oleh Server Actions (`productSchema`) dan Route Handlers:

1. **Body JSON `POST` (`productCreateSchema`)**:
   - Memakai `.strict()` sehingga field tak dikenal ditolak.
   - Wajib: `name` (string trim 3–120 karakter), `category` (`SOAP` | `FACE CARE` | `BODY CARE` | `HAIR CARE` | `AROMA`), `size` (string trim 1–40 karakter), `unitPrice` (integer positif 1–2.147.483.647).
   - Opsional: `supplierId` (CUID; default ke supplier `alam-zempol`), `sku` (string trim 1–64 karakter; default `manual-<uuid>`), `isActive` (`boolean`; default `true`).
2. **Body JSON `PATCH` (`productPatchSchema`)**:
   - Semua field mutasi opsional (`sku`, `name`, `category`, `size`, `unitPrice`, `isActive`), tetap `.strict()`.
   - Memiliki `.refine((data) => Object.values(data).some((v) => v !== undefined))` untuk menolak body kosong `{}` dengan pesan `"At least one field must be provided."`.
3. **Parameter Path (`productIdSchema`)**:
   - `z.cuid("Product ID must be a valid CUID.")` — menolak format ID non-CUID (seperti `abc` atau `123`) sebelum menyentuh basis data.
4. **Parameter Kueri (`productListQuerySchema`)**:
   - `halaman`: string digit positif dikonversi ke integer $\ge 1$ (default `1`).
   - `batas`: string digit positif dikonversi ke integer `1..50` (default `10`).
   - `category`: opsional, enum `productCategories`.
   - `isActive`: opsional, `z.enum(["true", "false"]).transform((v) => v === "true")` (menghindari bug `z.coerce.boolean()` pada string `"false"`).
   - `supplierId`: opsional, `supplierIdSchema` (CUID).
   - `q`: opsional, string trim 1–100 karakter untuk pencarian `name` atau `sku` (*case-insensitive*).

### c. Aturan Pemetaan Hasil ke Kode Status

| Kode Status | Kondisi Pemicu pada Handler | Helper / Mekanisme |
|:---:|:---|:---|
| `200 OK` | `GET /products`, `GET /products/{id}`, `PATCH /products/{id}`, dan `GET /products/{id}/transaction-items` berhasil | `Response.json({ data, ... }, { status: 200 })` |
| `201 Created` | `POST /products` berhasil menyimpan produk baru; menyertakan header `Location: /api/v1/products/{id}` | `Response.json({ data: created }, { status: 201, headers: { Location } })` |
| `204 No Content` | `DELETE /products/{id}` berhasil menghapus produk tanpa relasi | `new Response(null, { status: 204 })` |
| `400 Bad Request` | Payload JSON rusak (`parseJsonBody`), parameter kueri tidak valid (`batas=500`, `halaman=0`), atau format `id` path bukan CUID (`id=abc`) | `invalidJsonProblem`, `invalidQueryProblem`, `invalidIdProblem` |
| `404 Not Found` | Produk dengan `id` valid tidak ditemukan (`findUnique` bernilai `null` atau Prisma `P2025`), atau `supplierId` pada `POST` tidak ditemukan | `notFoundProblem` |
| `405 Method Not Allowed` | Metode HTTP tidak diekspor pada berkas `route.ts` (misalnya `PUT /api/v1/products/{id}`) | Perilaku bawaan Next.js 16 |
| `409 Conflict` | `DELETE /products/{id}` pada produk yang memiliki `TransactionItem` (`_count.transactionItems > 0` atau Prisma `P2003`), atau duplikasi `(supplierId, sku)` pada `POST`/`PATCH` (`P2002`) | `conflictProblem` |
| `422 Unprocessable Entity` | JSON valid secara sintaksis, tetapi gagal validasi skema `productCreateSchema` atau `productPatchSchema` (termasuk body `{}` pada `PATCH`) | `validationProblem` |
| `500 Internal Server Error` | Galat tak terduga (misalnya koneksi basis data gagal); detail dicatat lewat `console.error` di server, klien menerima pesan aman | `internalErrorProblem` |

---

## 3. Format Galat Problem Details

Seluruh respons galat dari Route Handler mengembalikan header `Content-Type: application/problem+json` sesuai RFC 9457. Berikut tangkapan layar keluaran aktual hasil eksekusi `curl.exe -i`:

### a. `400 Bad Request` (Parameter Kueri Tidak Valid & JSON Rusak)

1. `GET /api/v1/products?batas=500`:

![Bukti 400 Bad Request untuk batas=500](img1.png)

2. `POST /api/v1/products` dengan JSON rusak (`{"name":`):

![Bukti 400 Bad Request untuk JSON rusak](img2.png)

### b. `404 Not Found`

`GET /api/v1/products/cm00000000000000000000000`:

![Bukti 404 Not Found](img3.png)

### c. `409 Conflict`

`DELETE /api/v1/products/cmw4jgqct0003bgiyywvl05th` (produk masih dirujuk oleh `TransactionItem`):

![Bukti 409 Conflict pada DELETE produk berelasi](img4.png)

### d. `422 Unprocessable Entity`

`POST /api/v1/products` dengan JSON valid tetapi isi melanggar aturan Zod (`{"name":"Ab","category":"INVALID","size":"","unitPrice":0}`):

![Bukti 422 Unprocessable Entity untuk payload tidak valid](img5.png)

---

## 4. Spesifikasi OpenAPI

- **Berkas spesifikasi OpenAPI 3.1.0**: [docs/api/openapi.yaml](../../api/openapi.yaml)
- **Konfigurasi Redocly**: [redocly.yaml](../../../redocly.yaml)
- **Dokumentasi HTML statis**: [docs/api/index.html](../../api/index.html)

### Keluaran `npx @redocly/cli lint docs/api/openapi.yaml`

![Bukti keluaran npx @redocly/cli lint docs/api/openapi.yaml](img6.jpg)

Hasil pemeriksaan lint lolos bersih tanpa galat dan tanpa peringatan.

### Selisih antara Spesifikasi/Konvensi Awal dan Implementasi Kode serta Perbaikannya

1. **Struktur `errors` pada `ProblemDetails`**:
   - *Temuan*: Pola dasar pada panduan memakai objek map dari `z.flattenError()` (`Record<string, string[]>`), sedangkan `lib/api/problem.ts` (`formatZodErrors`) mengembalikan array objek `{ field, message }`, disertai URI `type` khusus per jenis galat (`https://lockfaktur.local/problems/...`).
   - *Penyesuaian*: Skema `ProblemDetails` dan `ProblemFieldError` pada `docs/api/openapi.yaml` disusun agar `errors` bertipe `array` berisi `{ field, message }` dan `type` berformat `uri`, sehingga 100% sesuai dengan respons runtime.
2. **Pembungkus Respons `{ data }` dan `meta.totalHalaman`**:
   - *Temuan*: Endpoint single resource (`GET /products/{id}`, `POST /products`, `PATCH /products/{id}`) mengembalikan payload terbungkus `{ data: Product }`, dan endpoint daftar (`GET /products`) menambahkan `totalHalaman` di dalam `meta` (`{ halaman, batas, total, totalHalaman }`).
   - *Penyesuaian*: `openapi.yaml` mendefinisikan `ProductSingleResponse`, `PaginationMeta` (dengan `totalHalaman`), serta `ProductTransactionItemListResponse` (`data` + `meta: { productId, total }`).
3. **Kode Status `404` dan `409` pada `POST` dan `PATCH`**:
   - *Temuan*: Karena model `Product` berelasi ke `Supplier` dan memiliki constraint unik `@@unique([supplierId, sku])`, `POST /products` dapat mengembalikan `404` (supplier tidak ditemukan) dan `409` (`P2002` duplikat SKU / `P2003` FK), sementara `PATCH /products/{id}` juga dapat mengembalikan `409` (`P2002`).
   - *Penyesuaian*: Seluruh kode status tersebut (`404`, `409`, serta `500`) dicantumkan secara lengkap pada blok `responses` di `openapi.yaml`.
4. **Parameter Kueri `isActive` vs `productListQuerySchema`**:
   - *Temuan*: Di `openapi.yaml`, parameter kueri `isActive` dideklarasikan sebagai `type: boolean` (nilai URL `true`/`false`), sedangkan di `lib/validations.ts` divalidasi dengan `z.enum(["true", "false"]).transform((value) => value === "true")` agar `"false"` tidak salah terevaluasi oleh `z.coerce.boolean()`.
   - *Penyesuaian*: Kontrak tetap konsisten menerima `"true"` atau `"false"` pada query string URL, sementara nilai di luar itu ditolak dengan `400 Bad Request`.
5. **Konfigurasi `redocly.yaml` untuk API Lokal Tanpa Autentikasi**:
   - *Temuan*: Aturan bawaan `recommended` Redocly mewajibkan definisi keamanan (`security-defined`).
   - *Penyesuaian*: `openapi.yaml` mendefinisikan `security: []` di tingkat akar (autentikasi API disiapkan untuk Modul 10), dan `redocly.yaml` mengatur `no-server-example.com: warn` serta `security-defined: off`.

---

## 5. Hasil Pengujian Manual

Pengujian dilakukan langsung terhadap server lokal Next.js (`http://localhost:3000/api/v1`) yang terhubung ke PostgreSQL hasil `npx prisma db seed` (7 produk seeded awal, 1 produk `soap-natural-100` dengan ID `cmw4jgqct0003bgiyywvl05th` memiliki 1 relasi `TransactionItem`) menggunakan `curl.exe -i` dengan payload berkas JSON (menghindari masalah kutipan PowerShell). Koleksi permintaan juga tersedia pada [docs/api/products.http](../../api/products.http) dan diuji ulang secara otomatis pada [src/app/api/v1/products/routes.test.ts](../../../src/app/api/v1/products/routes.test.ts).

### Tabel Kasus Uji Manual (`curl.exe -i`)

| No | Permintaan | Status Harapan | Status Aktual | Lulus/Gagal |
|:--:|:---|:---:|:---:|:---:|
| 1 | `GET /api/v1/products?batas=2` | `200` | `200` | Lulus |
| 2 | `GET /api/v1/products?batas=500` | `400` | `400` | Lulus |
| 3 | `POST /api/v1/products` (body JSON valid: `Uji Modul 8 Soap 100g`) | `201` | `201` (+ `location`) | Lulus |
| 4 | `POST /api/v1/products` (JSON rusak: `{"name":`) | `400` | `400` | Lulus |
| 5 | `POST /api/v1/products` (JSON valid, field invalid: `name:"Ab"`, `category:"INVALID"`, `size:""`, `unitPrice:0`) | `422` | `422` | Lulus |
| 6 | `POST /api/v1/products` (duplikat `sku: "soap-natural-100"`) | `409` | `409` | Lulus |
| 7 | `GET /api/v1/products/cmx8j252700000siy21hlwrye` (ID hasil POST) | `200` | `200` | Lulus |
| 8 | `GET /api/v1/products/abc` (ID bukan CUID) | `400` | `400` | Lulus |
| 9 | `GET /api/v1/products/cm00000000000000000000000` (CUID valid tidak ada di DB) | `404` | `404` | Lulus |
| 10 | `PATCH /api/v1/products/cmx8j252700000siy21hlwrye` (`{"unitPrice":85000}`) | `200` | `200` | Lulus |
| 11 | `PATCH /api/v1/products/cmx8j252700000siy21hlwrye` (body kosong `{}`) | `422` | `422` | Lulus |
| 12 | `DELETE /api/v1/products/cmx8j252700000siy21hlwrye` (produk tanpa relasi) | `204` | `204` | Lulus |
| 13 | `DELETE /api/v1/products/cmx8j252700000siy21hlwrye` (pengulangan DELETE pada ID yang sudah dihapus) | `404` | `404` | Lulus |
| 14 | `DELETE /api/v1/products/cmw4jgqct0003bgiyywvl05th` (produk berelasi `TransactionItem`) | `409` | `409` | Lulus |
| 15 | `GET /api/v1/products/cmw4jgqct0003bgiyywvl05th/transaction-items` | `200` | `200` | Lulus |
| 16 | `PUT /api/v1/products/cmw4jgqct0003bgiyywvl05th` (metode tidak diekspor) | `405` | `405` | Lulus |
| 17 | `OPTIONS /api/v1/products/cmw4jgqct0003bgiyywvl05th` (header `Allow` otomatis) | `204` | `204` | Lulus |

- **Persentase kasus lulus**: **17 / 17 = 100%** (melampaui target minimal 90%).
- **Pemeriksaan pendamping**:
  - `npx tsc --noEmit`: keluar dengan kode `0` (tanpa galat tipe).
  - `npx vitest run`: **9 berkas uji lulus, 49 pengujian lulus** (termasuk 8 kasus pada `src/app/api/v1/products/routes.test.ts` dengan Prisma ter-mock).

### Tangkapan Layar Pengujian Manual

1. **`GET /api/v1/products?batas=2` (`200 OK`)**:

![Bukti pengujian GET /api/v1/products?batas=2 mengembalikan 200 OK](img7.jpg)

2. **`GET /api/v1/products/cmw4jgqct0003bgiyywvl05th/transaction-items` (`200 OK`)**:

![Bukti pengujian GET transaction-items mengembalikan 200 OK](img8.jpg)

3. **`PUT /api/v1/products/cmw4jgqct0003bgiyywvl05th` (`405 Method Not Allowed`)**:

![Bukti pengujian PUT mengembalikan 405 Method Not Allowed](img9.png)

4. **`OPTIONS /api/v1/products/cmw4jgqct0003bgiyywvl05th` (`204 No Content` + header `Allow`)**:

![Bukti pengujian OPTIONS mengembalikan 204 No Content dan header Allow](img10.png)

*(Tangkapan layar untuk status galat `400`, `404`, `409`, dan `422` terlampir pada Bagian 3: `img1.png`–`img5.png`.)*

---

## 6. Keputusan Teknis dan Kendala

### a. Pemilihan `400 Bad Request` vs `422 Unprocessable Content` (RFC 9110 & RFC 9457)
- Merujuk **RFC 9110 §15.5.1**, `400 Bad Request` digunakan ketika permintaan tidak dapat diproses karena kesalahan sintaks atau bentuk permintaan di tingkat protokol/URL: body bukan JSON valid (`parseJsonBody`), parameter kueri tidak sesuai tipe/rentang (`batas=500`, `halaman=abc`), atau segmen path `id` bukan CUID (`id=abc`).
- Merujuk **RFC 9110 §15.5.21**, `422 Unprocessable Content` (dikembalikan dengan judul `"Unprocessable Entity"` di `lib/api/problem.ts` untuk kompatibilitas istilah klien) digunakan ketika body JSON valid secara sintaksis dan bertipe konten `application/json`, tetapi nilainya melanggar aturan semantik/validasi skema Zod (`unitPrice <= 0`, `name` < 3 karakter, kategori di luar enum, atau body kosong `{}` pada `PATCH`).
- Seluruh galat dikembalikan dalam format `application/problem+json` (**RFC 9457**) lengkap dengan `type`, `title`, `status`, `detail`, `instance`, dan array `errors` terstruktur.

### b. Pemilihan `409 Conflict` pada `DELETE /api/v1/products/{id}` (RFC 9110 §15.5.10)
- Pada skema Prisma (`prisma/schema.prisma`), relasi `Product` $\rightarrow$ `TransactionItem` menerapkan `onDelete: Restrict`.
- Opsi `onDelete: Cascade` **ditolak** karena pada sistem konsinyasi **LockFaktur / StokVault**, menghapus produk tidak boleh ikut menghapus `TransactionItem`, snapshot harga historis, `InvoiceLine`, atau bukti audit transaksi.
- Oleh karena itu, handler `DELETE` menghitung `existing._count.transactionItems` terlebih dahulu (dan menangkap kode Prisma `P2003` sebagai lapisan pertahanan kedua) lalu mengembalikan `409 Conflict` (**RFC 9110 §15.5.10**) karena operasi penghapusan bertentangan dengan keadaan relasi data saat ini. Untuk produk yang tidak lagi dijual, pengarsipan dilakukan secara aman melalui `PATCH /api/v1/products/{id}` dengan `{ "isActive": false }`.

### c. Batas Maksimum Paginasi (`batas <= 50`) dan Konsistensi Transaksi
- `productListQuerySchema` membatasi parameter `batas` pada interval `1..50` (nilai bawaan `10`). Pembatasan ini mencegah klien mengirim permintaan seperti `?batas=1000000` yang dapat memicu lonjakan penggunaan memori dan beban kueri basis data.
- Kueri `findMany` dan `count` dijalankan di dalam satu `prisma.$transaction([...])` agar daftar `data` dan nilai `meta.total` serta `meta.totalHalaman` konsisten pada titik waktu yang sama.

### d. Struktur Path `/api/v1/products`, Versioning, dan Pemisahan Segmen
- Seluruh Route Handler ditempatkan di bawah `src/app/api/v1/` agar terpisah dari segmen UI (`page.tsx`), mencegah konflik rute App Router Next.js 16.
- Prefix `v1` berfungsi sebagai kontrak versi API: penambahan endpoint baru atau field respons opsional tetap kompatibel pada `v1`, sedangkan penghapusan field atau perubahan tipe yang mematahkan klien akan dialihkan ke `/api/v2`.
- Penamaan resource berbasis kata benda jamak (`/products`, `/products/{id}`, `/products/{id}/transaction-items`) mencerminkan koleksi, item tunggal, dan sub-resource relasinya.

### e. Kendala yang Dihadapi dan Penyelesaian
1. **Perbedaan aturan tanda kutip `curl` di PowerShell**: Menjalankan `curl.exe` dengan string JSON ber-kutip ganda langsung di PowerShell menyebabkan tanda kutip dalam JSON terlepas sehingga body gagal di-parse (`400 Malformed JSON payload`). Penyelesaiannya adalah mengirim payload menggunakan `--data-binary "@file.json"` (atau menjalankan di Git Bash).
2. **Validasi string boolean pada query string**: Menggunakan `z.coerce.boolean()` pada parameter `?isActive=false` akan mengevaluasi string `"false"` sebagai `true`. Penyelesaiannya adalah menggunakan `z.enum(["true", "false"]).transform((v) => v === "true")` pada `productListQuerySchema`.

---

## 7. Catatan Pemanfaatan AI

Penyusunan dokumen teknis serta peninjauan verifikasi implementasi Modul 8 dibantu oleh asisten kecerdasan buatan dengan rincian berikut:

| Aspek | Rincian |
|:---|:---|
| **Alat** | Google Antigravity (Gemini) dan asisten AI pengembang pada sesi implementasi API |
| **Perintah utama** | 1. Pemeriksaan kesesuaian kode Route Handler (`src/app/api/v1/products/**`), helper `lib/api/problem.ts`, skema Zod (`lib/validations.ts`), dan kontrak `docs/api/openapi.yaml`.<br>2. Penyusunan skrip uji `curl.exe -i` otomatis untuk memverifikasi 17 kasus uji positif dan negatif terhadap server Next.js lokal & PostgreSQL.<br>3. Penyusunan dokumen teknis `docs/praktikum/modul-08.md` mengikuti kerangka dan rubrik Modul 8. |
| **Bagian yang digunakan** | - Pemetaan selisih antara kontrak `docs/api/openapi.yaml` dan implementasi `lib/api/problem.ts` / `lib/validations.ts`.<br>- Skrip uji sementara (di folder scratch di luar repositori) untuk mengeksekusi 17 skenario `curl.exe -i` beserta pembersihan data uji sementara.<br>- Penulisan narasi dan penataan tabel pada `docs/praktikum/modul-08.md`. |
| **Cara memverifikasi** | 1. Menjalankan `npx tsc --noEmit` (hasil: keluar kode `0`, bebas galat tipe).<br>2. Menjalankan `npx vitest run` (hasil: 9 berkas uji, 49 pengujian lulus termasuk 8 kasus pada `src/app/api/v1/products/routes.test.ts`).<br>3. Menjalankan `npx @redocly/cli lint docs/api/openapi.yaml` (hasil: `Woohoo! Your API description is valid.` tanpa galat maupun peringatan).<br>4. Menjalankan `npx prisma db seed` lalu menguji langsung 17 skenario `curl.exe -i` ke `http://localhost:3000/api/v1/products` (hasil: 17/17 atau 100% status dan payload sesuai, termasuk `200`, `201` + `location`, `204`, `400`, `404`, `405`, `409`, dan `422`), kemudian memverifikasi penghapusan rekaman uji sementara agar database kembali bersih. |
