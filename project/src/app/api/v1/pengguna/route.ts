import type { NextRequest } from "next/server";
import {
  getRequestPathname,
  internalErrorProblem,
  problem,
} from "@/lib/api/problem";
import { ambilSesi } from "@/lib/dal";
import { boleh } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";
import { extractClientIp, logSecurityEvent } from "@/lib/security-logger";

export async function GET(request: NextRequest) {
  const instance = getRequestPathname(request);
  const src_ip = extractClientIp(request);
  const request_id = request.headers.get("x-request-id") ?? undefined;
  const p = await ambilSesi();
  if (!p) {
    logSecurityEvent({
      event_type: "auth_session_denied",
      severity: "WARN",
      request_id,
      src_ip,
      method: "GET",
      path: instance,
      status: 401,
      outcome: "deny",
      reason: "missing_or_invalid_session",
    });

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
    logSecurityEvent({
      event_type: "rbac_access_denied",
      severity: "HIGH",
      request_id,
      src_ip,
      actor_id: p.id,
      actor_role: p.peran,
      method: "GET",
      path: instance,
      status: 403,
      outcome: "deny",
      reason: "missing_permission_pengguna_lihat",
    });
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
