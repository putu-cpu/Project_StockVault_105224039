import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/dal", () => ({
  ambilSesi: vi.fn(),
}));

import { ambilSesi } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { GET } from "@/src/app/api/v1/products/[id]/transaction-items/route";
import { A, ADMIN, buatDataUji } from "../datauji";

function makeCtx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe("GET /api/v1/products/[id]/transaction-items", () => {
  let itemAId = "";

  beforeEach(async () => {
    const { itemA } = await buatDataUji();
    itemAId = itemA.id;
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("mengembalikan 401 Problem Details bila tidak ada sesi", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);

    const req = new NextRequest(
      `http://localhost:3000/api/v1/products/${itemAId}/transaction-items`,
    );
    const res = await GET(req, makeCtx(itemAId));

    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 403 Problem Details bila diakses oleh PENGGUNA non-admin", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(A);

    const req = new NextRequest(
      `http://localhost:3000/api/v1/products/${itemAId}/transaction-items`,
    );
    const res = await GET(req, makeCtx(itemAId));

    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 400 Problem Details bila ID produk bukan CUID (ADMIN)", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(ADMIN);

    const req = new NextRequest(
      "http://localhost:3000/api/v1/products/bukan-cuid/transaction-items",
    );
    const res = await GET(req, makeCtx("bukan-cuid"));

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 404 Problem Details bila produk tidak ditemukan (ADMIN)", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(ADMIN);
    const missingId = "cm00000000000000000000099";

    const req = new NextRequest(
      `http://localhost:3000/api/v1/products/${missingId}/transaction-items`,
    );
    const res = await GET(req, makeCtx(missingId));

    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 200 beserta meta kosong untuk produk valid tanpa transaksi (ADMIN)", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(ADMIN);

    const req = new NextRequest(
      `http://localhost:3000/api/v1/products/${itemAId}/transaction-items`,
    );
    const res = await GET(req, makeCtx(itemAId));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual([]);
    expect(json.meta).toEqual({ productId: itemAId, total: 0 });
  });
});
