import type { NextRequest } from "next/server";
import { ambilSesi } from "@/lib/dal";
import { boleh } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";
import { productIdSchema } from "@/lib/validations";
import {
  getRequestPathname,
  internalErrorProblem,
  notFoundProblem,
  parseIdParam,
  problem,
} from "@/lib/api/problem";
import { productTransactionItemSelect } from "@/lib/api/products";

type ProductRelationRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  request: NextRequest,
  context: ProductRelationRouteContext,
) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk melihat riwayat item transaksi produk.",
      instance,
    );
  }

  if (!boleh(p, "transaksi:lihat-riwayat")) {
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat melihat riwayat item transaksi produk.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, productIdSchema, instance);

  if (!idResult.ok) {
    return idResult.response;
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: idResult.id },
      select: {
        id: true,
        transactionItems: {
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          select: productTransactionItemSelect,
        },
      },
    });

    if (!product) {
      return notFoundProblem(
        `Product with ID '${idResult.id}' was not found.`,
        instance,
      );
    }

    return Response.json(
      {
        data: product.transactionItems,
        meta: {
          productId: product.id,
          total: product.transactionItems.length,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("GET /api/v1/products/[id]/transaction-items failed:", error);
    return internalErrorProblem(instance);
  }
}
