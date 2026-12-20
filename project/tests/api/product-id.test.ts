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
import { ambilSesi } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { DELETE, GET, PATCH } from "@/src/app/api/v1/products/[id]/route";
import { A, ADMIN } from "../datauji";

const MISSING_CUID = "cm00000000000000000000000";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("/api/v1/products/[id] (integration against produk_test)", () => {
  let seededId = "";

  beforeAll(() => {
    const dbUrl = process.env.DATABASE_URL ?? "";
    if (!dbUrl.includes("produk_test")) {
      throw new Error(`Refusing to run DB tests against non-test database: ${dbUrl}`);
    }
  });

  beforeEach(async () => {
    await prisma.transactionItem.deleteMany();
    await prisma.product.deleteMany();

    const supplier = await prisma.supplier.upsert({
      where: { slug: "alam-zempol" },
      update: {},
      create: {
        slug: "alam-zempol",
        name: "CV. Alam Zempol",
      },
    });

    const created = await prisma.product.create({
      data: {
        supplierId: supplier.id,
        sku: "test-body-250",
        name: "Synthetic Body Lotion 250ml",
        category: "BODY CARE",
        size: "250ml",
        unitPrice: 55000,
        isActive: true,
      },
    });

    seededId = created.id;
    vi.clearAllMocks();
    vi.mocked(ambilSesi).mockResolvedValue(ADMIN);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("GET mengembalikan 200 dengan detail produk yang sesuai", async () => {
    const req = new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`);
    const res = await GET(req, makeCtx(seededId));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(json.data.id).toBe(seededId);
    expect(json.data.name).toBe("Synthetic Body Lotion 250ml");
  });

  it("GET dengan ID CUID yang tidak ada mengembalikan 404 Problem Details", async () => {
    const req = new NextRequest(`http://localhost:3000/api/v1/products/${MISSING_CUID}`);
    const res = await GET(req, makeCtx(MISSING_CUID));
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(404);
  });

  it("GET dengan format ID bukan CUID mengembalikan 400 Problem Details", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products/bukan-cuid");
    const res = await GET(req, makeCtx("bukan-cuid"));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(400);
  });

  it("PATCH & DELETE tanpa sesi mengembalikan 401 dan oleh PENGGUNA non-admin mengembalikan 403", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);
    const unauthPatch = await PATCH(
      new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 72000 }),
      }),
      makeCtx(seededId),
    );
    expect(unauthPatch.status).toBe(401);

    const unauthDel = await DELETE(
      new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
        method: "DELETE",
      }),
      makeCtx(seededId),
    );
    expect(unauthDel.status).toBe(401);

    vi.mocked(ambilSesi).mockResolvedValue(A);
    const forbiddenPatch = await PATCH(
      new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 72000 }),
      }),
      makeCtx(seededId),
    );
    expect(forbiddenPatch.status).toBe(403);

    const forbiddenDel = await DELETE(
      new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
        method: "DELETE",
      }),
      makeCtx(seededId),
    );
    expect(forbiddenDel.status).toBe(403);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("PATCH valid mengembalikan 200, memperbarui field, dan memanggil revalidateTag", async () => {
    const req = new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ unitPrice: 72000 }),
    });
    const res = await PATCH(req, makeCtx(seededId));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.id).toBe(seededId);
    expect(json.data.unitPrice).toBe(72000);
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");
  });

  it("PATCH dengan body kosong {} mengembalikan 422 Problem Details tanpa revalidateTag", async () => {
    const req = new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const res = await PATCH(req, makeCtx(seededId));
    const json = await res.json();

    expect(res.status).toBe(422);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(422);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("DELETE produk tanpa relasi mengembalikan 204 lalu GET berikutnya mengembalikan 404", async () => {
    const delReq = new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`, {
      method: "DELETE",
    });
    const delRes = await DELETE(delReq, makeCtx(seededId));

    expect(delRes.status).toBe(204);
    expect(await delRes.text()).toBe("");
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");

    const getReq = new NextRequest(`http://localhost:3000/api/v1/products/${seededId}`);
    const getRes = await GET(getReq, makeCtx(seededId));
    expect(getRes.status).toBe(404);
    expect(getRes.headers.get("content-type")).toContain("application/problem+json");
  });

  it("DELETE dengan ID CUID yang tidak ada mengembalikan 404 Problem Details tanpa revalidateTag", async () => {
    const req = new NextRequest(`http://localhost:3000/api/v1/products/${MISSING_CUID}`, {
      method: "DELETE",
    });
    const res = await DELETE(req, makeCtx(MISSING_CUID));
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(404);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
