import { connection } from "next/server";
import { ambilCuaca } from "@/lib/eksternal/cuaca";

function formatJamWib(waktuIso: string): string {
  const match = /T(\d{2}:\d{2})/.exec(waktuIso);
  if (match) {
    return match[1];
  }

  return new Date(waktuIso).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Server Component asinkron untuk menampilkan suhu sekitar kampus dari Open-Meteo.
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
        Data suhu kampus belum tersedia. Katalog tetap dapat digunakan.
      </p>
    );
  }

  const jamWib = formatJamWib(cuaca.waktu);

  return (
    <p className="mt-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-stone-700">
      Suhu di sekitar kampus:{" "}
      <strong className="font-semibold text-stone-900">{cuaca.suhuC} °C</strong>{" "}
      (data pukul {jamWib} WIB, sumber Open-Meteo)
    </p>
  );
}
