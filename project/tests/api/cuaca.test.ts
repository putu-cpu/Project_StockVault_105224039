import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/eksternal/cuaca", () => ({
  ambilCuaca: vi.fn(),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: vi.fn().mockResolvedValue(undefined),
  };
});

import { ambilCuaca } from "@/lib/eksternal/cuaca";
import { GET } from "@/src/app/api/v1/cuaca/route";

const mockedAmbilCuaca = vi.mocked(ambilCuaca);

describe("GET /api/v1/cuaca", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("mengembalikan 200 dengan Cache-Control: no-store dan body sesuai data tiruan", async () => {
    const mockCuaca = { suhuC: 31.2, waktu: "2026-10-16T15:30" };
    mockedAmbilCuaca.mockResolvedValue(mockCuaca);

    const req = new NextRequest("http://localhost:3000/api/v1/cuaca");
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(json).toEqual(mockCuaca);
  });

  it("mengembalikan 503 Problem Details saat ambilCuaca mengembalikan null", async () => {
    mockedAmbilCuaca.mockResolvedValue(null);

    const req = new NextRequest("http://localhost:3000/api/v1/cuaca");
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(503);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(json).toMatchObject({
      title: "Service Unavailable",
      status: 503,
      detail: "Layanan cuaca belum dapat dihubungi. Coba lagi beberapa saat.",
    });
  });
});
