import { revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import {
  conflictProblem,
  getRequestPathname,
  internalErrorProblem,
  parseIdParam,
  parseJsonBody,
  problem,
  validationProblem,
} from "@/lib/api/problem";
import { getPrismaErrorCode, productSelect } from "@/lib/api/products";
import { ambilSesi } from "@/lib/dal";
import { hapusItemMilik } from "@/lib/layanan/item";
import { boleh, cakupanItem } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";
import { extractClientIp, logSecurityEvent } from "@/lib/security-logger";
import { cuidIdSchema, productPatchSchema } from "@/lib/validations";

type ItemRouteContext = {
  params: Promise<{ id: string }>;
};

const itemSelect = {
  ...productSelect,
  pemilikId: true,
} as const;

export async function GET(request: NextRequest, context: ItemRouteContext) {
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
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk mengakses item.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, cuidIdSchema, instance);
  if (!idResult.ok) {
    return idResult.response;
  }

  try {
    const item = await prisma.product.findFirst({
      where: {
        id: idResult.id,
        ...cakupanItem(p),
      },
      select: itemSelect,
    });

    if (!item) {
      logSecurityEvent({
        event_type: "idor_object_not_found",
        severity: "WARN",
        request_id,
        src_ip,
        actor_id: p.id,
        actor_role: p.peran,
        method: "GET",
        path: instance,
        status: 404,
        outcome: "deny",
        reason: "item_not_found_or_out_of_scope",
        metadata: { targetId: idResult.id },
      });
      return problem(404, "Not Found", "Item tidak ditemukan.", instance);
    }

    return Response.json({ data: item }, { status: 200 });
  } catch (error) {
    console.error("GET /api/v1/items/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}

export async function PATCH(request: NextRequest, context: ItemRouteContext) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk memperbarui item.",
      instance,
    );
  }

  if (!boleh(p, "item:ubah")) {
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat mengubah item.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, cuidIdSchema, instance);
  if (!idResult.ok) {
    return idResult.response;
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsedBody = productPatchSchema.safeParse(bodyResult.data);
  if (!parsedBody.success) {
    return validationProblem(parsedBody.error, instance);
  }

  try {
    const updated = await prisma.product.updateMany({
      where: {
        id: idResult.id,
        ...cakupanItem(p),
      },
      data: parsedBody.data,
    });

    if (updated.count === 0) {
      return problem(404, "Not Found", "Item tidak ditemukan.", instance);
    }

    const item = await prisma.product.findFirst({
      where: {
        id: idResult.id,
        ...cakupanItem(p),
      },
      select: itemSelect,
    });

    revalidateTag("product", "max");

    return Response.json({ data: item }, { status: 200 });
  } catch (error) {
    const code = getPrismaErrorCode(error);
    if (code === "P2002") {
      return conflictProblem(
        "A product with this SKU already exists for the supplier.",
        instance,
      );
    }

    console.error("PATCH /api/v1/items/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}

export async function DELETE(request: NextRequest, context: ItemRouteContext) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk menghapus item.",
      instance,
    );
  }

  if (!boleh(p, "item:hapus")) {
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat menghapus item.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, cuidIdSchema, instance);
  if (!idResult.ok) {
    return idResult.response;
  }

  try {
    const hasil = await hapusItemMilik(p, idResult.id);
    if (hasil.count === 0) {
      return problem(404, "Not Found", "Item tidak ditemukan.", instance);
    }

    revalidateTag("product", "max");

    return new Response(null, { status: 204 });
  } catch (error) {
    const code = getPrismaErrorCode(error);
    if (code === "P2003") {
      return conflictProblem(
        `Item dengan ID '${idResult.id}' tidak dapat dihapus karena masih dirujuk oleh data transaksi.`,
        instance,
      );
    }

    console.error("DELETE /api/v1/items/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}
