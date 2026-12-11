export default function KatalogLoading() {
  return (
    <main aria-busy="true" className="min-h-screen bg-[#f4f5f1] text-[#242923] p-4 sm:p-8">
      <p className="sr-only">Memuat katalog…</p>
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 animate-pulse">
          <div className="h-9 w-52 rounded-md bg-stone-200" />
          <div className="h-4 w-48 rounded bg-stone-200" />
        </div>

        <div className="panel mt-4 overflow-hidden p-6 space-y-5 animate-pulse">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="h-6 w-64 rounded bg-stone-200" />
              <div className="h-4 w-80 max-w-full rounded bg-stone-200" />
              <div className="h-3.5 w-44 rounded bg-stone-200" />
            </div>
            <div className="h-9 w-32 rounded-md bg-stone-200" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className="rounded-lg border border-stone-200 bg-stone-50 p-4 space-y-3"
              >
                <div className="h-4 w-3/4 rounded bg-stone-200" />
                <div className="h-3.5 w-1/2 rounded bg-stone-200" />
                <div className="h-4 w-1/3 rounded bg-stone-200" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
