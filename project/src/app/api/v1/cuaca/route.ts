import { connection, type NextRequest } from "next/server";
import { ambilCuaca } from "@/lib/eksternal/cuaca";
import { getRequestPathname, serviceUnavailableProblem } from "@/lib/api/problem";

export async function GET(request: NextRequest) {
  await connection();
  const instance = getRequestPathname(request);
  const cuaca = await ambilCuaca();

  if (!cuaca) {
    return serviceUnavailableProblem(
      "Layanan cuaca belum dapat dihubungi. Coba lagi beberapa saat.",
      instance,
    );
  }

  return Response.json(cuaca, {
    status: 200,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

