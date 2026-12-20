import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  cacheLife: vi.fn(),
  cacheTag: vi.fn(),
}));
vi.mock("@/lib/dal", () => ({
  ambilSesi: vi.fn(),
}));

import { ambilSesi } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { DELETE } from "@/src/app/api/v1/items/[id]/route";
import { GET } from "@/src/app/api/v1/pengguna/route";
import { A, ADMIN, B, buatDataUji } from "../datauji";

describe("Matriks akses API (DELETE /api/v1/items/[id] & GET /api/v1/pengguna)", () => {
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
    { nama: "tanpa sesi", sesi: null, statusHarapan: 401 },
    { nama: "pengguna lain B (PENGGUNA)", sesi: B, statusHarapan: 403 },
    { nama: "pemilik A (PENGGUNA)", sesi: A, statusHarapan: 403 },
    { nama: "ADMIN", sesi: ADMIN, statusHarapan: 204 },
  ])(
    "DELETE /api/v1/items/[id] untuk $nama mengembalikan $statusHarapan",
    async ({ sesi, statusHarapan }) => {
      vi.mocked(ambilSesi).mockResolvedValue(sesi);

      const req = new NextRequest(
        `http://localhost:3000/api/v1/items/${itemAId}`,
        { method: "DELETE" },
      );
      const res = await DELETE(req, {
        params: Promise.resolve({ id: itemAId }),
      });

      expect(res.status).toBe(statusHarapan);
    },
  );

  it.each([
    { nama: "tanpa sesi", sesi: null, statusHarapan: 401 },
    { nama: "PENGGUNA A", sesi: A, statusHarapan: 403 },
    { nama: "ADMIN", sesi: ADMIN, statusHarapan: 200 },
  ])(
    "GET /api/v1/pengguna untuk $nama mengembalikan $statusHarapan",
    async ({ sesi, statusHarapan }) => {
      vi.mocked(ambilSesi).mockResolvedValue(sesi);

      const req = new NextRequest("http://localhost:3000/api/v1/pengguna");
      const res = await GET(req);

      expect(res.status).toBe(statusHarapan);
    },
  );
});
