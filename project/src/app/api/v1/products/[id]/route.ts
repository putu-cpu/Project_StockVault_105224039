import { revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { ambilSesi } from "@/lib/dal";
import { boleh } from "@/lib/otorisasi";
import { productIdSchema, productPatchSchema } from "@/lib/validations";
import {
  conflictProblem,
  getRequestPathname,
  internalErrorProblem,
  notFoundProblem,
  parseIdParam,
  parseJsonBody,
  problem,
  validationProblem,
} from "@/lib/api/problem";
import { getPrismaErrorCode, productSelect } from "@/lib/api/products";

type ProductRouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: ProductRouteContext) {
  const instance = getRequestPathname(request);
  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, productIdSchema, instance);

  if (!idResult.ok) {
    return idResult.response;
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: idResult.id },
      select: productSelect,
    });

    if (!product) {
      return notFoundProblem(
        `Product with ID '${idResult.id}' was not found.`,
        instance,
      );
    }

    return Response.json({ data: product }, { status: 200 });
  } catch (error) {
    console.error("GET /api/v1/products/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}

export async function PATCH(request: NextRequest, context: ProductRouteContext) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk mengubah produk.",
      instance,
    );
  }

  if (!boleh(p, "item:ubah")) {
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat mengubah produk.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, productIdSchema, instance);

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
    const updated = await prisma.product.update({
      where: { id: idResult.id },
      data: parsedBody.data,
      select: productSelect,
    });

    revalidateTag("product", "max");

    return Response.json({ data: updated }, { status: 200 });
  } catch (error) {
    const code = getPrismaErrorCode(error);
    if (code === "P2025") {
      return notFoundProblem(
        `Product with ID '${idResult.id}' was not found.`,
        instance,
      );
    }
    if (code === "P2002") {
      return conflictProblem(
        "A product with this SKU already exists for the supplier.",
        instance,
      );
    }

    console.error("PATCH /api/v1/products/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}

export async function DELETE(
  request: NextRequest,
  context: ProductRouteContext,
) {
  const instance = getRequestPathname(request);
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk menghapus produk.",
      instance,
    );
  }

  if (!boleh(p, "item:hapus")) {
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat menghapus produk.",
      instance,
    );
  }

  const { id: rawId } = await context.params;
  const idResult = parseIdParam(rawId, productIdSchema, instance);

  if (!idResult.ok) {
    return idResult.response;
  }

  try {
    const existing = await prisma.product.findUnique({
      where: { id: idResult.id },
      select: {
        id: true,
        _count: {
          select: {
            transactionItems: true,
          },
        },
      },
    });

    if (!existing) {
      return notFoundProblem(
        `Product with ID '${idResult.id}' was not found.`,
        instance,
      );
    }

    if (existing._count.transactionItems > 0) {
      return conflictProblem(
        `Product with ID '${idResult.id}' cannot be deleted because it is referenced by ${existing._count.transactionItems} transaction item(s) (onDelete: Restrict).`,
        instance,
      );
    }

    await prisma.product.delete({
      where: { id: idResult.id },
    });

    revalidateTag("product", "max");

    return new Response(null, { status: 204 });
  } catch (error) {
    const code = getPrismaErrorCode(error);
    if (code === "P2025") {
      return notFoundProblem(
        `Product with ID '${idResult.id}' was not found.`,
        instance,
      );
    }
    if (code === "P2003") {
      return conflictProblem(
        `Product with ID '${idResult.id}' cannot be deleted because it is still referenced by existing transaction records.`,
        instance,
      );
    }

    console.error("DELETE /api/v1/products/[id] failed:", error);
    return internalErrorProblem(instance);
  }
}
