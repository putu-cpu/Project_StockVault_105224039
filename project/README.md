# StokVault (LockFaktur) — Verifiable Consignment Ledger & Automated Invoicing (v0.3)

**StokVault** adalah platform *consignment ledger* B2B antara **CV. Alam Zempol** (pemasok produk perawatan tubuh organik dan *amenities* hotel) dengan hotel-hotel mitranya (Grand Hyatt Bali, Ayana Resort Bali).

Versi **v0.3 (Milestone 3)** melanjutkan produk **v0.1** dan **v0.2** dengan RESTful API v1 (RFC 9457 Problem Details), integrasi layanan eksternal Open-Meteo, dokumentasi OpenAPI 3.1, autentikasi Better Auth + PostgreSQL, RBAC (`PENGGUNA` & `ADMIN`), kontrol kepemilikan objek (`pemilikId`), serta evaluasi keamanan **OWASP Top 10:2025**.

---

## Dokumentasi Utama

- **Spesifikasi REST API (OpenAPI 3.1):** [docs/api/openapi.yaml](docs/api/openapi.yaml)
- **Keamanan, Matriks RBAC, OWASP Top 10:2025 & Risiko Residual:** [docs/keamanan.md](docs/keamanan.md)
- **Contoh Variabel Lingkungan:** [.env.example](.env.example)
- **Bukti Verifikasi:** [notes/modul-09-bukti.md](notes/modul-09-bukti.md), [notes/modul-10-bukti.md](notes/modul-10-bukti.md)

---

## Ringkasan Menjalankan & Menguji

```bash
# 1. Instal dependensi
npm install

# 2. Generate Prisma Client & migrasi database
npm run db:generate
npm run db:migrate
npm run db:seed

# 3. Jalankan server pengembangan (http://localhost:3000)
npm run dev

# 4. Pengujian otomatis (database uji terisolasi produk_test)
npm run db:test
npm run test:run

# 5. Pemeriksaan tipe TypeScript & lint OpenAPI
npm run check
npx @redocly/cli lint docs/api/openapi.yaml
```

> Untuk penjelasan arsitektur lengkap, daftar endpoint, dan konfigurasi environment variables, lihat [../README.md](../README.md).
