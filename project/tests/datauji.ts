import type { SesiPengguna } from "@/lib/dal";
import { prisma } from "@/lib/prisma";

export const A: SesiPengguna = {
  id: "cm000000000000000000000a1",
  peran: "PENGGUNA",
  name: "Pengguna Uji A",
  email: "a@contoh.test",
  roleAsli: "BUYER",
  supplierId: null,
  hotelId: null,
};

export const B: SesiPengguna = {
  id: "cm000000000000000000000b2",
  peran: "PENGGUNA",
  name: "Pengguna Uji B",
  email: "b@contoh.test",
  roleAsli: "BUYER",
  supplierId: null,
  hotelId: null,
};

export const ADMIN: SesiPengguna = {
  id: "cm00000000000000000admin3",
  peran: "ADMIN",
  name: "Admin Uji",
  email: "admin@contoh.test",
  roleAsli: "ADMIN",
  supplierId: null,
  hotelId: null,
};

export async function buatDataUji() {
  const dbUrl = process.env.DATABASE_URL ?? "";
  if (!dbUrl.includes("produk_test")) {
    throw new Error(
      `Menolak menjalankan buatDataUji() di luar basis data uji: ${dbUrl}`,
    );
  }

  await prisma.transactionItem.deleteMany();
  await prisma.product.deleteMany();
  await prisma.user.deleteMany({
    where: {
      OR: [
        { id: { in: [A.id, B.id, ADMIN.id] } },
        { email: { in: [A.email, B.email, ADMIN.email] } },
      ],
    },
  });

  const supplier = await prisma.supplier.upsert({
    where: { slug: "alam-zempol" },
    update: {},
    create: {
      slug: "alam-zempol",
      name: "CV. Alam Zempol",
    },
  });

  await prisma.user.createMany({
    data: [
      { id: A.id, email: A.email, name: A.name, role: A.roleAsli },
      { id: B.id, email: B.email, name: B.name, role: B.roleAsli },
      { id: ADMIN.id, email: ADMIN.email, name: ADMIN.name, role: ADMIN.roleAsli },
    ],
  });

  const itemA = await prisma.product.create({
    data: {
      supplierId: supplier.id,
      pemilikId: A.id,
      sku: "uji-item-a-001",
      name: "Produk Uji Milik A",
      category: "SOAP",
      size: "100g",
      unitPrice: 40_000,
      isActive: true,
    },
  });

  return { supplier, itemA };
}
