"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { ambilSesi } from "../../../lib/dal";
import { boleh } from "../../../lib/otorisasi";
import { prisma } from "../../../lib/prisma";
import { productSchema } from "../../../lib/validations";
import { getSessionUser } from "../../lib/session";
import { isAuthorized } from "../../lib/access-control";
import type { Item } from "../../types";

type CatalogFieldErrors = Partial<Record<"name" | "category" | "packageSize" | "price", string[]>>;

export type CatalogActionResult =
  | { success: true; product?: Item }
  | { success: false; message: string; fieldErrors?: CatalogFieldErrors };

type CatalogActor = {
  supplierId: string;
  pemilikId?: string;
};

async function getCatalogActor(): Promise<CatalogActor | CatalogActionResult> {
  const sesi = await ambilSesi();
  const isAdmin =
    boleh(sesi, "item:buat") &&
    boleh(sesi, "item:ubah") &&
    boleh(sesi, "item:hapus");

  let legacyUser = undefined;
  if (!isAdmin) {
    legacyUser = await getSessionUser();
    if (!isAuthorized(legacyUser, "catalog:write")) {
      return {
        success: false,
        message: "Only an authenticated admin or supplier can manage the master catalog.",
      };
    }
  }

  if (isAdmin && sesi?.supplierId) {
    return { supplierId: sesi.supplierId, pemilikId: sesi.id };
  }

  const supplier = await prisma.supplier.findUnique({
    where: { slug: "alam-zempol" },
    select: { id: true },
  });
  if (!supplier) {
    return { success: false, message: "CV. Alam Zempol is not configured in the database. Run the Prisma seed first." };
  }

  return {
    supplierId: supplier.id,
    pemilikId: isAdmin && sesi ? sesi.id : undefined,
  };
}

function isActionError(value: CatalogActor | CatalogActionResult): value is CatalogActionResult {
  return "success" in value;
}

function parseProduct(input: unknown) {
  const result = productSchema.safeParse(input);
  if (!result.success) {
    return {
      success: false as const,
      message: "Please correct the highlighted product details.",
      fieldErrors: result.error.flatten().fieldErrors,
    };
  }
  return { success: true as const, data: result.data };
}

function toItem(product: {
  id: string;
  name: string;
  category: string;
  size: string;
  unitPrice: number;
}): Item {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    size: product.size,
    unitPrice: product.unitPrice,
  };
}

export async function listProducts(): Promise<Item[]> {
  const supplier = await prisma.supplier.findUnique({
    where: { slug: "alam-zempol" },
    select: { id: true },
  });
  if (!supplier) return [];

  const products = await prisma.product.findMany({
    where: { supplierId: supplier.id, isActive: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, category: true, size: true, unitPrice: true },
  });

  return products.map(toItem);
}

export async function createProduct(input: unknown): Promise<CatalogActionResult> {
  const parsed = parseProduct(input);
  if (!parsed.success) return parsed;

  const actor = await getCatalogActor();
  if (isActionError(actor)) return actor;

  try {
    const product = await prisma.product.create({
      data: {
        supplierId: actor.supplierId,
        ...(actor.pemilikId ? { pemilikId: actor.pemilikId } : {}),
        sku: `manual-${randomUUID()}`,
        name: parsed.data.name,
        category: parsed.data.category,
        size: parsed.data.packageSize,
        unitPrice: parsed.data.price,
      },
      select: { id: true, name: true, category: true, size: true, unitPrice: true },
    });
    revalidateTag("product", "max");
    revalidatePath("/");
    revalidatePath("/katalog");
    return { success: true, product: toItem(product) };
  } catch (error) {
    console.error("Could not create master catalog product.", error);
    return { success: false, message: "The product could not be saved. Check the database connection and try again." };
  }
}

export async function updateProduct(id: string, input: unknown): Promise<CatalogActionResult> {
  const parsed = parseProduct(input);
  if (!parsed.success) return parsed;

  const actor = await getCatalogActor();
  if (isActionError(actor)) return actor;

  try {
    const product = await prisma.product.update({
      where: { id, supplierId: actor.supplierId, isActive: true },
      data: {
        name: parsed.data.name,
        category: parsed.data.category,
        size: parsed.data.packageSize,
        unitPrice: parsed.data.price,
      },
      select: { id: true, name: true, category: true, size: true, unitPrice: true },
    });
    revalidateTag("product", "max");
    revalidatePath("/");
    revalidatePath("/katalog");
    return { success: true, product: toItem(product) };
  } catch (error) {
    console.error("Could not update master catalog product.", error);
    return { success: false, message: "The product could not be updated. It may have been removed; refresh and try again." };
  }
}

export async function deleteProduct(id: string): Promise<CatalogActionResult> {
  const actor = await getCatalogActor();
  if (isActionError(actor)) return actor;

  try {
    const product = await prisma.product.findFirst({
      where: { id, supplierId: actor.supplierId, isActive: true },
      select: { id: true },
    });
    if (!product) {
      return { success: false, message: "This product is no longer available in the supplier catalog." };
    }

    const transactionItemCount = await prisma.transactionItem.count({
      where: { productId: product.id },
    });
    if (transactionItemCount > 0) {
      return {
        success: false,
        message: "This product is part of an order history and cannot be permanently deleted. Historical order records must remain intact.",
      };
    }

    await prisma.product.delete({ where: { id: product.id } });
    revalidateTag("product", "max");
    revalidatePath("/");
    revalidatePath("/katalog");
    return { success: true };
  } catch (error) {
    console.error("Could not delete master catalog product.", error);
    return { success: false, message: "The product could not be deleted. Refresh the catalog and try again." };
  }
}
