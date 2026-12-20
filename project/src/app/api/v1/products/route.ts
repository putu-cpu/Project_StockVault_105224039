import { randomUUID } from "node:crypto";
import { revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/src/generated/prisma/client";
import { ambilSesi } from "@/lib/dal";
import { boleh } from "@/lib/otorisasi";
import { extractClientIp, logSecurityEvent } from "@/lib/security-logger";
import { productCreateSchema, productListQuerySchema } from "@/lib/validations";
import {
  conflictProblem,
  getRequestPathname,
  internalErrorProblem,
  invalidQueryProblem,
  notFoundProblem,
  parseJsonBody,
  problem,
  validationProblem,
} from "@/lib/api/problem";
import { getPrismaErrorCode, productSelect } from "@/lib/api/products";

const DEFAULT_SUPPLIER_SLUG = "alam-zempol";

export async function GET(request: NextRequest) {
  const instance = getRequestPathname(request);
  const rawQuery = Object.fromEntries(request.nextUrl.searchParams.entries());
  const parsedQuery = productListQuerySchema.safeParse(rawQuery);

  if (!parsedQuery.success) {
    return invalidQueryProblem(parsedQuery.error, instance);
  }

  const { halaman, batas, category, isActive, supplierId, q } = parsedQuery.data;
  const where: Prisma.ProductWhereInput = {};

  if (category !== undefined) where.category = category;
  if (isActive !== undefined) where.isActive = isActive;
  if (supplierId !== undefined) where.supplierId = supplierId;
  if (q !== undefined) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { sku: { contains: q, mode: "insensitive" } },
    ];
  }

  try {
    const skip = (halaman - 1) * batas;
    const [data, total] = await prisma.$transaction([
      prisma.product.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip,
        take: batas,
        select: productSelect,
      }),
      prisma.product.count({ where }),
    ]);

    const totalHalaman = total === 0 ? 0 : Math.ceil(total / batas);

    return Response.json(
      {
        data,
        meta: {
          halaman,
          batas,
          total,
          totalHalaman,
        },
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("GET /api/v1/products failed:", error);
    return internalErrorProblem(instance);
  }
}

export async function POST(request: NextRequest) {
  const instance = getRequestPathname(request);
  const src_ip = extractClientIp(request);
  const request_id = request.headers.get("x-request-id") ?? undefined;
  const p = await ambilSesi();
  if (!p) {
    logSecurityEvent({
      event_type: "auth_session_denied",
      severity: "WARN",
      request_id,
      src_ip,
      method: "POST",
      path: instance,
      status: 401,
      outcome: "deny",
      reason: "missing_or_invalid_session",
    });
  const p = await ambilSesi();
  if (!p) {
    return problem(
      401,
      "Unauthorized",
      "Autentikasi diperlukan untuk menambah produk.",
      instance,
    );
  }

  if (!boleh(p, "item:buat")) {
    logSecurityEvent({
      event_type: "rbac_access_denied",
      severity: "HIGH",
      request_id,
      src_ip,
      actor_id: p.id,
      actor_role: p.peran,
      method: "POST",
      path: instance,
      status: 403,
      outcome: "deny",
      reason: "missing_permission_item_buat",
    });
    return problem(
      403,
      "Forbidden",
      "Hanya admin yang dapat menambah produk.",
      instance,
    );
  }

  const bodyResult = await parseJsonBody(request);

  if (!bodyResult.ok) {
    return bodyResult.response;
  }

const parsedBody = productCreateSchema.safeParse(bodyResult.data);
if (!parsedBody.success) {
  return validationProblem(parsedBody.error, instance);
}

  try {
    const supplier = parsedBody.data.supplierId
      ? await prisma.supplier.findUnique({
          where: { id: parsedBody.data.supplierId },
          select: { id: true },
        })
      : await prisma.supplier.findUnique({
          where: { slug: DEFAULT_SUPPLIER_SLUG },
          select: { id: true },
        });

    if (!supplier) {
      const detail = parsedBody.data.supplierId
        ? `Supplier with ID '${parsedBody.data.supplierId}' was not found.`
        : `Default supplier '${DEFAULT_SUPPLIER_SLUG}' was not found. Run the database seed first.`;
      return notFoundProblem(detail, instance);
    }

    const sku = parsedBody.data.sku ?? `manual-${randomUUID()}`;
    const created = await prisma.product.create({
      data: {
        supplierId: supplier.id,
        pemilikId: p.id,
        sku,
        name: parsedBody.data.name,
        category: parsedBody.data.category,
        size: parsedBody.data.size,
        unitPrice: parsedBody.data.unitPrice,
        isActive: parsedBody.data.isActive ?? true,
      },
      select: productSelect,
    });

    revalidateTag("product", "max");

    return Response.json(
      { data: created },
      {
        status: 201,
        headers: {
          Location: `/api/v1/products/${created.id}`,
        },
      },
    );
  } catch (error) {
    const code = getPrismaErrorCode(error);
    if (code === "P2002") {
      return conflictProblem(
        "A product with this SKU already exists for the supplier.",
        instance,
      );
    }
    if (code === "P2003") {
      return conflictProblem("Referenced supplier does not exist.", instance);
    }

    console.error("POST /api/v1/products failed:", error);
    return internalErrorProblem(instance);
  }
}
