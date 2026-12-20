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
import { GET, POST } from "@/src/app/api/v1/products/route";
import { A, ADMIN } from "../datauji";

describe("/api/v1/products (integration against produk_test)", () => {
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
        sku: "test-soap-100",
        name: "Synthetic Test Soap 100g",
        category: "SOAP",
        size: "100g",
        unitPrice: 42000,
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

  it("GET mengembalikan 200 dengan satu data produk dan metadata pagination", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products");
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(json.data).toHaveLength(1);
    expect(json.data[0].id).toBe(seededId);
    expect(json.data[0].name).toBe("Synthetic Test Soap 100g");
    expect(json.meta).toEqual({
      halaman: 1,
      batas: 10,
      total: 1,
      totalHalaman: 1,
    });
  });

  it("GET dengan batas melebihi 50 mengembalikan 400 Problem Details", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products?batas=500");
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(400);
    expect(Array.isArray(json.errors)).toBe(true);
  });

  it("POST tanpa sesi mengembalikan 401 Unauthorized tanpa revalidateTag", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);
    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Unauthorized Soap",
        category: "SOAP",
        size: "100g",
        unitPrice: 25000,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("POST oleh PENGGUNA non-admin mengembalikan 403 Forbidden tanpa revalidateTag", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(A);
    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Forbidden Soap",
        category: "SOAP",
        size: "100g",
        unitPrice: 25000,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("POST valid mengembalikan 201, header Location sesuai pola, dan memanggil revalidateTag", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Lavender Bath Salt 250g",
        category: "BODY CARE",
        size: "250g",
        unitPrice: 68000,
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toMatch(/^\/api\/v1\/products\/[cC][0-9a-z]{6,}$/);
    expect(res.headers.get("location")).toBe(`/api/v1/products/${json.data.id}`);
    expect(json.data.name).toBe("Lavender Bath Salt 250g");
    expect(json.data.category).toBe("BODY CARE");
    expect(json.data.unitPrice).toBe(68000);
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");
  });

  it.each([
    {
      kasus: "JSON rusak",
      body: '{"name": ',
      expectedStatus: 400,
    },
    {
      kasus: "field wajib kosong",
      body: JSON.stringify({
        name: "",
        category: "SOAP",
        size: "",
        unitPrice: 0,
      }),
      expectedStatus: 422,
    },
    {
      kasus: "nilai kategori di luar pilihan enum",
      body: JSON.stringify({
        name: "Sabun Aroma Uji",
        category: "INVALID_CATEGORY",
        size: "100g",
        unitPrice: 25000,
      }),
      expectedStatus: 422,
    },
  ])("POST gagal ($kasus) mengembalikan $expectedStatus application/problem+json tanpa revalidateTag", async ({ body, expectedStatus }) => {
    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(expectedStatus);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(expectedStatus);
    expect(revalidateTag).not.toHaveBeenCalled();
  });

  it("POST dengan SKU duplikat mengembalikan 409 Conflict tanpa revalidateTag", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        sku: "test-soap-100",
        name: "Duplikat Sabun",
        category: "SOAP",
        size: "100g",
        unitPrice: 45000,
      }),
    });

    const res = await POST(req);
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json.status).toBe(409);
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
