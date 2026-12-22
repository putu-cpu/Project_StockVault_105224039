import "server-only";

import { randomUUID } from "node:crypto";
import type { Prisma } from "@/src/generated/prisma/client";
import { productSelect } from "@/lib/api/products";
import { boleh, cakupanItem, type Pengguna } from "@/lib/otorisasi";
import { prisma } from "@/lib/prisma";

const itemSelect = {
  ...productSelect,
  pemilikId: true,
} satisfies Prisma.ProductSelect;

export type ItemMilik = Prisma.ProductGetPayload<{ select: typeof itemSelect }>;

export type BuatItemInput = {
  name: string;
  category: string;
  size: string;
  unitPrice: number;
  sku?: string;
  supplierId?: string;
  isActive?: boolean;
};

async function resolveSupplierId(preferredSupplierId?: string): Promise<string> {
  if (preferredSupplierId) {
    return preferredSupplierId;
  }

  const existing = await prisma.supplier.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  if (existing) {
    return existing.id;
  }

  const created = await prisma.supplier.create({
    data: {
      slug: "alam-zempol",
      name: "CV. Alam Zempol",
      legalName: "CV. Alam Zempol",
    },
    select: { id: true },
  });

  return created.id;
}

export async function daftarItemMilik(p: Pengguna): Promise<ItemMilik[]> {
  return prisma.product.findMany({
    where: cakupanItem(p),
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: itemSelect,
  });
}

export async function cariItemPublik(q: string): Promise<ItemMilik[]> {
  return prisma.product.findMany({
    where: {
      isActive: true,
      ...(q
        ? {
            name: {
              contains: q,
              mode: "insensitive",
            },
          }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 50,
    select: itemSelect,
  });
}

export async function hapusItemMilik(
  p: Pengguna,
  id: string,
): Promise<{ count: number }> {
  if (!boleh(p, "item:hapus")) {
    throw new Error("Akses ditolak: hanya admin yang dapat menghapus item.");
  }

  return prisma.product.deleteMany({
    where: {
      id,
      ...cakupanItem(p),
    },
  });
}

export async function buatItemMilik(
  p: Pengguna,
  data: BuatItemInput,
): Promise<ItemMilik> {
  if (!boleh(p, "item:buat")) {
    throw new Error("Akses ditolak: tidak memiliki izin membuat item.");
  }

  const supplierId = await resolveSupplierId(data.supplierId);
  const sku = data.sku?.trim() || `item-${randomUUID().slice(0, 8)}`;

  return prisma.product.create({
    data: {
      supplierId,
      pemilikId: p.id,
      sku,
      name: data.name.trim(),
      category: data.category,
      size: data.size.trim(),
      unitPrice: data.unitPrice,
      isActive: data.isActive ?? true,
    },
    select: itemSelect,
  });
}
