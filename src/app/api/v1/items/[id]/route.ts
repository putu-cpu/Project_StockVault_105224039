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
import { catatKejadian } from "@/lib/log";
import { boleh, cakupanItem } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";
import { cuidIdSchema, productCategories } from "@/lib/validations";
import { z } from "zod";

const skemaUbahItem = z
  .strictObject({
    sku: z
      .string()
      .trim()
      .min(1, "SKU must not be empty.")
      .max(64, "SKU must be 64 characters or less.")
      .optional(),
    name: z
      .string()
      .trim()
      .min(3, "Product name must be at least 3 characters.")
      .max(120, "Product name must be 120 characters or less.")
      .optional(),
    category: z
      .enum(productCategories, { error: "Select a valid product category." })
      .optional(),
    size: z
      .string()
      .trim()
      .min(1, "Package size is required.")
      .max(40, "Package size must be 40 characters or less.")
      .optional(),
    unitPrice: z
      .number({ error: "Unit price must be a whole number of rupiah." })
      .int("Price must be a whole number of rupiah.")
      .positive("Price must be greater than zero.")
      .max(2_147_483_647, "Price exceeds the supported maximum.")
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided.",
  });

type ItemRouteContext = {
  params: Promise<{ id: string }>;
};

const itemSelect = {
  ...productSelect,
  pemilikId: true,
} as const;

export async function GET(request: NextRequest, context: ItemRouteContext) {
  const instance = getRequestPathname(request);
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

  const { id: rawId } = await context.params;
  const id = cuidIdSchema.safeParse(rawId);
  if (!id.success) {
    return validationProblem(id.error, instance);
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const data = skemaUbahItem.safeParse(bodyResult.data);
  if (!data.success) {
    return validationProblem(data.error, instance);
  }

  const cakupan = p.peran === "ADMIN" ? {} : { pemilikId: p.id };

  try {
    const hasil = await prisma.product.updateMany({
      where: {
        id: id.data,
        ...cakupan,
      },
      data: data.data,
    });

    if (hasil.count === 0) {
      catatKejadian("akses_ditolak", {
        userId: p.id,
        itemId: id.data,
        rute: "PATCH /api/v1/items/[id]",
      });
      return problem(404, "Not Found", "Item tidak ditemukan.", instance);
    }

    const item = await prisma.product.findFirst({
      where: {
        id: id.data,
        ...cakupan,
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
