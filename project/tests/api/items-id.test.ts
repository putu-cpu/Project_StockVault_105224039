import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

import { revalidateTag } from "next/cache";
import { ambilSesi, type SesiPengguna } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { DELETE, GET, PATCH } from "@/src/app/api/v1/items/[id]/route";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("/api/v1/items/[id] (auth & ownership integration against produk_test)", () => {
  let userAId = "";
  let userBId = "";
  let itemAId = "";

  const sesiA = (): SesiPengguna => ({
    id: userAId,
    peran: "PENGGUNA",
    name: "User A",
    email: "a@test.local",
    roleAsli: "BUYER",
    supplierId: null,
    hotelId: null,
  });

  const sesiB = (): SesiPengguna => ({
    id: userBId,
    peran: "PENGGUNA",
    name: "User B",
    email: "b@test.local",
    roleAsli: "BUYER",
    supplierId: null,
    hotelId: null,
  });

  const sesiAdmin = (): SesiPengguna => ({
    id: "cm000000000000000000admin",
    peran: "ADMIN",
    name: "Admin",
    email: "admin@test.local",
    roleAsli: "ADMIN",
    supplierId: null,
    hotelId: null,
  });

  beforeAll(() => {
    const dbUrl = process.env.DATABASE_URL ?? "";
    if (!dbUrl.includes("produk_test")) {
      throw new Error(`Refusing to run DB tests against non-test database: ${dbUrl}`);
    }
  });

  beforeEach(async () => {
    await prisma.transactionItem.deleteMany();
    await prisma.product.deleteMany();
    await prisma.user.deleteMany({
      where: { email: { in: ["a@test.local", "b@test.local"] } },
    });

    const supplier = await prisma.supplier.upsert({
      where: { slug: "alam-zempol" },
      update: {},
      create: { slug: "alam-zempol", name: "CV. Alam Zempol" },
    });

    const userA = await prisma.user.create({
      data: { email: "a@test.local", name: "User A", role: "BUYER" },
    });
    const userB = await prisma.user.create({
      data: { email: "b@test.local", name: "User B", role: "BUYER" },
    });
    userAId = userA.id;
    userBId = userB.id;

    const itemA = await prisma.product.create({
      data: {
        supplierId: supplier.id,
        pemilikId: userA.id,
        sku: "item-a-001",
        name: "Item Milik A",
        category: "SOAP",
        size: "100g",
        unitPrice: 30000,
      },
    });
    itemAId = itemA.id;
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("mengembalikan 401 Problem Details bila tidak ada sesi", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);
    const req = new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
      method: "DELETE",
    });
    const res = await DELETE(req, makeCtx(itemAId));
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 400 Problem Details bila format ID bukan CUID (ADMIN)", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(sesiAdmin());
    const req = new NextRequest("http://localhost:3000/api/v1/items/id-tidak-sah", {
      method: "DELETE",
    });
    const res = await DELETE(req, makeCtx("id-tidak-sah"));
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 404 saat B membaca item A, dan 403 saat PENGGUNA mencoba PATCH/DELETE", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(sesiB());

    const getResB = await GET(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`),
      makeCtx(itemAId),
    );
    expect(getResB.status).toBe(404);

    const patchResB = await PATCH(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 99000 }),
      }),
      makeCtx(itemAId),
    );
    expect(patchResB.status).toBe(403);

    const delResB = await DELETE(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "DELETE",
      }),
      makeCtx(itemAId),
    );
    expect(delResB.status).toBe(403);
    expect(delResB.headers.get("content-type")).toContain("application/problem+json");

    vi.mocked(ambilSesi).mockResolvedValue(sesiA());

    const getResA = await GET(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`),
      makeCtx(itemAId),
    );
    expect(getResA.status).toBe(200);

    const patchResA = await PATCH(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 45000 }),
      }),
      makeCtx(itemAId),
    );
    expect(patchResA.status).toBe(403);

    const delResA = await DELETE(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "DELETE",
      }),
      makeCtx(itemAId),
    );
    expect(delResA.status).toBe(403);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("ADMIN dapat membaca, memperbarui (200), dan menghapus item (204)", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(sesiAdmin());

    const getRes = await GET(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`),
      makeCtx(itemAId),
    );
    expect(getRes.status).toBe(200);

    const patchRes = await PATCH(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 45000 }),
      }),
      makeCtx(itemAId),
    );
    expect(patchRes.status).toBe(200);

    const delRes = await DELETE(
      new NextRequest(`http://localhost:3000/api/v1/items/${itemAId}`, {
        method: "DELETE",
      }),
      makeCtx(itemAId),
    );
    expect(delRes.status).toBe(204);
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");
  });
});
