import "server-only";
import { z } from "zod";

const cuacaResponseSchema = z.object({
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
  }),
});

export type Cuaca = {
  suhuC: number;
  waktu: string;
};

const DEFAULT_CUACA_API_URL = "https://api.open-meteo.com/v1/forecast";

/**
 * Mengambil suhu dan waktu pengamatan terkini wilayah distribusi hotel mitra (Bali)
 * dari layanan cuaca eksternal Open-Meteo.
 * Mengembalikan null bila permintaan gagal, timeout, atau format berubah.
 */
export async function ambilCuaca(
  lat = -8.65,
  lon = 115.22,
): Promise<Cuaca | null> {
  try {
    const url = new URL(process.env.CUACA_API_URL ?? DEFAULT_CUACA_API_URL);
    url.searchParams.set("latitude", String(lat));
    url.searchParams.set("longitude", String(lon));
    url.searchParams.set("current", "temperature_2m");
    url.searchParams.set("timezone", "Asia/Makassar");

    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
    });

    if (!res.ok) {
      console.error("cuaca: status", res.status);
      return null;
    }

    const json: unknown = await res.json();
    const parsed = cuacaResponseSchema.safeParse(json);

    if (!parsed.success) {
      console.error("cuaca: format respons berubah");
      return null;
    }

    return {
      suhuC: parsed.data.current.temperature_2m,
      waktu: parsed.data.current.time,
    };
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("cuaca: gagal", errorName);
    return null;
  }
}
