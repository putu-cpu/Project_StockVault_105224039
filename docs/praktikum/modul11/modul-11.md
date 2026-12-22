# Dokumen Teknis Modul 11 — Laboratorium Keamanan Aplikasi Web

- **Nama/NIM** : Ni Putu Haruka Ikeda / 105224039
- **Repositori** : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Branch Kerja** : `praktikum/modul-11` (dari `main` commit `8b6ff98`)

---

## 1. Pernyataan Batas Etis dan Lingkungan Uji

### Batas Etis Pengujian
1. **Target:** Seluruh pengujian keamanan hanya dijalankan terhadap aplikasi milik sendiri (**StokVault / LockFaktur**) pada proyek praktikum ini, tanpa menyasar sistem, domain, atau layanan pihak ketiga.
2. **Lingkungan:** Pengujian HTTP, basis data, dan uji regresi otomatis hanya dijalankan di lingkungan lokal (`http://localhost:3000`) menggunakan PostgreSQL lokal (`stokvault`), bukan server produksi.
3. **Data:** Seluruh akun dan item yang dipakai merupakan data sintetis (domain `@contoh.test` dan produk uji tiruan), tanpa kredensial asli maupun data pribadi orang lain.
4. **Penanganan temuan pada sistem lain:** Jika menemukan celah pada produk milik orang lain, pengujian segera dihentikan tanpa eksploitasi lanjutan atau pengambilan data, dan dilaporkan secara bertanggung jawab (*responsible disclosure*) kepada pemilik sistem atau dosen/asisten praktikum.

### Spesifikasi Lingkungan Uji
| Komponen | Nilai / Versi |
| :--- | :--- |
| URL Target | `http://localhost:3000` |
| Node.js | `v24.21.0` |
| Next.js | `16.4.6` (minimal `16.3.8`) |
| Better Auth | `1.7.30` |
| `@prisma/client` | `7.10.1` |
| Database Lokal | PostgreSQL `localhost:5432/stokvault` |
| Penyimpanan Cookie Lab | `.lab/` (tercatat di [`.gitignore`](../../.gitignore)) |

### Akun Sintetis yang Dipakai
Pada [lib/auth.ts](../../lib/auth.ts), `role` bertipe `["BUYER", "SELLER", "ADMIN"]` dengan `defaultValue: "BUYER"` dan `input: false`. Pada [lib/dal.ts](../../lib/dal.ts), peran DB `"ADMIN"` dipetakan ke `"ADMIN"`, sedangkan peran terautentikasi lainnya dipetakan ke `"PENGGUNA"`.

| Nama | Email | ID User | Peran DB | Peran Aplikasi |
| :--- | :--- | :--- | :--- | :--- |
| Ani | `ani@contoh.test` | `qjkjjJjVDBwSAeOaNDoQRaKcQbJGSoIr` | `BUYER` | `PENGGUNA` |
| Budi | `budi@contoh.test` | `AcBvLivKtZ4DPQQhxoHfKUnWVH41Q2wv` | `BUYER` | `PENGGUNA` |
| Admin | `admin@contoh.test` | `XfaHpRN3mA0HeoUZmW6nbzJ80Tmsik3m` | `ADMIN` | `ADMIN` |

Item sintetis milik Ani (`pemilikId: "qjkjjJjVDBwSAeOaNDoQRaKcQbJGSoIr"`, model `Product` dengan `isActive` sebagai padanan `tersedia`):

| ID Item | SKU | Nama | `isActive` |
| :--- | :--- | :--- | :---: |
| `cmxxhjjjy0000lciyxalytzgu` | `ani-item-aktif` | `Sabun Herbal Ani (Tersedia)` | `true` |
| `cmxxhjjkb0001lciyo9heooi7` | `ani-item-nonaktif` | `Toner Herbal Ani (Tidak Tersedia)` | `false` |

---

## 2. Matriks Akses dan Uji Akses Tidak Sah

