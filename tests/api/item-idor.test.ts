import { beforeEach, describe, expect, it, vi } from "vitest";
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
vi.mock("@/lib/log", () => ({
  catatKejadian: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

import { ambilSesi, type SesiPengguna } from "@/lib/dal";
import { catatKejadian } from "@/lib/log";
import { prisma } from "@/lib/prisma";
import { PATCH } from "@/src/app/api/v1/items/[id]/route";

const ITEM_ANI_ID = "cmxxhjjjy0000lciyxalytzgu";

function buatKonteks(id: string) {
  return { params: Promise.resolve({ id }) };
}

function buatRequest(id: string, body: unknown) {
  return new NextRequest(`http://localhost:3000/api/v1/items/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/v1/items/[id] — mitigasi IDOR & cakupan ADMIN", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("tanpa sesi menghasilkan 401 dan tidak memanggil updateMany", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);

    const res = await PATCH(
      buatRequest(ITEM_ANI_ID, { name: "Judul Baru" }),
      buatKonteks(ITEM_ANI_ID),
    );

    expect(res.status).toBe(401);
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });

  it("ID atau body tidak valid (field ekstra) menghasilkan 422", async () => {
    const sesiBudi: SesiPengguna = {
      id: "u-budi",
      peran: "PENGGUNA",
      name: "Budi",
      email: "budi@contoh.test",
      roleAsli: "BUYER",
      supplierId: null,
      hotelId: null,
    };
    vi.mocked(ambilSesi).mockResolvedValue(sesiBudi);

    const resIdSalah = await PATCH(
      buatRequest("bukan-cuid", { name: "Judul Baru" }),
      buatKonteks("bukan-cuid"),
    );
    expect(resIdSalah.status).toBe(422);

    const resFieldEkstra = await PATCH(
      buatRequest(ITEM_ANI_ID, { name: "Judul Baru", pemilikId: "u-budi" }),
      buatKonteks(ITEM_ANI_ID),
    );
    expect(resFieldEkstra.status).toBe(422);
    expect(prisma.product.updateMany).not.toHaveBeenCalled();
  });

  it("pengguna biasa (PENGGUNA Budi) mengubah item milik Ani menghasilkan 404 dengan filter pemilikId", async () => {
    const sesiBudi: SesiPengguna = {
      id: "u-budi",
      peran: "PENGGUNA",
      name: "Budi",
      email: "budi@contoh.test",
      roleAsli: "BUYER",
      supplierId: null,
      hotelId: null,
    };
    vi.mocked(ambilSesi).mockResolvedValue(sesiBudi);
    vi.mocked(prisma.product.updateMany).mockResolvedValue({ count: 0 });

    const res = await PATCH(
      buatRequest(ITEM_ANI_ID, { name: "Judul Diubah Budi" }),
      buatKonteks(ITEM_ANI_ID),
    );

    expect(res.status).toBe(404);
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: {
        id: ITEM_ANI_ID,
        pemilikId: "u-budi",
      },
      data: { name: "Judul Diubah Budi" },
    });
    expect(catatKejadian).toHaveBeenCalledWith("akses_ditolak", {
      userId: "u-budi",
      itemId: ITEM_ANI_ID,
      rute: "PATCH /api/v1/items/[id]",
    });
  });

  it("pengguna ADMIN mengubah item milik Ani berhasil (200) tanpa pembatasan pemilikId", async () => {
    const sesiAdmin: SesiPengguna = {
      id: "u-admin",
      peran: "ADMIN",
      name: "Admin",
      email: "admin@contoh.test",
      roleAsli: "ADMIN",
      supplierId: null,
      hotelId: null,
    };
    vi.mocked(ambilSesi).mockResolvedValue(sesiAdmin);
    vi.mocked(prisma.product.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.product.findFirst).mockResolvedValue({
      id: ITEM_ANI_ID,
      supplierId: "sup-1",
      sku: "ani-item-aktif",
      name: "Judul Diubah Admin",
      category: "SOAP",
      size: "100g",
      unitPrice: 25000,
      isActive: true,
      createdAt: new Date("2026-12-21T00:00:00.000Z"),
      updatedAt: new Date("2026-12-21T00:00:00.000Z"),
      pemilikId: "u-ani",
    } as never);

    const res = await PATCH(
      buatRequest(ITEM_ANI_ID, { name: "Judul Diubah Admin" }),
      buatKonteks(ITEM_ANI_ID),
    );

    expect(res.status).toBe(200);
    expect(prisma.product.updateMany).toHaveBeenCalledWith({
      where: {
        id: ITEM_ANI_ID,
      },
      data: { name: "Judul Diubah Admin" },
    });
    const arg = vi.mocked(prisma.product.updateMany).mock.calls[0]?.[0];
    expect(arg?.where).not.toHaveProperty("pemilikId");
    expect(catatKejadian).not.toHaveBeenCalled();
  });
});
