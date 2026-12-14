import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ambilCuaca } from "@/lib/eksternal/cuaca";

function stubFetch(fn: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>) {
  const fetchMock = vi.fn(fn);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ambilCuaca (lib/eksternal/cuaca)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("(a) mengembalikan suhuC dan waktu saat respons valid serta mengirim query current=temperature_2m", async () => {
    const fetchMock = stubFetch(async () =>
      new Response(
        JSON.stringify({
          current: {
            time: "2026-10-16T15:30",
            temperature_2m: 31.2,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await ambilCuaca();

    expect(result).toEqual({
      suhuC: 31.2,
      waktu: "2026-10-16T15:30",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).toContain("current=temperature_2m");
  });

  it("(b) mengembalikan null saat layanan eksternal membalas status 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(async () => new Response(null, { status: 503 }));

    const result = await ambilCuaca();
    expect(result).toBeNull();
  });

  it("(c) mengembalikan null saat format respons berubah", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(async () =>
      new Response(JSON.stringify({ current: { temp: "panas" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const result = await ambilCuaca();
    expect(result).toBeNull();
  });

  it("(d) mengembalikan null saat fetch melempar TimeoutError", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch(async () => {
      throw new DOMException("habis", "TimeoutError");
    });

    const result = await ambilCuaca();
    expect(result).toBeNull();
  });
});
