# Rancangan Pengujian Aplikasi — LockFaktur (StokVault)

- **Nama / NIM** : Ni Putu Haruka Ikeda / 105224039
- **Produk** : **LockFaktur / StokVault** (Sistem Manajemen Katalog, Konsinyasi Hotel, dan Brankas Bukti Pembayaran)
- **Repositori** : [putu-cpu/Project_StockVault_105224039](https://github.com/putu-cpu/Project_StockVault_105224039)
- **Stack Teknologi** : Next.js `16.5.3` (App Router), React `19.3.1`, Prisma `7.10.1`, PostgreSQL, Better Auth `1.7.30`, Zod `4.6.7`, Vitest `4.1.12`
- **Cakupan Penilaian** : Sub-CPMK 5 (Rerata Modul 10–12)

---

## 1. Strategi Pengujian Fitur Inti Produk (Unit, Integration, E2E, dan Skenario Negatif)

Tabel berikut memetakan **empat fitur inti** LockFaktur / StokVault ke tiga lapisan pengujian (piramida pengujian) beserta skenario negatifnya:

| No | Fitur Inti | Unit Test (Logika Murni & Terisolasi) | Integration Test (Antar Lapisan: API / Action + DAL + DB Uji) | End-to-End (E2E) Test (Alur Pengguna Penuh di Browser) | Skenario Negatif |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Manajemen Katalog Produk & Item** (`Product` — Buat, Baca, Ubah, Hapus, Cari Publik) | Validasi skema Zod [`productCreateSchema`](../lib/validations.ts), `productPatchSchema`, `productSchema`, `skemaUbahItem`, `productListQuerySchema`, dan `cuidIdSchema`; uji fungsi otorisasi `boleh()` dan `cakupanItem()` di [`lib/otorisasi.ts`](../lib/otorisasi.ts). | Uji Route Handler `GET/POST /api/v1/products`, `GET /api/v1/items?q=`, `GET/PATCH/DELETE /api/v1/items/[id]`, dan Server Action `buatItem` / `hapusItem` terhadap DB uji `produk_test` untuk memverifikasi status HTTP (`200`, `201`, `204`), DTO respons, `revalidateTag`, serta perubahan baris tabel `Product`. | Admin masuk lewat `/masuk` → membuka `/dasbor` → menambahkan produk baru lewat formulir → memastikan produk tampil di `/dasbor` dan `/katalog` → mencari produk di `/katalog` → membuka halaman detail `/katalog/[id]` → menghapus produk dan memastikan item hilang dari antarmuka. | Input melanggar skema Zod (`422`); ID bukan CUID (`400`/`422`); SKU duplikat untuk supplier yang sama (`409`); penghapusan produk yang masih dirujuk `TransactionItem` ditolak (`409` / `P2003`); payload SQL injection pada `?q=` tidak membocorkan item `isActive: false`; payload XSS pada `name` ter-*escape* di `/katalog/[id]`; akses lintas pemilik ditolak (`404`). |
| 2 | **Autentikasi, Manajemen Sesi, dan Kontrol Akses Peran** (`Better Auth`, DAL, `src/proxy.ts`) | Validasi skema [`loginSchema`](../src/schemas/auth.ts) & `SkemaDaftar` (format email, panjang kata sandi 8–128 karakter, pembuangan field ekstra); verifikasi matriks izin `IZIN` dan fungsi `boleh(p, izin)` untuk peran `PENGGUNA`, `ADMIN`, dan `null`. | Uji endpoint `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`, `GET /api/v1/pengguna`, serta `DELETE /api/v1/items/[id]` dengan variasi kondisi sesi (`null`, `PENGGUNA`, `ADMIN`) untuk memverifikasi kode status (`401`, `403`, `200`), penyimpanan sesi di tabel `session`, dan DTO pengguna tanpa `passwordHash`. | Tamu mendaftar akun baru di `/daftar` → masuk di `/masuk` → menerima cookie sesi `HttpOnly` (`better-auth.session_token`) → mengakses `/dasbor` dan hanya melihat item miliknya → menekan tombol keluar (`TombolKeluar`) → mengakses ulang `/dasbor` dan otomatis dialihkan ke `/masuk`. | Injeksi field `role: "ADMIN"` saat registrasi diabaikan (`input: false`, tersimpan sebagai `BUYER`/`PENGGUNA`); login dengan kata sandi salah mengembalikan pesan netral `"Email atau kata sandi salah."`; akses `/dasbor` tanpa cookie dialihkan `307` ke `/masuk`; akses dengan cookie palsu lolos cek optimistik `proxy.ts` namun tetap ditolak `sesiWajib()` di server. |
| 3 | **Transaksi Konsinyasi Hotel & Penguncian Tanda Tangan Digital Ed25519** (`Transaction`, `TransactionItem`) | Validasi skema Zod transaksi (`createHotelOrderSchema`, `lockDeliverySchema`, `updateStockOpnameSchema`); uji murni pembangkitan pasangan kunci, `signDeliveryPayload()`, dan `verifyDeliverySignatureDetailed()` dengan nonce 128-bit & AAD di [`src/utils/digital-signature.ts`](../src/utils/digital-signature.ts). | Uji Server Action `createHotelOrderAction`, `updateDeliveryStatusAction`, `lockDeliveryAction`, `updateStockOpnameAction`, serta endpoint `GET /api/v1/products/[id]/transaction-items` untuk memverifikasi pembaruan status transaksi, penulisan `hashSignature` Ed25519 + `AuditEvent` ke DB uji, dan integritas snapshot item. | Pengguna hotel membuat pesanan konsinyasi → supplier mengubah status pengiriman → pengiriman dikunci secara digital (`lockDeliveryAction`) → membuka `/transactions/[id]` dan memverifikasi status tanda tangan digital valid → mencatat *stock opname* dan menerbitkan faktur periode. | Modifikasi payload transaksi setelah dikunci (*tampering*) gagal verifikasi; verifikasi dengan kunci publik salah atau kunci berstatus `REVOKED` ditolak; upaya *downgrade* dari Ed25519 ke skema HMAC lama ditolak; `remainingStock` bernilai negatif atau melebihi `quantityReceived` ditolak. |
| 4 | **Brankas Bukti Pembayaran Terenkripsi & Siklus Hidup Kunci** (`VaultService`, HKDF-SHA256 + AES-256-GCM) | Validasi skema `PaymentReceiptSchema`, `VaultContextSchema`, dan `KeyRingConfigSchema`; uji murni enkripsi/dekripsi AES-256-GCM, keunikan salt & IV per rekaman, serta transisi status kunci (`ACTIVE` → `ROTATED` → `REVOKED`) di [`src/utils/key-manager.ts`](../src/utils/key-manager.ts) dan [`src/utils/vault-crypto.ts`](../src/utils/vault-crypto.ts). | Uji alur [`VaultService`](../src/lib/vault-service.ts) mengenkripsi bukti pembayaran terikat AAD (`hotelId`, `invoiceId`), melakukan rotasi kunci dan `reEncryptVaultRecord()`, serta memastikan `listMetadata()` tidak pernah membocorkan `keyHex`. | Pengguna hotel mengunggah bukti transfer pada faktur di `/transactions/[id]` → data sensitif tersimpan terenkripsi dan status pembayaran terbarui → admin memeriksa riwayat transaksi tanpa kebocoran data finansial antar-hotel. | Modifikasi *ciphertext* atau *authentication tag* GCM gagal (*fail-closed*); percobaan dekripsi bukti pembayaran milik hotel lain dengan AAD berbeda ditolak; dekripsi menggunakan kunci berstatus `REVOKED` atau `keyId` tidak dikenal ditolak; konfigurasi env kunci tidak valid gagal saat `fromEnv()`. |

---

## 2. Rancangan Kasus Uji Skema Zod Entitas Utama (`Product`)

Entitas utama produk pada LockFaktur adalah **`Product`** yang divalidasi oleh **`productCreateSchema`** pada [`lib/validations.ts`](../lib/validations.ts) dengan aturan:
- `name`: `string`, di-`trim()`, minimal `3` karakter, maksimal `120` karakter.
- `category`: enum `["SOAP", "FACE CARE", "BODY CARE", "HAIR CARE", "AROMA"]`.
- `size`: `string`, di-`trim()`, minimal `1` karakter, maksimal `40` karakter.
- `unitPrice`: `number` bilangan bulat (`int`), positif (`> 0`), maksimal `2_147_483_647` (batas INT32 PostgreSQL).
- `sku` *(opsional)*: `string`, di-`trim()`, `1`–`64` karakter.
- `supplierId` *(opsional)*: string berformat CUID valid (`z.cuid()`).
- `isActive` *(opsional)*: `boolean`.
- Mode objek: `.strict()` (menolak field ekstra di luar skema untuk mencegah *mass assignment*).

Berikut **10 kasus uji** (melampaui ketentuan minimal 6 kasus) yang mencakup **nilai sah**, **nilai batas**, dan **masukan yang harus ditolak**:

| ID | Kategori Kasus | Masukan (`productCreateSchema.safeParse(...)`) | Hasil yang Diharapkan |
| :-: | :--- | :--- | :--- |
| **Z-01** | **Nilai Sah** (normalisasi spasi & field lengkap) | `{ "name": "  Sabun Herbal Bali  ", "category": "SOAP", "size": " 100g ", "unitPrice": 42000, "sku": "  SHB-100  ", "isActive": true }` | **`success: true`** — `data.name === "Sabun Herbal Bali"`, `data.size === "100g"`, `data.sku === "SHB-100"`, `data.unitPrice === 42000`, `data.isActive === true`. |
| **Z-02** | **Nilai Sah** (hanya field wajib) | `{ "name": "Minyak Serai Alami", "category": "AROMA", "size": "50ml", "unitPrice": 85000 }` | **`success: true`** — diterima dengan field opsional (`sku`, `supplierId`, `isActive`) bernilai `undefined`. |
| **Z-03** | **Nilai Batas Bawah Sah** (*lower boundary valid*) | `{ "name": "Teh", "category": "FACE CARE", "size": "1", "unitPrice": 1, "sku": "A" }` | **`success: true`** — `name` tepat 3 karakter, `size` tepat 1 karakter, `sku` tepat 1 karakter, dan `unitPrice` tepat `1` diterima. |
| **Z-04** | **Nilai Batas Atas Sah** (*upper boundary valid*) | `{ "name": "<120 karakter>", "category": "BODY CARE", "size": "<40 karakter>", "unitPrice": 2147483647, "sku": "<64 karakter>" }` | **`success: true`** — `name` tepat 120 karakter, `size` tepat 40 karakter, `sku` tepat 64 karakter, dan `unitPrice` tepat `2_147_483_647` diterima. |
| **Z-05** | **Nilai Batas Bawah Ditolak** (`name` < 3 karakter setelah `trim`) | `{ "name": "  ab ", "category": "SOAP", "size": "100g", "unitPrice": 35000 }` | **`success: false`** — gagal pada path `["name"]` dengan pesan: `"Product name must be at least 3 characters."` |
| **Z-06** | **Nilai Batas Atas Ditolak** (`name` > 120 karakter & `unitPrice` > INT32) | `{ "name": "<121 karakter>", "category": "HAIR CARE", "size": "250ml", "unitPrice": 2147483648 }` | **`success: false`** — gagal pada `["name"]` (`"Product name must be 120 characters or less."`) dan `["unitPrice"]` (`"Price exceeds the supported maximum."`). |
| **Z-07** | **Masukan Ditolak** (`category` di luar enum) | `{ "name": "Sandalwood Bath Foam", "category": "BATH CARE", "size": "250ml", "unitPrice": 60000 }` | **`success: false`** — gagal pada path `["category"]` dengan pesan: `"Select a valid product category."` |
| **Z-08** | **Masukan Ditolak** (`unitPrice` bernilai nol, negatif, atau desimal) | Variasi: `unitPrice: 0`, `unitPrice: -15000`, `unitPrice: 12500.5` (dengan field lain valid) | **`success: false`** — untuk `0` dan `-15000`: `"Price must be greater than zero."`; untuk `12500.5`: `"Price must be a whole number of rupiah."` |
| **Z-09** | **Masukan Ditolak** (`size` kosong / spasi saja & `supplierId` bukan CUID) | `{ "name": "Toner Mawar", "category": "FACE CARE", "size": "   ", "unitPrice": 45000, "supplierId": "bukan-cuid-123" }` | **`success: false`** — gagal pada `["size"]` (`"Package size is required."`) dan `["supplierId"]` (`"Supplier ID must be a valid CUID."`). |
| **Z-10** | **Masukan Ditolak** (field ekstra / upaya *mass assignment*) | `{ "name": "Sabun Lavender", "category": "SOAP", "size": "100g", "unitPrice": 30000, "pemilikId": "user-lain-123" }` | **`success: false`** — ditolak oleh `.strict()` karena properti `pemilikId` tidak diizinkan pada skema masukan (mencegah injeksi kepemilikan dari klien). |

> **Catatan tambahan:** Untuk formulir Server Action yang memakai `productSchema` (field `price` menerima string numerik dari `FormData`), masukan non-digit atau bertipe salah seperti `price: "12.5"` atau `price: true` juga wajib ditolak dengan `success: false`.

---

## 3. Matriks Skenario Akses Tidak Sah

Pada LockFaktur, peran basis data `"ADMIN"` dipetakan oleh [`lib/dal.ts`](../lib/dal.ts) menjadi peran aplikasi `"ADMIN"`, sedangkan peran terautentikasi non-admin (`"BUYER"`, `"SELLER"`) dipetakan menjadi `"PENGGUNA"`. Penegakan akses dilakukan berlapis (*defense in depth*) pada setiap Route Handler, Server Action, dan Server Component melalui `ambilSesi()`, `sesiWajib()`, `boleh()`, dan `cakupanItem()`.

| No | Kategori Akses Tidak Sah | Halaman atau Endpoint yang Diuji | Akun / Kondisi Sesi yang Dipakai | Status yang Diharapkan | Alasan & Dasar Penegakan di Server |
| :-: | :--- | :--- | :--- | :-: | :--- |
| 1 | **Tanpa Login** (tidak terautentikasi) | `GET /api/v1/pengguna` | Tamu (tanpa header `Cookie` sesi) | **`401 Unauthorized`** | Klien tidak memiliki sesi valid (`ambilSesi()` mengembalikan `null`). Status `401` menandakan autentikasi diperlukan sebelum evaluasi izin peran; respons dikembalikan dalam format `application/problem+json`. |
| 2 | **Tanpa Login** (tidak terautentikasi) | `POST /api/v1/products` | Tamu (tanpa cookie) atau sesi sudah dicabut (*signed out*) | **`401 Unauthorized`** | Pembuatan produk katalog hanya boleh dilakukan oleh pengguna terautentikasi. `ambilSesi()` langsung memutus permintaan sebelum parsing body dan penulisan ke basis data. |
| 3 | **Tanpa Login** (tidak terautentikasi) | `GET /api/v1/items/[id]`, `PATCH /api/v1/items/[id]`, `DELETE /api/v1/items/[id]` | Tamu tanpa cookie atau membawa cookie palsu (`better-auth.session_token=palsu.tidak.valid`) | **`401 Unauthorized`** | Better Auth memverifikasi tanda tangan & keberadaan sesi di tabel `session`. Karena cookie tidak ada atau tidak valid, `ambilSesi()` mengembalikan `null` dan mengembalikan `401` tanpa menyentuh tabel `Product`. |
| 4 | **Tanpa Login** (rute halaman terlindungi) | Halaman `/dasbor` dan `/admin/*` | Tamu tanpa cookie / cookie palsu | **`307 Redirect` ke `/masuk`** (tidak merender konten terlindungi) | `src/proxy.ts` memberi pengalihan optimistik cepat saat cookie tidak ada; bila cookie dipalsukan, `sesiWajib()` di Server Component `/dasbor` memvalidasi sesi ke DB dan tetap mengalihkan ke `/masuk` (mitigasi bypass middleware). |
| 5 | **Peran Salah** (eskalasi hak istimewa vertikal) | `GET /api/v1/pengguna` | Budi (`budi@contoh.test`, peran DB `BUYER` / peran aplikasi `PENGGUNA`) | **`403 Forbidden`** | Budi sudah terautentikasi secara sah (bukan `401`), tetapi tidak memiliki izin `pengguna:lihat` pada matriks `IZIN` di `lib/otorisasi.ts` (`boleh(p, "pengguna:lihat") === false`). Hanya `ADMIN` yang boleh melihat daftar pengguna. |
| 6 | **Peran Salah** (eskalasi hak istimewa vertikal) | `POST /api/v1/products` | Budi (`budi@contoh.test`, peran `PENGGUNA`) atau `seller@contoh.test` (dipetakan `PENGGUNA`) | **`403 Forbidden`** | Klien telah terautentikasi, namun tidak memiliki izin `item:buat` yang dibatasi hanya untuk `ADMIN` (`boleh(p, "item:buat") === false`). |
| 7 | **Peran Salah** (eskalasi hak istimewa vertikal) | `DELETE /api/v1/items/[id]` | Budi (`budi@contoh.test`, peran `PENGGUNA`) — bahkan terhadap item miliknya sendiri | **`403 Forbidden`** | Route Handler `DELETE /api/v1/items/[id]` memeriksa `boleh(p, "item:hapus")` setelah `ambilSesi()`. Karena operasi hapus API hanya diizinkan untuk `ADMIN`, pengguna non-admin ditolak dengan `403`. |
| 8 | **Objek Milik Pengguna Lain** (IDOR / akses lintas pemilik) | `GET /api/v1/items/[id_milik_ani]` | Budi (`budi@contoh.test`, `PENGGUNA`) mengakses item `cmxxhjjjy0000lciyxalytzgu` milik Ani (`ani@contoh.test`) | **`404 Not Found`** | Kueri Prisma disaring menggunakan `where: { id, ...cakupanItem(p) }` (`pemilikId: p.id`). Status **`404`** dipilih alih-alih `403` agar penyerang tidak dapat melakukan *object enumeration* (tidak mengetahui apakah ID milik pengguna lain tersebut ada atau tidak). |
| 9 | **Objek Milik Pengguna Lain** (IDOR / mutasi lintas pemilik) | `PATCH /api/v1/items/[id_milik_ani]` | Budi (`budi@contoh.test`, `PENGGUNA`) mencoba mengubah nama/harga item milik Ani | **`404 Not Found`** | `prisma.product.updateMany` dijalankan dengan cakupan dinamis `{ id, pemilikId: p.id }`. Karena `hasil.count === 0`, server mengembalikan **`404`** (menyamarkan keberadaan objek milik Ani), tidak mengubah baris DB, serta mencatat kejadian keamanan terstruktur `catatKejadian("akses_ditolak", ...)` melalui [`lib/log.ts`](../lib/log.ts). |

### Ringkasan Prinsip Pemilihan Status HTTP
- **`401 Unauthorized`**: Identitas klien belum diketahui atau sesi tidak sah/kedaluwarsa.
- **`403 Forbidden`**: Identitas klien sah, tetapi **perannya** tidak memiliki izin atas endpoint atau aksi tersebut (hak akses vertikal).
- **`404 Not Found`**: Klien terautentikasi mencoba membaca/mengubah **objek privat milik pengguna lain**; `404` dipilih untuk mencegah kebocoran eksistensi ID (*anti-enumeration*).

---

## 4. Alasan Basis Data Uji Terpisah dan Risiko Memakai Basis Data Pengembangan

Pada proyek LockFaktur, basis data pengembangan berjalan di `localhost:5432/stokvault` (`.env`), sedangkan pengujian integrasi dan E2E memakai basis data terpisah **`localhost:5432/produk_test`** (`.env.test`), dilengkapi pengaman eksplisit pada [`tests/datauji.ts`](../tests/datauji.ts):

```ts
const dbUrl = process.env.DATABASE_URL ?? "";
if (!dbUrl.includes("produk_test")) {
  throw new Error(`Menolak menjalankan buatDataUji() di luar basis data uji: ${dbUrl}`);
}
```

### A. Alasan Integration Test dan E2E Test Memakai Basis Data Uji Terpisah
1. **Isolasi dan Determinisme Hasil Uji (*Reproducibility*):** Setiap rangkaian pengujian harus dimulai dari kondisi data yang persis sama (*known clean state*). Dengan basis data uji terpisah (`produk_test`), fungsi `buatDataUji()` dapat mengosongkan tabel dan menanam ulang data seed secara deterministik sebelum pengujian berjalan sehingga hasilnya selalu konsisten.
2. **Kebebasan Menjalankan Operasi Destruktif & Migrasi Otomatis:** Integration test dan E2E test secara aktif melakukan `INSERT`, `UPDATE`, `DELETE`, penghapusan masal (`deleteMany()`), dan penerapan migrasi (`npm run db:test` / `prisma migrate deploy`). Basis data khusus uji memungkinkan reset total kapan saja tanpa konsekuensi bagi lingkungan lain.
3. **Akurasi Assertion Berbasis State Database:** Pengujian seperti verifikasi jumlah total paginasi (`meta.total`), urutan item, atau pengecekan `sisaBaris === 1` setelah penolakan IDOR hanya valid bila tidak ada data liar lain yang memengaruhi hasil kueri.
4. **Kemandirian Eksekusi Lokal dan CI/CD:** Pengembang dapat menjalankan `npm run test:run` berulang kali sembari tetap membuka aplikasi pengembangan (`next dev`) di `stokvault`, dan pipeline CI dapat membuat/menghancurkan basis data uji sementara secara otomatis.
5. **Keamanan Pengujian Skenario Negatif:** Uji keamanan (payload XSS, SQLi, rotasi/pencabutan kunci, percobaan *brute-force*) terkurung aman di `produk_test` tanpa mencemari basis data kerja.

### B. Risiko Menjalankan Pengujian pada Basis Data Pengembangan (`stokvault`)
1. **Kehilangan dan Kerusakan Data Pengembangan (*Data Loss / Corruption*):** Pembersihan otomatis di `beforeEach` / `buatDataUji()` (seperti `prisma.transactionItem.deleteMany()`, `prisma.product.deleteMany()`, `prisma.user.deleteMany()`) akan menghapus data katalog, akun uji manual, maupun riwayat transaksi yang sedang dipakai untuk pengembangan fitur dan demo.
2. **Pengujian Menjadi Tidak Stabil (*Flaky Tests*):** Keberadaan data manual di basis data pengembangan dapat memicu kegagalan acak, misalnya bentrok constraint unik (`Product_supplierId_sku_key`), melesetnya assertion jumlah record (`total`), atau berubahnya urutan hasil `findMany()`.
3. **Pencemaran Data Sampah (*Data Pollution*):** Apabila pengujian gagal atau dihentikan sebelum fase pembersihan (*teardown*), payload uji (seperti string XSS `<img src=x onerror=...>`, SKU acak `manual-<uuid>`, atau akun dummy) akan tertinggal dan merusak tampilan antarmuka pengembangan.
4. **Konflik Kunci dan Transaksi (*Lock Contention / Race Condition*):** Menjalankan pengujian otomatis secara bersamaan dengan server `next dev` yang mengakses tabel sama dapat menimbulkan *lock timeout*, *deadlock*, atau kegagalan integritas referensial (`P2003`).
5. **Risiko Salah Konfigurasi ke Lingkungan Lebih Kritis:** Membiasakan pengujian memakai basis data yang sama dengan pengembangan menghilangkan batas aman (*blast radius*) dan meningkatkan risiko fatal jika suatu saat variabel `DATABASE_URL` keliru mengarah ke basis data *staging* atau produksi.

---

## 5. Rancangan Data Seed Sintetis untuk Pengujian

Seluruh data seed dirancang deterministik (ID dan email tetap), menggunakan domain cadangan RFC 2606/6761 (`@contoh.test`), dan hanya dijalankan pada basis data uji `produk_test`.

### A. Entitas Pendukung (Supplier & Hotel Sintetis)

| Entitas | ID Sintetis | Slug | Nama | Peran dalam Pengujian |
| :--- | :--- | :--- | :--- | :--- |
| `Supplier` | `cm000000000000000000sup01` | `alam-zempol` | `CV. Alam Zempol` | Supplier utama pemilik katalog produk dan transaksi konsinyasi. |
| `Hotel` | `cm000000000000000000htl01` | `grand-hyatt-uji` | `Grand Hyatt Uji` | Hotel 1 — penerima transaksi konsinyasi & konteks AAD Brankas #1. |
| `Hotel` | `cm000000000000000000htl02` | `ayana-resort-uji` | `Ayana Resort Uji` | Hotel 2 — pembanding isolasi lintas hotel (uji AAD Brankas & IDOR). |

### B. Daftar Akun Sintetis dan Perannya

> Kata sandi seluruh akun uji ditetapkan secara lokal pada skrip seed uji (contoh: `UjiLockFaktur!2026`, memenuhi aturan panjang 8–128 karakter Better Auth) dan tidak pernah dipakai ulang pada layanan nyata mana pun.

| No | ID User Sintetis | Nama | Email Sintetis | Peran DB (`user.role`) | Peran Aplikasi (`lib/dal.ts`) | Relasi Organisasi | Fungsi dalam Skenario Pengujian |
| :-: | :--- | :--- | :--- | :---: | :---: | :--- | :--- |
| 1 | `cm000000000000000000000a1` | Ani (Pengguna Uji A) | `ani@contoh.test` | `BUYER` | `PENGGUNA` | `Grand Hyatt Uji` | Pemilik sah item uji A (uji baca/ubah pemilik `200`, pembuat pesanan hotel, dan target objek pada uji IDOR). |
| 2 | `cm000000000000000000000b2` | Budi (Pengguna Uji B) | `budi@contoh.test` | `BUYER` | `PENGGUNA` | `Ayana Resort Uji` | Pengguna non-pemilik (uji IDOR `404` terhadap item Ani, uji isolasi dasbor, serta uji peran salah `403` ke endpoint admin). |
| 3 | `cm000000000000000000slr03` | Citra (Staf Supplier Uji) | `seller@contoh.test` | `SELLER` | `PENGGUNA` | `CV. Alam Zempol` | Uji operasional supplier (pengiriman & penguncian Ed25519) sekaligus memastikan peran `SELLER` tetap ditolak (`403`) pada endpoint khusus `ADMIN`. |
| 4 | `cm00000000000000000admin4` | Admin Uji | `admin@contoh.test` | `ADMIN` | `ADMIN` | `CV. Alam Zempol` | Uji hak akses penuh (`GET /api/v1/pengguna` → `200`, `POST /api/v1/products` → `201`, `PATCH`/`DELETE` lintas pemilik). |

### C. Daftar Item (`Product`) Milik Masing-Masing Akun

| No | Pemilik (`pemilikId`) | SKU Sintetis | Nama Produk Sintetis | Kategori | Ukuran | Harga (`unitPrice`) | `isActive` | Tujuan Pengujian Spesifik |
| :-: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | **Ani** (`ani@contoh.test`) | `ani-item-aktif` | `Sabun Herbal Ani (Tersedia)` | `SOAP` | `100g` | `25000` | `true` | Uji `GET`/`PATCH` oleh pemilik (`200`), uji IDOR oleh Budi (`404`), dan uji pencarian publik (`GET /api/v1/items?q=`). |
| 2 | **Ani** (`ani@contoh.test`) | `ani-item-nonaktif` | `Toner Herbal Ani (Tidak Tersedia)` | `FACE CARE` | `100ml` | `45000` | `false` | Uji filter visibilitas publik & anti-SQL Injection agar item `isActive: false` tidak pernah bocor di `GET /api/v1/items?q=`. |
| 3 | **Budi** (`budi@contoh.test`) | `budi-item-aktif` | `Losion Melati Budi (Tersedia)` | `BODY CARE` | `200ml` | `60000` | `true` | Memastikan `/dasbor` milik Budi hanya menampilkan item miliknya sendiri (`cakupanItem(p)`). |
| 4 | **Citra** (`seller@contoh.test`) | `slr-item-uji` | `Lulur Bali Supplier Uji` | `BODY CARE` | `150g` | `48000` | `true` | Uji pengelolaan item milik akun `SELLER` dan verifikasi penolakan `DELETE /api/v1/items/[id]` (`403`) bagi non-admin. |
| 5 | **Admin** (`admin@contoh.test`) | `adm-item-katalog` | `Minyak Esensial Serai Master` | `AROMA` | `50ml` | `85000` | `true` | Uji katalog master dan skenario `DELETE` sukses (`204`) untuk produk yang tidak memiliki relasi transaksi. |
| 6 | **Admin** (`admin@contoh.test`) | `adm-item-terikat` | `Sampo Kemiri Konsinyasi` | `HAIR CARE` | `250ml` | `55000` | `true` | Ditautkan ke 1 `TransactionItem` pada transaksi uji `TRX-UJI-001` (antara `CV. Alam Zempol` dan `Grand Hyatt Uji`) untuk menguji penolakan `DELETE` (`409 Conflict` / `P2003`) serta verifikasi tanda tangan Ed25519. |

### D. Alasan Tidak Memakai Data Nyata dalam Pengujian
1. **Perlindungan Privasi & Kepatuhan Regulasi (UU PDP / GDPR):** Memakai nama asli, alamat email, nomor telepon, atau catatan transaksi bisnis nyata untuk pengujian melanggar prinsip minimisasi data serta privasi pengguna (*Personally Identifiable Information* / PII).
2. **Mencegah Kebocoran Kredensial dan Rahasia di Repositori & Log CI:** File seed (`tests/datauji.ts`, `prisma/seed.ts`) umumnya disimpan di sistem kontrol versi (Git) dan terbaca pada log pengujian otomatis. Data nyata di dalam skrip uji berisiko tinggi terekspos ke publik atau pihak tidak berwenang.
3. **Menghindari Efek Samping ke Dunia Nyata:** Email nyata berisiko menerima notifikasi atau email reset sandi secara tidak sengaja saat pengujian berjalan. Penggunaan domain cadangan `.test` (`@contoh.test`) sesuai RFC 2606/6761 menjamin alamat tidak akan pernah dirutekan ke server email sungguhan.
4. **Kontrol Penuh atas Skenario Batas (*Edge Cases*) & Determinisme:** Data nyata jarang memuat seluruh kondisi uji yang dibutuhkan sekaligus (misal item `isActive: false`, batas tepat 3/120 karakter, produk terikat vs tidak terikat transaksi). Data sintetis dapat dirancang persis untuk tiap kasus uji dan selalu dapat direproduksi identik.
5. **Kepatuhan Etika Pengujian Keamanan:** Pengujian negatif seperti simulasi IDOR, injeksi SQL, dan Stored XSS hanya boleh menargetkan akun serta objek buatan sendiri di lingkungan uji lokal agar tidak membahayakan maupun mengganggu pengguna sebenarnya.
