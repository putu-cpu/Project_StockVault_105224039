import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, Building2 } from "lucide-react";
import { daftarProductPublik } from "@/lib/layanan/product";
import { KartuCuaca } from "@/src/components/KartuCuaca";
import { ProductCatalogTable } from "@/src/components/ProductCatalogTable";

export default async function KatalogPage() {
  const { items, diambilPada } = await daftarProductPublik();

  return (
    <main className="min-h-screen bg-[#f4f5f1] text-[#242923] p-4 sm:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700 hover:text-stone-900 transition-colors bg-white px-3.5 py-2 rounded-md border border-stone-200 shadow-sm"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Kembali ke Dashboard Utama
          </Link>
          <div className="eyebrow flex items-center gap-2 text-xs font-bold tracking-wider text-stone-500 uppercase">
            <Building2 size={14} className="text-emerald-700" aria-hidden="true" />
            CV. Alam Zempol &middot; Katalog Publik
          </div>
        </div>

        <ProductCatalogTable
          products={items}
          diambilPada={diambilPada}
          cuacaSlot={
            <Suspense
              fallback={
                <p className="mt-2 text-xs text-stone-500">Memuat suhu kampus…</p>
              }
            >
              <KartuCuaca />
            </Suspense>
          }
        />
      </div>
    </main>
  );
}
