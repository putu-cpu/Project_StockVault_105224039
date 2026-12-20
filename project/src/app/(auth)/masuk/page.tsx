import { FormMasuk } from "./form-masuk";

export default function HalamanMasuk() {
  return (
    <main className="min-h-[calc(100vh-3.5rem)] bg-[#f4f5f1] px-4 py-12 text-[#242923]">
      <div className="mx-auto max-w-md rounded-xl border border-[#e5e8e1] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 space-y-1">
          <p className="text-xs font-bold tracking-wider text-[#517b62] uppercase">
            StokVault Auth
          </p>
          <h1 className="text-2xl font-semibold text-[#242923]">Masuk ke Akun</h1>
          <p className="text-sm text-[#72786f]">
            Gunakan email dan kata sandi terdaftar untuk mengakses dasbor.
          </p>
        </div>

        <FormMasuk />
      </div>
    </main>
  );
}
