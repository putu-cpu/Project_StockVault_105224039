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
import { buatItem, hapusItem } from "@/src/app/dasbor/actions";
import { A, ADMIN, B, buatDataUji } from "../datauji";

describe("Server Action buatItem & hapusItem (hanya ADMIN)", () => {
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
      nama: "pengguna lain B (PENGGUNA)",
      sesi: B,
      harusSukses: false,
      sisaBaris: 1,
    },
    {
      nama: "pemilik A (PENGGUNA non-admin)",
      sesi: A,
      harusSukses: false,
      sisaBaris: 1,
    },
    {
      nama: "ADMIN",
      sesi: ADMIN,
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

  it.each([
    { nama: "tanpa sesi", sesi: null, harusSukses: false },
    { nama: "PENGGUNA A", sesi: A, harusSukses: false },
    { nama: "ADMIN", sesi: ADMIN, harusSukses: true },
  ])(
    "buatItem oleh $nama menghasilkan sukses=$harusSukses",
    async ({ sesi, harusSukses }) => {
      vi.mocked(ambilSesi).mockResolvedValue(sesi);

      const formData = new FormData();
      formData.set("name", "Sabun Uji Baru");
      formData.set("category", "SOAP");
      formData.set("size", "100g");
      formData.set("unitPrice", "25000");

      const jumlahSebelum = await prisma.product.count();
      const hasil = await buatItem({}, formData);
      const jumlahSesudah = await prisma.product.count();

      if (harusSukses) {
        expect(hasil.success).toBe(true);
        expect(jumlahSesudah).toBe(jumlahSebelum + 1);
      } else {
        expect(hasil.success).toBeUndefined();
        expect(hasil.error).toBeTruthy();
        expect(jumlahSesudah).toBe(jumlahSebelum);
      }
    },
  );
});
