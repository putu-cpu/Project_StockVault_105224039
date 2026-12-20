# StokVault (LockFaktur) — Verifiable Consignment Ledger & Automated Invoicing (v0.3)

**StokVault** adalah platform *consignment ledger* B2B untuk memodernisasi alur kerja konsinyasi antara **CV. Alam Zempol** (pemasok produk perawatan tubuh organik dan *amenities* hotel) dengan hotel-hotel mitranya (seperti Grand Hyatt Bali dan Ayana Resort Bali).

Versi **v0.3 (Milestone 3)** melanjutkan produk **v0.1** dan **v0.2** dengan menambahkan:
- **RESTful API v1** lengkap dengan standar respons kesalahan **RFC 9457 (Problem Details)** (`application/problem+json`).
- **Integrasi layanan eksternal Open-Meteo** untuk memantau suhu wilayah distribusi hotel mitra (Bali) bagi keamanan pengiriman & penyimpanan produk organik.
- **Dokumentasi OpenAPI 3.1** pada `project/docs/api/openapi.yaml`.
- **Autentikasi & manajemen sesi** menggunakan **Better Auth** + PostgreSQL.
- **Otorisasi berbasis peran (RBAC)** (`PENGGUNA` dan `ADMIN`), perlindungan rute/API/Server Actions, dan **kontrol kepemilikan objek (`pemilikId` / anti-IDOR)**.
- **Evaluasi & dokumentasi keamanan OWASP Top 10:2025** pada `project/docs/keamanan.md`.

---

## 1. Daftar Fitur (v0.1 → v0.3)

| Fitur | Deskripsi | Akses |
| :--- | :--- | :--- |
| **Katalog Produk Publik (`/katalog`, `GET /api/v1/products`)** | Menampilkan daftar produk aktif CV. Alam Zempol dengan filter, pencarian, dan pagination (`batas` 1..50). | Publik |
| **Info Cuaca Distribusi Bali (`GET /api/v1/cuaca`, `KartuCuaca`)** | Mengambil suhu terkini wilayah Bali dari Open-Meteo dengan loading `Suspense` dan fallback anggun saat layanan gagal (`503 Problem Details`). | Publik |
| **Immutable Data Locking (SHA-256)** | Penguncian data penerimaan barang secara permanen dengan tanda tangan digital SHA-256 (`src/utils/crypto.ts`). | Alur v0.1/v0.2 |
| **Stock Opname & Auto-Invoicing** | Perhitungan sisa stok otomatis, jadwal tagihan bulanan sesuai durasi kontrak, dan modal pembayaran interaktif. | Alur v0.1/v0.2 |
| **Autentikasi (`/daftar`, `/masuk`, `/api/auth/[...all]`)** | Registrasi, masuk, dan keluar aman menggunakan Better Auth dengan cookie `HttpOnly; SameSite=Lax` dan penyimpanan sesi PostgreSQL. | Publik / Terautentikasi |
| **Dasbor Terproteksi (`/dasbor`)** | Menampilkan item dalam cakupan pengguna (`cakupanItem(p)`); penambahan & penghapusan dibatasi hanya untuk `ADMIN`. | `PENGGUNA` & `ADMIN` |
| **CRUD Produk & Item API (`/api/v1/products/**`, `/api/v1/items/[id]`)** | Mutasi (`POST`/`PATCH`/`DELETE`) khusus `ADMIN`; pembacaan `GET /api/v1/items/[id]` dibatasi kepemilikan `pemilikId` (`404` lintas pemilik). | Sesuai Matriks RBAC |
| **Riwayat Transaksi Produk (`GET /api/v1/products/[id]/transaction-items`)** | Mengambil relasi `TransactionItem` untuk produk terkait; dilindungi autentikasi & izin `transaksi:lihat-riwayat`. | `ADMIN` |
| **Daftar Pengguna DTO Minimal (`GET /api/v1/pengguna`)** | Mengembalikan `{ id, name, email, role }` tanpa `passwordHash` atau token sesi. | `ADMIN` |

---

## 2. Arsitektur & Teknologi Stack

