import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { productSelect } from "@/lib/api/products";

/**
 * Mengambil seluruh data Product dari basis data secara terurut berdasarkan ID
 * dengan cache tingkat komponen/data selama profil "hours" dan tag "product".
 */
export async function daftarProductPublik() {
  "use cache";
  cacheLife("hours");
  cacheTag("product");

  if (process.env.BUILD_SKIP_DB_PRERENDER === "1") {
    return {
      items: [],
      diambilPada: new Date().toISOString(),
    };
  }

  const items = await prisma.product.findMany({
    orderBy: { id: "asc" },
    select: productSelect,
  });

  return {
    items,
    diambilPada: new Date().toISOString(),
  };
}
