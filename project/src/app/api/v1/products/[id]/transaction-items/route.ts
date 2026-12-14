import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { productIdSchema } from "@/lib/validations";
import {
  getRequestPathname,
  internalErrorProblem,
  notFoundProblem,
  parseIdParam,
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