- **Framework:** Next.js `16.4.6` (App Router) & React `19.3.1` dengan TypeScript
- **Styling:** Tailwind CSS v4 & Lucide React Icons
- **Database & ORM:** PostgreSQL dengan Prisma ORM `7.10.1` (`@prisma/adapter-pg`)
- **Validasi:** Zod v4 (`project/lib/validations.ts`)
- **Autentikasi:** Better Auth `1.7.30` (`project/lib/auth.ts`, `project/lib/dal.ts`, `project/src/proxy.ts`)
- **Integrasi Eksternal:** Open-Meteo Forecast API (`project/lib/eksternal/cuaca.ts`, tanpa API key)
- **Standar Error API:** RFC 9457 Problem Details (`project/lib/api/problem.ts`)
- **Spesifikasi API:** OpenAPI 3.1 (`project/docs/api/openapi.yaml`, divalidasi dengan Redocly CLI)
- **Pengujian Otomatis:** Vitest `4.1.12`

```mermaid
flowchart LR
  User["Browser / HTTP Client"] --> Proxy["src/proxy.ts<br/>(Cookie Gate)"]
  Proxy --> App["Next.js App Router<br/>(Pages & Server Actions)"]
  User --> API["REST API v1<br/>(/api/v1/**)"]
  App --> DAL["lib/dal.ts & lib/otorisasi.ts<br/>(Better Auth + RBAC + cakupanItem)"]
  API --> DAL
  DAL --> Prisma["Prisma ORM 7"]
  Prisma --> DB[("PostgreSQL")]
  API --> Cuaca["lib/eksternal/cuaca.ts<br/>(Timeout 3s + Zod)"]
  App --> Cuaca
  Cuaca --> OpenMeteo["Open-Meteo API<br/>(Eksternal)"]
```

---

## 3. Struktur Folder Utama

```text
Project_Pemweb/
├── README.md
└── project/
    ├── .env.example                 # Contoh variabel lingkungan tanpa nilai rahasia
    ├── docs/
    │   ├── api/
    │   │   ├── openapi.yaml         # Dokumentasi OpenAPI 3.1 (v0.3)
    │   │   └── products.http        # Contoh permintaan HTTP
    │   └── keamanan.md              # Matriks RBAC, OWASP Top 10:2025, uji & risiko residual
    ├── lib/
    │   ├── api/problem.ts           # Helper respons RFC 9457 Problem Details
    │   ├── api/products.ts          # Select & error mapping Prisma
    │   ├── auth.ts                  # Konfigurasi Better Auth (role input: false)
    │   ├── dal.ts                   # ambilSesi() & sesiWajib()
    │   ├── otorisasi.ts             # Matriks IZIN deny-by-default & cakupanItem()
    │   ├── eksternal/cuaca.ts       # Klien Open-Meteo (timeout + validasi Zod)
    │   ├── layanan/item.ts          # Layanan item berlingkup pemilikId
    │   ├── layanan/product.ts       # Layanan katalog publik
    │   ├── prisma.ts                # Prisma Client singleton
    │   └── validations.ts           # Skema validasi Zod
    ├── prisma/
    │   ├── schema.prisma            # Skema PostgreSQL (termasuk User, Session, Account, Product)
    │   ├── seed.ts                  # Data seed awal
    │   └── jadikan-admin.ts         # CLI server promosi peran ADMIN
    ├── src/
    │   ├── app/
    │   │   ├── (auth)/              # Halaman /masuk, /daftar & Server Actions
    │   │   ├── api/auth/[...all]/   # Route Handler Better Auth
    │   │   ├── api/v1/              # REST API (products, items, pengguna, cuaca)
    │   │   ├── dasbor/              # Dasbor terproteksi & Server Actions
    │   │   ├── katalog/             # Katalog publik, loading.tsx, error.tsx
    │   │   ├── hotel/[id]/          # Rute workspace hotel
    │   │   └── transactions/[id]/   # Sertifikat audit transaksi
    │   ├── components/              # Komponen UI termasuk KartuCuaca
    │   ├── proxy.ts                 # Guard cookie rute /dasbor & /admin
    │   └── utils/crypto.ts          # Utilitas SHA-256
    └── tests/
        ├── api/                     # Pengujian integrasi Vitest endpoint API & RBAC
        ├── aksi/                    # Pengujian Server Actions
        ├── eksternal/               # Pengujian klien Open-Meteo (sukses, 503, schema, timeout)
        └── lib/otorisasi.test.ts    # Pengujian matriks izin & cakupanItem
```

---

## 4. Ringkasan Endpoint REST API v1

Dokumentasi lengkap tersedia pada [project/docs/api/openapi.yaml](project/docs/api/openapi.yaml).

