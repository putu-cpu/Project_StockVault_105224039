import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidateTag } from "next/cache";
import { NextRequest } from "next/server";
import { ambilSesi } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { GET as listProducts, POST as createProduct } from "./route";
import {
  DELETE as deleteProduct,
  GET as getProduct,
  PATCH as patchProduct,
} from "./[id]/route";
import { GET as getProductTransactionItems } from "./[id]/transaction-items/route";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/dal", () => ({
  ambilSesi: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn(),
    product: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    supplier: {
      findUnique: vi.fn(),
    },
  },
}));

const mockedPrisma = vi.mocked(prisma, true);

const SAMPLE_ID = "cm1234567890abcdefghijklm";
const SUPPLIER_ID = "cm9876543210abcdefghijklm";

const sampleProduct = {
  id: SAMPLE_ID,
  supplierId: SUPPLIER_ID,
  sku: "soap-natural-100",
  name: "Natural Soap 100g",
  category: "SOAP",
  size: "100g",
  unitPrice: 42000,
  isActive: true,
  createdAt: new Date("2026-11-01T00:00:00.000Z"),
  updatedAt: new Date("2026-11-01T00:00:00.000Z"),
};

describe("/api/v1/products REST handlers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ambilSesi).mockResolvedValue({
      id: "cm000000000000000000admin",
      peran: "ADMIN",
      name: "Admin",
      email: "admin@test.local",
      roleAsli: "ADMIN",
      supplierId: null,
      hotelId: null,
    });
  });

  it("GET /products returns paginated data and meta", async () => {
    mockedPrisma.$transaction.mockResolvedValue([[sampleProduct], 1]);

    const req = new NextRequest("http://localhost:3000/api/v1/products?batas=2&halaman=1");
    const res = await listProducts(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.meta).toEqual({
      halaman: 1,
      batas: 2,
      total: 1,
      totalHalaman: 1,
    });
  });

  it("GET /products rejects batas > 50 with 400 Problem Details", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/products?batas=500");
    const res = await listProducts(req);
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(json.status).toBe(400);
  });

  it("POST /products returns 201 and Location header on valid body", async () => {
    mockedPrisma.supplier.findUnique.mockResolvedValue({ id: SUPPLIER_ID } as never);
    mockedPrisma.product.create.mockResolvedValue(sampleProduct as never);

    const req = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Natural Soap 100g",
        category: "SOAP",
        size: "100g",
        unitPrice: 42000,
      }),
    });

    const res = await createProduct(req);
    expect(res.status).toBe(201);
    expect(res.headers.get("location")).toBe(`/api/v1/products/${SAMPLE_ID}`);
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");
  });

  it("POST /products returns 400 on malformed JSON and 422 on invalid fields", async () => {
    const badJsonReq = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"name": ',
    });
    const badJsonRes = await createProduct(badJsonReq);
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("content-type")).toBe("application/problem+json");

    const invalidReq = new NextRequest("http://localhost:3000/api/v1/products", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Ab",
        category: "INVALID",
        size: "",
        unitPrice: 0,
      }),
    });
    const invalidRes = await createProduct(invalidReq);
    expect(invalidRes.status).toBe(422);
    expect(invalidRes.headers.get("content-type")).toBe("application/problem+json");
  });

  it("GET /products/[id] validates CUID (400) and missing record (404)", async () => {
    const badIdRes = await getProduct(
      new NextRequest("http://localhost:3000/api/v1/products/abc"),
      { params: Promise.resolve({ id: "abc" }) },
    );
    expect(badIdRes.status).toBe(400);

    mockedPrisma.product.findUnique.mockResolvedValue(null);
    const missingRes = await getProduct(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}`),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(missingRes.status).toBe(404);
  });

  it("PATCH /products/[id] rejects empty {} with 422 and maps P2025 to 404", async () => {
    const emptyRes = await patchProduct(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(emptyRes.status).toBe(422);

    mockedPrisma.product.update.mockRejectedValue({ code: "P2025" });
    const notFoundRes = await patchProduct(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ unitPrice: 50000 }),
      }),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("DELETE /products/[id] returns 204 without relations and 409 with relations", async () => {
    mockedPrisma.product.findUnique.mockResolvedValue({
      id: SAMPLE_ID,
      _count: { transactionItems: 0 },
    } as never);
    mockedPrisma.product.delete.mockResolvedValue(sampleProduct as never);

    const okRes = await deleteProduct(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(okRes.status).toBe(204);
    expect(await okRes.text()).toBe("");
    expect(revalidateTag).toHaveBeenCalledWith("product", "max");

    mockedPrisma.product.findUnique.mockResolvedValue({
      id: SAMPLE_ID,
      _count: { transactionItems: 2 },
    } as never);
    const conflictRes = await deleteProduct(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(conflictRes.status).toBe(409);
  });

  it("GET /products/[id]/transaction-items enforces 401/403 and returns related items for ADMIN", async () => {
    vi.mocked(ambilSesi).mockResolvedValueOnce(null);
    const unauthRes = await getProductTransactionItems(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}/transaction-items`),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get("content-type")).toBe("application/problem+json");

    vi.mocked(ambilSesi).mockResolvedValueOnce({
      id: "cm000000000000000000buyer",
      peran: "PENGGUNA",
      name: "Buyer",
      email: "buyer@test.local",
      roleAsli: "BUYER",
      supplierId: null,
      hotelId: null,
    });
    const forbiddenRes = await getProductTransactionItems(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}/transaction-items`),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.headers.get("content-type")).toBe("application/problem+json");

    mockedPrisma.product.findUnique.mockResolvedValue({
      id: SAMPLE_ID,
      transactionItems: [{ id: "cm11111111111111111111111", quantitySent: 20 }],
    } as never);

    const res = await getProductTransactionItems(
      new NextRequest(`http://localhost:3000/api/v1/products/${SAMPLE_ID}/transaction-items`),
      { params: Promise.resolve({ id: SAMPLE_ID }) },
    );
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.meta).toEqual({ productId: SAMPLE_ID, total: 1 });
  });
});