### Matriks Akses (Diperbarui dari Modul 10)
| Aksi / Operasi | Rute atau Server Action | `PENGGUNA` | `ADMIN` | Aturan Kepemilikan & Penegakan |
| :--- | :--- | :---: | :---: | :--- |
| Daftar / masuk / keluar | `/daftar`, `/masuk`, `/api/auth/[...all]` | Ya | Ya | `role` memiliki `input: false` di [lib/auth.ts](../../lib/auth.ts); klien tidak dapat menetapkan peran saat registrasi. |
| Cari item publik | `GET /api/v1/items?q=` ([route.ts](../../src/app/api/v1/items/route.ts)) | Ya | Ya | Hanya mengembalikan `isActive: true`; `q` divalidasi Zod `max(50)` dan kueri Prisma terparameterisasi (`take: 50`). |
| Lihat daftar produk katalog | `GET /api/v1/products`, `/katalog`, `/katalog/[id]` | Ya | Ya | Publik untuk baca katalog; halaman detail [katalog/[id]/page.tsx](../../src/app/katalog/%5Bid%5D/page.tsx) memvalidasi CUID dan melakukan auto-escaping React. |
| Lihat dasbor & item cakupan | `/dasbor` ([dasbor/page.tsx](../../src/app/dasbor/page.tsx)) | Ya (milik sendiri) | Ya (semua) | `sesiWajib()` + `daftarItemMilik(p)` memakai `cakupanItem(p)`. |
| Baca item API | `GET /api/v1/items/[id]` | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` (`401`), validasi CUID (`400`), `cakupanItem(p)` (`404` lintas pemilik). |
| **Ubah item API (diperbarui Modul 11)** | `PATCH /api/v1/items/[id]` ([route.ts](../../src/app/api/v1/items/%5Bid%5D/route.ts)) | Ya (milik sendiri; `404` milik orang lain) | Ya (semua) | `ambilSesi()` (`401`), validasi CUID & `z.strictObject` (`422`), cakupan dinamis `p.peran === "ADMIN" ? {} : { pemilikId: p.id }`, `updateMany` (`count === 0` → `catatKejadian("akses_ditolak", ...)` + `404`). |
| Hapus item API | `DELETE /api/v1/items/[id]` | Ditolak (`403`) | Ya (`204`) | `ambilSesi()` (`401`) + `boleh(p, "item:hapus")` (`403`) + `hapusItemMilik(p, id)`. |
| Lihat daftar pengguna | `GET /api/v1/pengguna` | Ditolak (`403`) | Ya (`200`) | `ambilSesi()` (`401`) + `boleh(p, "pengguna:lihat")` (`403`), DTO `{ id, name, email, role }`. |
| Promosi peran ke `ADMIN` | CLI [prisma/jadikan-admin.ts](../../prisma/jadikan-admin.ts) | Tidak | Ya (server CLI) | Tidak ada endpoint publik pengubah peran; hanya dijalankan di server. |
| Cek cuaca eksternal | `GET /api/v1/cuaca` | Ya | Ya | Publik `no-store`; tidak membaca data privat tenant. |

> **Catatan kesesuaian pengujian lama:** Uji integrasi lama [tests/api/items-id.test.ts](../../tests/api/items-id.test.ts) sebelumnya mengharapkan `PATCH /api/v1/items/[id]` oleh `PENGGUNA` selalu mengembalikan `403`. Pada Modul 11, endpoint tersebut diubah ke aturan cakupan dinamis (`200` untuk milik sendiri, `404` untuk milik orang lain, `200` untuk `ADMIN`).

### Hasil Uji `PATCH` Budi terhadap Item Ani (`cmxxhjjjy0000lciyxalytzgu`)

- **Sebelum mitigasi** ([a01-sebelum.txt](../bukti/a01-sebelum.txt) — hanya cek `ambilSesi()`, tanpa filter `pemilikId`):
 
 ![img1](img1.png)

  *(Nama item langsung dipulihkan ke `"Sabun Herbal Ani (Tersedia)"` setelah bukti diambil.)*

- **Sesudah mitigasi** ([a01-sesudah.txt](../bukti/a01-sesudah.txt) — cakupan dinamis + `updateMany` + `catatKejadian`):
 
 ![img2](img2.png)


- **Verifikasi peran lain pada `PATCH /api/v1/items/cmxxhjjjy0000lciyxalytzgu`:**
  | Penguji | Status HTTP | Keterangan |
  | :--- | :---: | :--- |
  | Budi (`PENGGUNA`, bukan pemilik) | `404` | Ditolak tanpa membocorkan keberadaan item; tercatat log `akses_ditolak`. |
  | Ani (`PENGGUNA`, pemilik item) | `200` | Diizinkan mengubah item miliknya sendiri. |
  | Admin (`ADMIN`) | `200` | Diizinkan lintas kepemilikan (sekaligus memulihkan nama ke `"Sabun Herbal Ani (Tersedia)"`). |

### Keluaran `npx vitest run tests/api/item-idor.test.ts`
File pengujian: [tests/api/item-idor.test.ts](../../tests/api/item-idor.test.ts) (mock pada `server-only`, `next/cache`, `@/lib/dal`, `@/lib/log`, dan `@/lib/prisma`).

![img3](img3.png)

Skenario yang diuji:
1. Tanpa sesi → `401` (`updateMany` tidak dipanggil).
2. ID bukan CUID atau body memiliki field ekstra (`pemilikId`) → `422` (`updateMany` tidak dipanggil).
3. Budi (`PENGGUNA`, `id: "u-budi"`) mengubah item milik Ani → `404`, `updateMany` dipanggil dengan `where: { id, pemilikId: "u-budi" }`, dan `catatKejadian("akses_ditolak", ...)` dipanggil.
4. `ADMIN` mengubah item milik Ani → `200`, `updateMany` dipanggil tanpa properti `pemilikId`.

---

## 3. Analisis dan Mitigasi Injection (A05)

### a. SQL Injection (`GET /api/v1/items?q=`)

> **Penyesuaian proyek:** Karena `lib/dal/item.ts` dan `GET /api/v1/items` belum ada sebelumnya, fungsi pencarian ditempatkan pada `cariItemPublik` di [lib/layanan/item.ts](../../lib/layanan/item.ts) dan dipanggil oleh [src/app/api/v1/items/route.ts](../../src/app/api/v1/items/route.ts). Model item adalah `Product` (`isActive` sebagai padanan `tersedia`).

- **Kode rentan (sementara, telah dihapus):**
  ```ts
  // LAB, RENTAN: interpolasi string SQL mentah tanpa parameterisasi
  return prisma.$queryRawUnsafe<ItemMilik[]>(
    `SELECT "id", "supplierId", "sku", "name", "category", "size", "unitPrice", "isActive", "createdAt", "updatedAt", "pemilikId" FROM "Product" WHERE "isActive" = true AND "name" ILIKE '%${q}%' ORDER BY "createdAt" DESC LIMIT 50`,
  );
  ```

- **Payload uji:**
  ```bash
  curl -sS -G --data-urlencode "q=%' OR 1=1-- " http://localhost:3000/api/v1/items
  ```

- **Bukti sebelum** ([a05-sql-sebelum.txt](../bukti/a05-sql-sebelum.txt) — `HTTP 200`):
  Kueri membocorkan seluruh baris termasuk item nonaktif milik Ani (`isActive: false`):
  ```json
  {"id":"cmxxhjjkb0001lciyo9heooi7","supplierId":"cmw4jgqbz0000bgiy2naxhq5p","sku":"ani-item-nonaktif","name":"Toner Herbal Ani (Tidak Tersedia)","category":"FACE CARE","size":"100ml","unitPrice":45000,"isActive":false,"createdAt":"2026-12-21T16:24:36.299Z","updatedAt":"2026-12-21T16:24:36.299Z","pemilikId":"qjkjjJjVDBwSAeOaNDoQRaKcQbJGSoIr"}
  ```

- **Kode perbaikan** ([lib/layanan/item.ts](../../lib/layanan/item.ts) & [src/app/api/v1/items/route.ts](../../src/app/api/v1/items/route.ts)):
  ```ts
  // Validasi panjang parameter q dengan Zod
  const skemaCariItem = z.object({
    q: z.string().trim().max(50, "Query pencarian maksimal 50 karakter.").default(""),
  });

  // Query builder Prisma terparameterisasi
  export async function cariItemPublik(q: string): Promise<ItemMilik[]> {
    return prisma.product.findMany({
      where: {
        isActive: true,
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 50,
      select: itemSelect,
    });
  }
  ```

- **Bukti sesudah** ([a05-sql-sesudah.txt](../bukti/a05-sql-sesudah.txt) — `HTTP 200`):
  
  ![img4](img4.png)

  Uji validasi panjang `q` (51 karakter) mengembalikan **`HTTP 400`** (`application/problem+json`).

### b. Stored XSS (`/katalog/[id]`)

> **Penyesuaian proyek:** Model `Product` belum memiliki kolom `deskripsi`, sehingga pengujian dilakukan pada halaman baru [src/app/katalog/[id]/page.tsx](../../src/app/katalog/%5Bid%5D/page.tsx) menggunakan field `name` yang sudah ada (tanpa migrasi skema DB). Nama item Ani dipulihkan kembali ke `"Sabun Herbal Ani (Tersedia)"` setelah pengujian selesai.

- **Payload uji sementara:** `<img src=x onerror=alert('XSS-Uji-A05')>`
- **Bukti sebelum** ([a05-xss-sebelum.txt](../bukti/a05-xss-sebelum.txt) — memakai `dangerouslySetInnerHTML`, `HTTP 200`):
  ```html
  <h1 class="text-2xl font-bold text-stone-900"><img src=x onerror=alert('XSS-Uji-A05')></h1>
  ```
- **Bukti sesudah** ([a05-xss-sesudah.txt](../bukti/a05-xss-sesudah.txt) — rendering teks standar React `{item.name}`, `HTTP 200`):
  ```html
  <h1 class="text-2xl font-bold text-stone-900">&lt;img src=x onerror=alert(&#x27;XSS-Uji-A05&#x27;)&gt;</h1>
  ```
- **Tangkapan layar browser:** *(Belum diambil — saat pengujian, Chrome remote debugging tidak aktif sehingga `DevToolsActivePort` tidak ditemukan. Lampirkan tangkapan layar dialog `alert` sebelum perbaikan dan tampilan teks biasa setelah perbaikan di `docs/bukti/`.)*
- **Hasil `git grep` kode sumber:**
  ```text
  git grep -n "dangerouslySetInnerHTML\|queryRawUnsafe" -- project/src project/lib project/tests project/prisma
  CLEAN: no matches found in src, lib, tests, prisma
  ```

---

## 4. Konfigurasi dan Rantai Pasok (A02, A03)

> [!NOTE]
> Bagian ini **belum dijalankan** pada sesi praktikum saat dokumen dibuat. Lengkapi dengan hasil eksekusi aktual sebelum pengumpulan akhir.

- **Keluaran `cek-header.mjs` sebelum dan sesudah:**
  - *Sebelum:* *(belum dijalankan — [next.config.ts](../../next.config.ts) saat ini belum mendefinisikan header `Content-Security-Policy`, `X-Content-Type-Options`, atau `Referrer-Policy`)*
  - *Sesudah:* *(belum dijalankan)*
- **Isi CSP dan alasannya:** *(belum dikonfigurasi)*
- **Hasil pemeriksaan secrets:** *(belum dijalankan pada branch `praktikum/modul-11`; catatan: `.env*`, `*cookie*.txt`, dan `.lab/` sudah terdaftar di [`.gitignore`](../../.gitignore))*
- **Keluaran `npm audit` sebelum dan sesudah serta triase temuan:** *(belum dijalankan)*

---

## 5. Autentikasi dan Log (A07, A09)

> [!NOTE]
> Pengujian delapan percobaan login gagal (*rate limiting* / `login_gagal`) **belum dijalankan**. Baris log `akses_ditolak` di bawah adalah hasil nyata dari pengujian Bagian 1 (A01).

- **Kode status delapan percobaan login sebelum dan sesudah:** *(belum dijalankan)*
- **Contoh baris log `login_gagal`:** *(belum dijalankan)*
- **Contoh baris log `akses_ditolak`** (dari server log saat Budi mencoba `PATCH /api/v1/items/cmxxhjjjy0000lciyxalytzgu` dengan [lib/log.ts](../../lib/log.ts)):
  ```json
  {"waktu":"2026-12-21T16:30:51.510Z","kejadian":"akses_ditolak","userId":"AcBvLivKtZ4DPQQhxoHfKUnWVH41Q2wv","itemId":"cmxxhjjjy0000lciyxalytzgu","rute":"PATCH /api/v1/items/[id]"}
  ```
- **Data yang sengaja tidak dicatat pada log keamanan:**
  - Kata sandi mentah maupun `passwordHash`.
  - Nilai cookie atau token sesi (`better-auth.session_token`, token verifikasi/reset).
  - Rahasia konfigurasi (`BETTER_AUTH_SECRET`, `DATABASE_URL` beserta kredensial, API key).
  - Isi penuh payload permintaan sensitif dan *stack trace* internal.

---

## 6. Ringkasan Risiko

Pemetaan lengkap risiko terhadap OWASP Top 10:2025 tersedia pada tabel di [docs/keamanan.md — Bagian 4 (Identifikasi Risiko & Pemetaan OWASP Top 10:2025)](../keamanan.md#4-identifikasi-risiko--pemetaan-owasp-top-102025), yang mencakup **7 kategori** (melebihi syarat minimum 5 kategori): **A01:2025**, **A02:2025**, **A03:2025**, **A05:2025**, **A06:2025**, **A07:2025**, dan **A10:2025**.

### Risiko yang Belum Ditutup
Merujuk pada [docs/keamanan.md — Bagian 7](../keamanan.md#7-keterbatasan-implementasi--risiko-residual-rencana-final-project) serta temuan sesi Modul 11 ini:
1. **HTTP Security Headers & CSP (A02):** `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, dan `Referrer-Policy` belum dikonfigurasi pada `next.config.ts`.
2. **Rate Limiting & Proteksi Brute-Force (A07):** Belum tersedia pembatas laju pada endpoint `/api/auth/sign-in/email` dan endpoint API publik.
3. **Audit Dependensi & Rantai Pasok (A03):** Pemeriksaan `npm audit` dan triase temuan pada branch `praktikum/modul-11` belum dijalankan dan didokumentasikan.
4. **Riwayat Artefak Cookie Lama:** Berkas `*cookie*.txt` yang pernah ter-track pada cabang sebelumnya perlu dipastikan terhapus dari tracking serta sesi lama dirotasi.
5. **Koeksistensi Autentikasi Lama & State Prototipe:** Beberapa alur transaksi/katalog lama masih menyimpan fallback sesi demo dan state klien (`src/App.tsx`).
6. **Sinkronisasi Uji Integrasi Lama:** [tests/api/items-id.test.ts](../../tests/api/items-id.test.ts) masih mengasumsikan `403` untuk `PATCH` oleh `PENGGUNA`, belum diselaraskan dengan aturan cakupan `200`/`404`.
7. **Tangkapan Layar Browser Stored XSS:** Belum tersedia file PNG screenshot dialog `alert` dan tampilan teks ter-escape karena Chrome remote debugging belum aktif saat pengujian.

---

## 7. Catatan Pemanfaatan AI

- **Alat:** Antigravity (model Gemini Helium).
- **Perintah utama yang digunakan:**
  1. Inisialisasi branch `praktikum/modul-11` dari `main`, pembuatan `docs/bukti/` dan `.lab/`, pembaruan `.gitignore`, pengecekan versi dependensi, pendaftaran akun sintetis (`ani@contoh.test`, `budi@contoh.test`, `admin@contoh.test`), dan pembuatan dua item uji milik Ani (`isActive: true` dan `false`).
  2. Reproduksi sementara dan mitigasi IDOR pada `PATCH /api/v1/items/[id]` dengan cakupan dinamis `ADMIN`/`PENGGUNA`, helper `catatKejadian` di `lib/log.ts`, serta pembuatan uji regresi `tests/api/item-idor.test.ts`.
  3. Reproduksi sementara dan mitigasi SQL Injection pada `GET /api/v1/items?q=` (`cariItemPublik`), serta reproduksi sementara dan mitigasi Stored XSS pada `src/app/katalog/[id]/page.tsx`.
  4. Penyusunan draf dokumentasi teknis `docs/praktikum/modul-11.md` berdasarkan bukti file dan hasil eksekusi aktual.
- **Bagian yang digunakan:** Seluruh berkas kode mitigasi ([`lib/log.ts`](../../lib/log.ts), [`lib/layanan/item.ts`](../../lib/layanan/item.ts), [`src/app/api/v1/items/route.ts`](../../src/app/api/v1/items/route.ts), [`src/app/api/v1/items/[id]/route.ts`](../../src/app/api/v1/items/%5Bid%5D/route.ts), [`src/app/katalog/[id]/page.tsx`](../../src/app/katalog/%5Bid%5D/page.tsx), [`tests/api/item-idor.test.ts`](../../tests/api/item-idor.test.ts)), berkas bukti di `docs/bukti/`, dan laporan ini.
- **Cara memverifikasi hasil:**
  - Status Git & ignore: `git branch --show-current`, `git status -s`, dan `git check-ignore -v project/.lab/ani-cookie.txt`.
  - Uji akses tidak sah (A01): membandingkan respons `curl.exe` di `docs/bukti/a01-sebelum.txt` (`200 OK`) dan `docs/bukti/a01-sesudah.txt` (`404 Not Found`), verifikasi Ani (`200`) & Admin (`200`), serta menjalankan `npx vitest run tests/api/item-idor.test.ts` (4/4 lulus).
  - Uji injeksi (A05): membandingkan `docs/bukti/a05-sql-sebelum.txt` (membocorkan `isActive: false`) dengan `docs/bukti/a05-sql-sesudah.txt` (`[]`), uji `q` > 50 karakter (`400`), membandingkan tag `<h1>` di `docs/bukti/a05-xss-sebelum.txt` dan `docs/bukti/a05-xss-sesudah.txt`, serta menjalankan `git grep -n "dangerouslySetInnerHTML\|queryRawUnsafe" -- project/src project/lib project/tests project/prisma` (nol temuan).
  - Memastikan seluruh baris log keamanan di `lib/log.ts` tidak mencatat kata sandi, token, maupun cookie sesi.
