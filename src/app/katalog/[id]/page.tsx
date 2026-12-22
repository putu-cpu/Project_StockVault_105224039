import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { cuidIdSchema } from "@/lib/validations";
import { formatIDR } from "@/src/data/mockData";

interface DetailItemPageProps {
  params: Promise<{ id: string }>;
}

async function DetailItemKonten({ params }: DetailItemPageProps) {
  const { id } = await params;
  const parsed = cuidIdSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
  }

  const item = await prisma.product.findUnique({
    where: { id: parsed.data },
    select: {
      id: true,
      sku: true,
      name: true,
      category: true,
      size: true,
      unitPrice: true,
      isActive: true,
    },
  });

  if (!item) {
    notFound();
  }

  return (
    <article className="bg-white border border-stone-200 rounded-lg p-6 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-4">
        <span className="catalog-category-badge">{item.category}</span>
        <span className="text-xs font-medium text-stone-500">SKU: {item.sku}</span>
      </div>

      <h1 className="text-2xl font-bold text-stone-900">
        {item.name}
      </h1>

      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-stone-100 text-sm">
        <div>
          <dt className="text-stone-500">Ukuran</dt>
          <dd className="font-medium text-stone-900">{item.size}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Harga Satuan</dt>
          <dd className="font-semibold text-stone-900">{formatIDR(item.unitPrice)}</dd>
        </div>
        <div>
          <dt className="text-stone-500">Status</dt>
          <dd className="font-medium text-stone-900">
            {item.isActive ? "Tersedia" : "Tidak Tersedia"}
          </dd>
        </div>
      </dl>
    </article>
  );
}

export default function DetailItemPage({ params }: DetailItemPageProps) {
  return (
    <main className="min-h-screen bg-[#f4f5f1] text-[#242923] p-4 sm:p-8">
      <div className="max-w-3xl mx-auto space-y-6">
        <Link
          href="/katalog"
          className="inline-flex items-center gap-2 text-sm font-semibold text-stone-700 hover:text-stone-900 transition-colors bg-white px-3.5 py-2 rounded-md border border-stone-200 shadow-sm"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Kembali ke Katalog
        </Link>

        <Suspense
          fallback={
            <div className="bg-white border border-stone-200 rounded-lg p-6 text-sm text-stone-500">
              Memuat detail item...
            </div>
          }
        >
          <DetailItemKonten params={params} />
        </Suspense>
      </div>
    </main>
  );
}
