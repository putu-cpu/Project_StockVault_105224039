# Bukti Verifikasi Modul 10 — Checkpoint 4

## 1. Pengujian `GET /api/v1/pengguna` (3 Kondisi: `401`, `403`, `200`)

### a. Tanpa Cookie Sesi (`401 Unauthorized`)

Perintah: `curl.exe -i -sS http://localhost:3000/api/v1/pengguna`

```http
HTTP/1.1 401 Unauthorized
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Mon, 14 Dec 2026 07:41:51 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/unauthorized","title":"Unauthorized","status":401,"detail":"Autentikasi diperlukan untuk mengakses daftar pengguna.","instance":"/api/v1/pengguna"}
```

### b. Cookie Sesi `PENGGUNA` (`a@contoh.test`, `403 Forbidden`)

Perintah: `curl.exe -i -sS -H "Cookie: better-auth.session_token=<COOKIE_PENGGUNA>" http://localhost:3000/api/v1/pengguna`

```http
HTTP/1.1 403 Forbidden
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Mon, 14 Dec 2026 07:41:51 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/forbidden","title":"Forbidden","status":403,"detail":"Anda tidak memiliki izin untuk melihat daftar pengguna.","instance":"/api/v1/pengguna"}
```

### c. Cookie Sesi `ADMIN` (`admin@contoh.test`, `200 OK`, DTO Minimal `{ id, name, email, role }`)

Perintah: `curl.exe -i -sS -H "Cookie: better-auth.session_token=<COOKIE_ADMIN>" http://localhost:3000/api/v1/pengguna`

```http
HTTP/1.1 200 OK
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/json
Date: Mon, 14 Dec 2026 07:41:51 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"data":[{"id":"Qtgv3cOxPIE4N5jduWLb9kkNFv79bQEt","name":"Penguji Injeksi","email":"injeksi@contoh.test","role":"BUYER"},{"id":"Ie5FgRESmQj5BQPh5mpHBjeSQ6KcscXC","name":"Admin Uji","email":"admin@contoh.test","role":"ADMIN"},{"id":"yrHQ6JJWX3bxDCJof2AhPr4IDXEqmG4B","name":"Akun B","email":"b@contoh.test","role":"BUYER"},{"id":"HsBnJEaZ7pJrCvMrMUYcmkUoHeoZqYei","name":"Akun A","email":"a@contoh.test","role":"BUYER"},{"id":"cmxii533x00014kiym318m724","name":"Rani Wirawan","email":"hotel@ayana.com","role":"BUYER"},{"id":"cmxii533f00004kiydqc7rw1j","name":"Maya Pratama","email":"hotel@grandhyatt.com","role":"BUYER"},{"id":"cmwysxt9x0000i8iypxomx2cy","name":"Admin CV. Alam Zempol","email":"seller@alamzempol.com","role":"SELLER"}]}
```

---

## 2. Pengujian `DELETE /api/v1/items/[id]` (`401`, `400`, `404` Lintas Pemilik, `204` Pemilik)

### a. Tanpa Cookie (`401 Unauthorized`)

```http
HTTP/1.1 401 Unauthorized
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Mon, 14 Dec 2026 07:41:53 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/unauthorized","title":"Unauthorized","status":401,"detail":"Autentikasi diperlukan untuk menghapus item.","instance":"/api/v1/items/cm0000000000000000ckp4a01"}
```

### b. ID Tidak Valid (`400 Bad Request`)

```http
HTTP/1.1 400 Bad Request
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Mon, 14 Dec 2026 07:41:53 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/invalid-id","title":"Invalid resource identifier","status":400,"detail":"The provided resource ID format is invalid.","instance":"/api/v1/items/id-tidak-valid","errors":[{"field":"_root","message":"ID must be a valid CUID."}]}
```

### c. Pengguna B Menghapus Item Milik A (`404 Not Found`)

```http
HTTP/1.1 404 Not Found
Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding
content-type: application/problem+json
Date: Mon, 14 Dec 2026 07:41:54 GMT
Connection: keep-alive
Keep-Alive: timeout=5
Transfer-Encoding: chunked

{"type":"https://lockfaktur.local/problems/not-found","title":"Not Found","status":404,"detail":"Item tidak ditemukan.","instance":"/api/v1/items/cm0000000000000000ckp4a01"}
```

### d. Pemilik A Menghapus Item Miliknya (`204 No Content`)

```http
HTTP/1.1 204 No Content
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
Date: Mon, 14 Dec 2026 07:41:54 GMT
Connection: keep-alive
Keep-Alive: timeout=5
```

---

# Bukti Verifikasi Modul 10 — Checkpoint 5

## 3. Uji Regresi IDOR (`cakupanItem` Diubah Sementara Mengembalikan `{}`)

Saat `cakupanItem` pada `lib/otorisasi.ts` diubah sementara menjadi selalu mengembalikan `{}`, `npx vitest run` mendeteksi kegagalan pada skenario IDOR (`expected 204 to be 404` pada `tests/api/aksesitem.test.ts` serta kegagalan anti-IDOR pada `tests/aksi/hapus-item.test.ts`, `tests/api/items-id.test.ts`, dan `tests/lib/otorisasi.test.ts`):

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
