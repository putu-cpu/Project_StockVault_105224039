import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/dal", () => ({
  ambilSesi: vi.fn(),
}));

import { ambilSesi, type SesiPengguna } from "@/lib/dal";
import { prisma } from "@/lib/prisma";
import { GET } from "@/src/app/api/v1/pengguna/route";

describe("GET /api/v1/pengguna (RBAC & DTO minimal against produk_test)", () => {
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
      where: { email: { in: ["dto@test.local"] } },
    });
    await prisma.user.create({
      data: {
        email: "dto@test.local",
        name: "Pengguna DTO",
        role: "BUYER",
        passwordHash: "secret-hash-must-not-leak",
      },
    });
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("mengembalikan 401 Problem Details bila belum terautentikasi", async () => {
    vi.mocked(ambilSesi).mockResolvedValue(null);
    const res = await GET(new NextRequest("http://localhost:3000/api/v1/pengguna"));
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 403 Problem Details bila peran adalah PENGGUNA", async () => {
    const sesiPengguna: SesiPengguna = {
      id: "user-biasa",
      peran: "PENGGUNA",
      name: "User Biasa",
      email: "biasa@test.local",
      roleAsli: "BUYER",
      supplierId: null,
      hotelId: null,
    };
    vi.mocked(ambilSesi).mockResolvedValue(sesiPengguna);

    const res = await GET(new NextRequest("http://localhost:3000/api/v1/pengguna"));
    expect(res.status).toBe(403);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });

  it("mengembalikan 200 dengan DTO minimal { id, name, email, role } bila peran adalah ADMIN", async () => {
    const sesiAdmin: SesiPengguna = {
      id: "admin-1",
      peran: "ADMIN",
      name: "Admin",
      email: "admin@test.local",
      roleAsli: "ADMIN",
      supplierId: null,
      hotelId: null,
    };
    vi.mocked(ambilSesi).mockResolvedValue(sesiAdmin);

    const res = await GET(new NextRequest("http://localhost:3000/api/v1/pengguna"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(Array.isArray(json.data)).toBe(true);
    const dtoUser = json.data.find((u: Record<string, unknown>) => u.email === "dto@test.local");
    expect(dtoUser).toBeDefined();
    expect(Object.keys(dtoUser).sort()).toEqual(["email", "id", "name", "role"]);
    expect(dtoUser.passwordHash).toBeUndefined();
  });
});
