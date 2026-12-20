import type { NextRequest } from "next/server";
import {
  getRequestPathname,
  internalErrorProblem,
  problem,
} from "@/lib/api/problem";
import { ambilSesi } from "@/lib/dal";
import { boleh } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk mengakses daftar pengguna.",
      instance,
    );
  }

  if (!boleh(p, "pengguna:lihat")) {
    return problem(
      403,
      "Forbidden",
      "Anda tidak memiliki izin untuk melihat daftar pengguna.",
      instance,
    );
  }

  try {
    const users = await prisma.user.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
    });

    return Response.json({ data: users }, { status: 200 });
  } catch (error) {
    console.error("GET /api/v1/pengguna failed:", error);
    return internalErrorProblem(instance);
  }
}
