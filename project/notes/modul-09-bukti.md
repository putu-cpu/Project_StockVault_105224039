# Bukti Verifikasi Modul 9 — Bagian 1

## 1. Pengujian `GET /api/v1/cuaca` (Status `200 OK`)

Perintah: `curl.exe -i -sS http://localhost:3000/api/v1/cuaca` (dengan `CUACA_API_URL` mengarah ke layanan Open-Meteo asli).

```http
HTTP/1.1 200 OK
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
cache-control: no-store
content-type: application/json
Date: Thu, 10 Dec 2026 08:05:40 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"suhuC":30.1,"waktu":"2026-12-10T15:00"}
```

## 2. Pengujian `GET /api/v1/cuaca` (Status `503 Service Unavailable`)

Perintah: `curl.exe -i -sS http://localhost:3000/api/v1/cuaca` (dengan `CUACA_API_URL` sementara diubah ke `https://api.open-meteo.invalid/v1/forecast`).

```http
HTTP/1.1 503 Service Unavailable
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Thu, 10 Dec 2026 08:05:41 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/service-unavailable","title":"Service Unavailable","status":503,"detail":"Layanan cuaca belum dapat dihubungi. Coba lagi beberapa saat.","instance":"/api/v1/cuaca"}
```

Log sisi server saat pemanggilan gagal (teramati dengan `CUACA_API_URL` dari `.env.test`):

```text
cuaca: gagal TypeError
```

## 3. Verifikasi Pemulihan & Lint OpenAPI

- Setelah `CUACA_API_URL` di `.env.local` dikembalikan ke `https://api.open-meteo.com/v1/forecast`, pengujian `curl.exe -i -sS http://localhost:3000/api/v1/cuaca` kembali mengembalikan `HTTP/1.1 200 OK` dengan `cache-control: no-store` dan `{"suhuC":30.1,"waktu":"2026-12-10T15:00"}`.
- Hasil `npx @redocly/cli lint docs/api/openapi.yaml`: `docs\api\openapi.yaml: validated in 125ms` (`Woohoo! Your API description is valid.`).

---

# Bukti Verifikasi Modul 9 — Bagian 4 & 5

## 4. Uji Mutasi (`POST /api/v1/products` 422 -> 400)

Saat `validationProblem` pada validasi body `POST /api/v1/products` diubah sementara menjadi `400`, `npm run test:run` mendeteksi kegagalan pada kasus uji 422:

```text
 ❯ tests/api/product.test.ts (7 tests | 2 failed) 663ms
     ✓ GET mengembalikan 200 dengan satu data produk dan metadata pagination  493ms
     ✓ GET dengan batas melebihi 50 mengembalikan 400 Problem Details 24ms
     ✓ POST valid mengembalikan 201, header Location sesuai pola, dan memanggil revalidateTag 36ms
     ✓ POST gagal ('JSON rusak') mengembalikan 400 application/problem+json tanpa revalidateTag 19ms
     × POST gagal ('field wajib kosong') mengembalikan 422 application/problem+json tanpa revalidateTag 29ms
     × POST gagal ('nilai kategori di luar pilihan enum') mengembalikan 422 application/problem+json tanpa revalidateTag 16ms
     ✓ POST dengan SKU duplikat mengembalikan 409 Conflict tanpa revalidateTag 36ms

 FAIL  tests/api/product.test.ts > /api/v1/products (integration against produk_test) > POST gagal ('field wajib kosong') mengembalikan 422 application/problem+json tanpa revalidateTag
 FAIL  tests/api/product.test.ts > /api/v1/products (integration against produk_test) > POST gagal ('nilai kategori di luar pilihan enum') mengembalikan 422 application/problem+json tanpa revalidateTag
AssertionError: expected 400 to be 422 // Object.is equality
```

## 5. Verifikasi Akhir `npm run test:run` (Setelah Kode Dikembalikan)

```text
 ✓ tests/api/product-id.test.ts (7 tests)
 ✓ tests/api/product.test.ts (7 tests)
 ✓ tests/eksternal/cuaca.test.ts (4 tests)
 ✓ tests/api/cuaca.test.ts (2 tests)

 Test Files  4 passed (4)
      Tests  20 passed (20)
```
