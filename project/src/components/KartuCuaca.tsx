import { connection } from "next/server";
import { ambilCuaca } from "@/lib/eksternal/cuaca";

function formatJamWita(waktuIso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(waktuIso);
  if (match) {
    return match[1];
  }

  return new Date(waktuIso).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Makassar",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Server Component asinkron untuk menampilkan suhu wilayah distribusi hotel mitra (Bali)
 * dari Open-Meteo guna membantu pemantauan kondisi penyimpanan & pengiriman produk organik.
 * Selalu dijalankan dinamis per permintaan (tidak di-cache) dan gagal secara anggun.
 */
export async function KartuCuaca() {
  await connection();
  const cuaca = await ambilCuaca();

  if (!cuaca) {
    return (
      <p
        role="status"
        className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
      >
        Info cuaca distribusi Bali sementara tidak tersedia. Katalog tetap dapat digunakan.
      </p>
    );
  }

  const jamWita = formatJamWita(cuaca.waktu);
  const catatanSuhu =
    cuaca.suhuC >= 31
      ? "Suhu tinggi — disarankan pengiriman tertutup/berpendingin untuk produk organik."
      : "Kondisi suhu normal untuk pengiriman & penyimpanan amenities.";

  return (
    <p
      role="status"
      className="mt-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-stone-700"
    >
      Cuaca wilayah distribusi Bali:{" "}
      <strong className="font-semibold text-stone-900">{cuaca.suhuC} °C</strong>{" "}
      (pukul {jamWita} WITA, Open-Meteo) · {catatanSuhu}
    </p>
  );
}
