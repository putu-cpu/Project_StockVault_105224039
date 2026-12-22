import type { NextRequest } from "next/server";
import { z } from "zod";
import { getRequestPathname, invalidQueryProblem } from "@/lib/api/problem";
import { cariItemPublik } from "@/lib/layanan/item";

const skemaCariItem = z.object({
  q: z.string().trim().max(50, "Query pencarian maksimal 50 karakter.").default(""),
});

export async function GET(request: NextRequest) {
  const instance = getRequestPathname(request);
  const parsed = skemaCariItem.safeParse({
    q: request.nextUrl.searchParams.get("q") ?? "",
  });

  if (!parsed.success) {
    return invalidQueryProblem(parsed.error, instance);
  }

  const data = await cariItemPublik(parsed.data.q);
  return Response.json(data, { status: 200 });
}
