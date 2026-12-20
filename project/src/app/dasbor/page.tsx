import { Suspense } from "react";
import Link from "next/link";
import { sesiWajib } from "@/lib/dal";
import { daftarItemMilik } from "@/lib/layanan/item";
import { boleh } from "@/lib/otorisasi";
import { TombolKeluar } from "@/src/components/TombolKeluar";
import { FormHapusItem } from "./form-hapus-item";
import { FormTambahItem } from "./form-tambah-item";

async function DasborContent() {
  const p = await sesiWajib();
  const items = await daftarItemMilik(p);
  const adalahAdmin = boleh(p, "item:kelola-semua");
  const bolehBuatItem = boleh(p, "item:buat");
  const bolehHapusItem = boleh(p, "item:hapus");

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="space-y-5 rounded-xl border border-[#e5e8e1] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e5e8e1] pb-4">
          <div>
            <p className="text-xs font-bold tracking-wider text-[#517b62] uppercase">
              Dasbor Terproteksi
            </p>
            <h1 className="text-2xl font-semibold text-[#242923]">
              Selamat datang, {p.name}
            </h1>
          </div>
          <TombolKeluar />
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div className="rounded-md border border-[#e5e8e1] bg-[#fbfcf9] p-3">
            <dt className="text-xs text-[#72786f]">Email</dt>
            <dd className="mt-1 font-medium text-[#242923]">{p.email}</dd>
          </div>
          <div className="rounded-md border border-[#e5e8e1] bg-[#fbfcf9] p-3">
            <dt className="text-xs text-[#72786f]">Peran Otorisasi</dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-[#225c47]">
              {p.peran} ({p.roleAsli})
            </dd>
          </div>
          <div className="rounded-md border border-[#e5e8e1] bg-[#fbfcf9] p-3">
            <dt className="text-xs text-[#72786f]">Cakupan Item</dt>
            <dd className="mt-1 text-xs font-medium text-[#242923]">
              {adalahAdmin ? "Semua item (ADMIN)" : "Hanya item milik sendiri"}
            </dd>
          </div>
        </dl>
      </section>

      {bolehBuatItem ? (
        <section className="rounded-xl border border-[#e5e8e1] bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-[#242923]">
            Tambah Item Baru (Admin)
          </h2>
          <FormTambahItem />
        </section>
      ) : (
        <section className="rounded-xl border border-[#e5e8e1] bg-white p-5 text-sm text-[#72786f] shadow-sm">
          Mode baca saja: hanya akun <strong className="font-semibold text-[#242923]">ADMIN</strong> yang dapat menambah atau menghapus item katalog.
        </section>
      )}

      <section className="rounded-xl border border-[#e5e8e1] bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-[#242923]">
            Daftar Item dalam Cakupan ({items.length})
          </h2>
          <div className="flex gap-3 text-xs font-semibold">
            <Link href="/katalog" className="text-[#225c47] hover:underline">
              Katalog Publik
            </Link>
            <Link href="/" className="text-[#72786f] hover:underline">
              Beranda Utama
            </Link>
          </div>
        </div>

        {items.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed border-[#d6dbd1] bg-[#fbfcf9] p-4 text-sm text-[#72786f]">
            {bolehBuatItem
              ? "Belum ada item di dalam daftar. Tambahkan item baru di atas."
              : "Belum ada item dalam cakupan Anda."}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[#e5e8e1]">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-[#242923]">{item.name}</p>
                  <p className="text-xs text-[#72786f]">
                    {item.category} · {item.size} · Rp
                    {item.unitPrice.toLocaleString("id-ID")} ·{" "}
                    <span className="font-mono">
                      pemilikId: {item.pemilikId ?? "-"}
                    </span>
                  </p>
                </div>
                {bolehHapusItem ? <FormHapusItem id={item.id} /> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export default function HalamanDasbor() {
  return (
    <main className="min-h-[calc(100vh-3.5rem)] bg-[#f4f5f1] px-4 py-10 text-[#242923]">
      <Suspense
        fallback={
          <div className="mx-auto max-w-4xl rounded-xl border border-[#e5e8e1] bg-white p-6 text-sm text-[#72786f]">
            Memuat sesi pengguna dan daftar item...
          </div>
        }
      >
        <DasborContent />
      </Suspense>
    </main>
  );
}
