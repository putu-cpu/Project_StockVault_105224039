"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { ambilSesi } from "@/lib/dal";
import { buatItemMilik, hapusItemMilik } from "@/lib/layanan/item";
import { boleh } from "@/lib/otorisasi";
import { cuidIdSchema, productCategories } from "@/lib/validations";

export type ItemActionState = {
  error?: string;
  success?: boolean;
};

const skemaBuatItem = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Nama item minimal 3 karakter.")
    .max(120, "Nama item maksimal 120 karakter."),
  category: z.enum(productCategories, {
    error: "Kategori produk tidak valid.",
  }),
  size: z
    .string()
    .trim()
    .min(1, "Ukuran wajib diisi.")
    .max(40, "Ukuran maksimal 40 karakter."),
  unitPrice: z.coerce
    .number({ error: "Harga harus berupa bilangan bulat." })
    .int("Harga harus berupa bilangan bulat.")
    .positive("Harga harus lebih dari 0.")
    .max(2_147_483_647, "Harga melebihi batas maksimum."),
});

export async function buatItem(
  _prevState: ItemActionState,
  formData: FormData,
): Promise<ItemActionState> {
  const p = await ambilSesi();
  if (!p) {
    return { error: "Autentikasi diperlukan. Silakan masuk terlebih dahulu." };
  }

  if (!boleh(p, "item:buat")) {
    return { error: "Hanya admin yang dapat menambah item." };
  }

  const parsed = skemaBuatItem.safeParse({
    name: formData.get("name"),
    category: formData.get("category"),
    size: formData.get("size"),
    unitPrice: formData.get("unitPrice"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Data item tidak valid.",
    };
  }

  await buatItemMilik(p, {
    ...parsed.data,
    supplierId: p.supplierId ?? undefined,
  });

  revalidatePath("/dasbor");
  revalidateTag("product", "max");
  return { success: true };
}

export async function hapusItem(
  _prevState: ItemActionState,
  formData: FormData,
): Promise<ItemActionState> {
  const p = await ambilSesi();
  if (!p) {
    return { error: "Autentikasi diperlukan. Silakan masuk terlebih dahulu." };
  }

  if (!boleh(p, "item:hapus")) {
    return { error: "Hanya admin yang dapat menghapus item." };
  }

  const parsedId = cuidIdSchema.safeParse(formData.get("id"));
  if (!parsedId.success) {
    return { error: "ID item tidak valid." };
  }

  const hasil = await hapusItemMilik(p, parsedId.data);
  if (hasil.count === 0) {
    return { error: "Item tidak ditemukan." };
  }

  revalidatePath("/dasbor");
  revalidateTag("product", "max");
  return { success: true };
}