| Method | Endpoint | Akses | Status Kode Utama |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/products` | Publik | `200`, `400`, `500` |
| `POST` | `/api/v1/products` | `ADMIN` | `201`, `400`, `401`, `403`, `404`, `409`, `422`, `500` |
| `GET` | `/api/v1/products/{id}` | Publik | `200`, `400`, `404`, `500` |
| `PATCH` | `/api/v1/products/{id}` | `ADMIN` | `200`, `400`, `401`, `403`, `404`, `409`, `422`, `500` |
| `DELETE` | `/api/v1/products/{id}` | `ADMIN` | `204`, `400`, `401`, `403`, `404`, `409`, `500` |
| `GET` | `/api/v1/products/{id}/transaction-items` | `ADMIN` | `200`, `400`, `401`, `403`, `404`, `500` |
| `GET` | `/api/v1/items/{id}` | Pemilik / `ADMIN` | `200`, `400`, `401`, `404` (lintas pemilik), `500` |
| `PATCH` | `/api/v1/items/{id}` | `ADMIN` | `200`, `400`, `401`, `403`, `404`, `409`, `422`, `500` |
| `DELETE` | `/api/v1/items/{id}` | `ADMIN` | `204`, `400`, `401`, `403`, `404`, `409`, `500` |
| `GET` | `/api/v1/pengguna` | `ADMIN` | `200`, `401`, `403`, `500` |
| `GET` | `/api/v1/cuaca` | Publik | `200` (`no-store`), `503` |

---

## 5. Konfigurasi & Variabel Lingkungan

Salin `project/.env.example` menjadi `project/.env.local` (untuk pengembangan) dan `project/.env.test` (untuk pengujian database terisolasi `produk_test`). Jangan pernah melakukan commit terhadap file `.env*` maupun cookie sesi (`*cookie*.txt`).

| Variabel | Keterangan |
| :--- | :--- |
| `DATABASE_URL` | Connection string PostgreSQL (gunakan database terpisah `produk_test` di `.env.test`). |
| `BETTER_AUTH_SECRET` | Kunci rahasia penandatanganan sesi Better Auth (string acak panjang). |
| `BETTER_AUTH_URL` | URL dasar aplikasi, mis. `http://localhost:3000`. |
| `CUACA_API_URL` | URL endpoint Open-Meteo (default: `https://api.open-meteo.com/v1/forecast`). |
| `CUACA_API_KEY` | Opsional (kosongkan bila menggunakan Open-Meteo gratis). |
| `SESSION_SECRET` / `STOKVAULT_SECRET_KEY` | Variabel rahasia opsional untuk kompatibilitas modul legacy. |

---

## 6. Petunjuk Menjalankan & Menguji Produk

```bash
cd project

# 1. Instal dependensi
npm install

# 2. Generate Prisma Client & jalankan migrasi database
npm run db:generate
npm run db:migrate
npm run db:seed

# 3. Jalankan server pengembangan (http://localhost:3000)
npm run dev
```

### Pengujian Otomatis & Validasi

```bash
cd project

# Terapkan migrasi pada database uji terisolasi (produk_test)
npm run db:test

# Jalankan seluruh pengujian otomatis Vitest (API, RBAC, anti-IDOR, eksternal)
npm run test:run

# Pemeriksaan tipe TypeScript
npm run check

# Validasi spesifikasi OpenAPI 3.1
npx @redocly/cli lint docs/api/openapi.yaml
```

### Promosi Akun Uji menjadi `ADMIN` (CLI Server)

```bash
cd project
npx tsx prisma/jadikan-admin.ts admin@contoh.test
```

---

## 7. Dokumentasi Terkait

- **Spesifikasi OpenAPI 3.1:** [project/docs/api/openapi.yaml](project/docs/api/openapi.yaml)
- **Keamanan, Matriks RBAC, OWASP Top 10:2025 & Risiko Residual:** [project/docs/keamanan.md](project/docs/keamanan.md)
- **Bukti Verifikasi Praktikum:** [project/notes/modul-09-bukti.md](project/notes/modul-09-bukti.md), [project/notes/modul-10-bukti.md](project/notes/modul-10-bukti.md)
- **Catatan Keamanan Sebelumnya (`sec-0.1` / `sec-0.2`):** [project/security/risk-register.md](project/security/risk-register.md), [project/security/access-tests.md](project/security/access-tests.md)
