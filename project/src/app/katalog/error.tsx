"use client";

import { useEffect } from "react";

export default function KatalogError({
  error,
  reset: retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("galat katalog", error.digest);
  }, [error.digest]);

  return (
    <main role="alert" className="min-h-screen bg-[#f4f5f1] text-[#242923] p-4 sm:p-8">
      <div className="max-w-2xl mx-auto panel p-6 sm:p-8 space-y-4">
        <h1 className="font-serif text-2xl font-medium text-stone-900">
          Katalog gagal dimuat
        </h1>
        <p className="text-sm text-stone-600">
          Periksa koneksi Anda, lalu coba lagi.
        </p>
        <button
          type="button"
          className="button-primary"
          onClick={() => retry()}
        >
          Coba lagi
        </button>
      </div>
    </main>
  );
}
