# Matriks Akses & Aturan Keamanan — LockFaktur / StokVault

Dokumen ini memuat matriks kontrol akses berbasis peran (*Role-Based Access Control* / RBAC) serta aturan kepemilikan data yang diterapkan pada lapisan otorisasi (`lib/otorisasi.ts`), Data Access Layer (`lib/dal.ts`), dan layanan data (`lib/layanan/item.ts`).

## 1. Matriks Izin `resource:aksi`

Pemetaan peran di `lib/dal.ts`: peran `"ADMIN"` pada basis data dipetakan ke `"ADMIN"`, sedangkan peran pengguna terautentikasi lainnya (`"BUYER"`, `"SELLER"`, `"PENGGUNA"`) dipetakan ke `"PENGGUNA"` pada lapisan `lib/otorisasi.ts`.

| Izin / Operasi (`resource:aksi`) | Tamu (Belum Masuk) | `PENGGUNA` | `ADMIN` | Penegakan Server & Kode Status |
| :--- | :---: | :---: | :---: | :--- |
| `katalog:baca-publik` (`GET /api/v1/products`, `/katalog`) | Ya | Ya | Ya | Publik (hanya produk non-privat / katalog umum) |
| `item:buat` (`buatItem` di `/dasbor`) | 401 / Redirect `/masuk` | Ya | Ya | `ambilSesi()` + `boleh(p, "item:buat")` + `pemilikId: p.id` |
| `item:baca-milik` (`/dasbor`, `GET /api/v1/items/[id]`) | 401 / Redirect `/masuk` | Ya (milik sendiri) | Ya (semua) | `sesiWajib()` / `ambilSesi()` + `cakupanItem(p)` (`404` lintas pemilik) |
| `item:ubah-milik` (`PATCH /api/v1/items/[id]`) | 401 | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` + `where: { id, ...cakupanItem(p) }` (`404` lintas pemilik) |
| `item:hapus-milik` (`hapusItem`, `DELETE /api/v1/items/[id]`) | 401 / Error sesi | Ya (milik sendiri) | Ya (semua) | `ambilSesi()` + `hapusItemMilik(p, id)` (`404` / `"Item tidak ditemukan."`) |
| `item:kelola-semua` (`cakupanItem(p)` = `{}`) | 401 | 404 (terbatas ke `pemilikId`) | Ya | Matriks `IZIN` di `lib/otorisasi.ts` |
| `pengguna:lihat` (`GET /api/v1/pengguna`) | 401 | 403 | Ya | `ambilSesi()` (`401`) + `boleh(p, "pengguna:lihat")` (`403`), DTO `{ id, name, email, role }` |
| `pengguna:ubah-peran` (`prisma/jadikan-admin.ts`) | Ditolak | Ditolak (`input: false`) | Ya (CLI server) | `role` berproperti `input: false` di `lib/auth.ts` & dibuang oleh Zod `SkemaDaftar` |

## 2. Aturan Kepemilikan Data (`pemilikId`)

- Kolom kepemilikan tingkat pengguna pada model `Product` (`prisma/schema.prisma`) adalah **`pemilikId String?`** yang berelasi ke `User.id` (`onDelete: Cascade`, `@@index([pemilikId])`).
- Saat pembuatan item (`buatItemMilik`), `pemilikId` **selalu diisi di server dari sesi terautentikasi (`p.id`)**, bukan dari masukan form/payload klien.
- Fungsi `cakupanItem(p)` menerapkan prinsip *deny-by-default*:
  - Untuk `ADMIN` (`boleh(p, "item:kelola-semua") === true`): mengembalikan `{}` (akses lintas pemilik).
  - Untuk `PENGGUNA`: mengembalikan `{ pemilikId: p.id }`, sehingga seluruh kueri baca, ubah, dan hapus terbatasi pada baris milik pengguna tersebut.

## 3. Makna Kode Status Penolakan

- **`401 Unauthorized`**: Klien belum terautentikasi (cookie `better-auth.session_token` tidak ada, palsu, kedaluwarsa, atau dicabut dari tabel `session`).
- **`403 Forbidden`**: Klien sudah terautentikasi dengan sesi valid, tetapi perannya tidak memiliki izin pada operasi tersebut (misal `PENGGUNA` mengakses `GET /api/v1/pengguna`).
- **`404 Not Found`**: Resource tidak ditemukan **atau** dimiliki pengguna lain (`cakupanItem(p)` menghasilkan 0 baris), guna mencegah kebocoran informasi keberadaan ID milik pengguna lain (*ID enumeration*).
