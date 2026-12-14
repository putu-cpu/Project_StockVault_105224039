import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/dal", () => ({
  ambilSesi: vi.fn(),
}));

import { ambilSesi } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { hapusItem } from "@/src/app/dasbor/actions";
import { A, B, buatDataUji } from "../datauji";

describe("Server Action hapusItem (proteksi sesi & anti-IDOR)", () => {
  let itemAId = "";

  beforeEach(async () => {
    const { itemA } = await buatDataUji();
    itemAId = itemA.id;
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it.each([
    {
      nama: "tanpa sesi",
      sesi: null,
      harusSukses: false,
      sisaBaris: 1,
    },
    {
      nama: "pengguna lain B (IDOR)",
      sesi: B,
      harusSukses: false,
      sisaBaris: 1,
    },
    {
      nama: "pemilik A",
      sesi: A,
      harusSukses: true,
      sisaBaris: 0,
    },
  ])(
    "hapusItem oleh $nama menghasilkan sukses=$harusSukses dan sisa baris=$sisaBaris",
    async ({ sesi, harusSukses, sisaBaris }) => {
      vi.mocked(ambilSesi).mockResolvedValue(sesi);

      const formData = new FormData();
      formData.set("id", itemAId);

      const hasil = await hapusItem({}, formData);

      if (harusSukses) {
        expect(hasil.success).toBe(true);
        expect(hasil.error).toBeUndefined();
      } else {
        expect(hasil.success).toBeUndefined();
        expect(hasil.error).toBeTruthy();
      }

      const jumlahSisa = await prisma.product.count({
        where: { id: itemAId },
      });
      expect(jumlahSisa).toBe(sisaBaris);
    },
  );
});
