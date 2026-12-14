import "server-only";

import { prisma } from "../../lib/prisma";
import type { Prisma } from "../generated/prisma/client";
import { demoPasswordHashes } from "../data/demoCredentials";
import type {
  DeliveryStatus,
  MonthlyInvoice,
  PaymentMethod,
  SellerSummary,
  Transaction,
  TransactionStatus,
  User,
} from "../types";

export const transactionInclude = {
  hotel: {
    select: {
      id: true,
      slug: true,
      name: true,
      location: true,
    },
  },
  items: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      productId: true,
      skuSnapshot: true,
      nameSnapshot: true,
      categorySnapshot: true,
      sizeSnapshot: true,
      unitPriceSnapshot: true,
      quantitySent: true,
      quantityReceived: true,
      remainingStock: true,
      remainingStockCountedAt: true,
    },
  },
  invoices: {
    orderBy: { period: "asc" },
    select: {
      id: true,
      period: true,
      dueDate: true,
      status: true,
      payments: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          method: true,
          receiptName: true,
        },
      },
    },
  },
} satisfies Prisma.TransactionInclude;

export type DbTransactionRecord = Prisma.TransactionGetPayload<{
  include: typeof transactionInclude;
}>;

function normalizeTransactionStatus(status: string): TransactionStatus {
  if (status === "ACTIVE") return "LOCKED";
  if (
    status === "PENDING" ||
    status === "LOCKED" ||
    status === "TERMINATION_REQUESTED" ||
    status === "TERMINATED"
  ) {
    return status;
  }
  return "PENDING";
}

function normalizeDeliveryStatus(status: string): DeliveryStatus {
  if (status === "DELIVERED") return "ARRIVED";
  if (status === "PREPARING" || status === "IN_TRANSIT" || status === "ARRIVED") {
    return status;
  }
  return "PREPARING";
}

function buildFallbackInvoices(createdAt: Date, durationMonths: number): MonthlyInvoice[] {
  const safeDuration = Math.max(1, durationMonths);
  return Array.from({ length: safeDuration }, (_, index) => {
    const dueDate = new Date(createdAt);
    dueDate.setDate(1);
    dueDate.setMonth(dueDate.getMonth() + index);
    return {
      month: index + 1,
      dueDate: dueDate.toISOString().slice(0, 10),
      paymentStatus: "UNPAID",
    };
  });
}

/**
 * Maps a PostgreSQL Transaction record into the UI Transaction contract.
 */
export function mapDbTransactionToUi(record: DbTransactionRecord): Transaction {
  const normalizedStatus = normalizeTransactionStatus(record.status);
  const monthlyInvoices: MonthlyInvoice[] =
    record.invoices.length > 0
      ? record.invoices.map((invoice) => {
          const latestPayment = invoice.payments[0];
          return {
            month: invoice.period,
            dueDate: invoice.dueDate.toISOString().slice(0, 10),
            paymentStatus: invoice.status === "PAID" ? "PAID" : "UNPAID",
            paymentMethod: latestPayment?.method as PaymentMethod | undefined,
            paymentReceiptName: latestPayment?.receiptName ?? undefined,
          };
        })
      : buildFallbackInvoices(record.createdAt, record.contractDurationMonths);

  const allInvoicesPaid =
    monthlyInvoices.length > 0 &&
    monthlyInvoices.every((invoice) => invoice.paymentStatus === "PAID");
  const latestPaidInvoice = [...monthlyInvoices]
    .reverse()
    .find((invoice) => invoice.paymentStatus === "PAID");

  return {
    id: record.reference,
    hotelId: record.hotel.slug,
    hotel: record.hotel.name,
    location: record.hotel.location,
    createdAt: record.createdAt.toISOString().slice(0, 10),
    contractDurationMonths: record.contractDurationMonths,
    monthlyInvoices,
    status: normalizedStatus,
    deliveryStatus: normalizeDeliveryStatus(record.deliveryStatus),
    items: record.items.map((line) => ({
      item: {
        id: line.productId,
        name: line.nameSnapshot,
        category: line.categorySnapshot,
        size: line.sizeSnapshot,
        unitPrice: line.unitPriceSnapshot,
      },
      quantitySent: line.quantitySent,
      quantityReceived: line.quantityReceived ?? 0,
      remainingStock: line.remainingStock ?? 0,
      remainingStockConfirmed:
        line.remainingStockCountedAt !== null ||
        (record.status === "ACTIVE" && line.remainingStock !== null),
    })),
    hashSignature: record.hashSignature ?? undefined,
    paymentStatus: allInvoicesPaid ? "PAID" : "UNPAID",
    paymentMethod: latestPaidInvoice?.paymentMethod,
    paymentReceiptName: latestPaidInvoice?.paymentReceiptName,
  };
}

/**
 * Queries real active orders and summary metrics for CV. Alam Zempol from PostgreSQL.
 */
export async function getSupplierDashboardData(
  supplierSlug = "alam-zempol",
): Promise<{ transactions: Transaction[]; summary: SellerSummary }> {
  const supplier = await prisma.supplier.findUnique({
    where: { slug: supplierSlug },
    select: { id: true },
  });

  if (!supplier) {
    return {
      transactions: [],
      summary: {
        activePartners: 0,
        pendingReviews: 0,
        lockedDeliveries: 0,
        verifiedInvoiceValue: 0,
        unpaidCount: 0,
      },
    };
  }

  const [
    activePartnerRows,
    pendingReviews,
    lockedDeliveries,
    unpaidCount,
    lockedItems,
    records,
  ] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        supplierId: supplier.id,
        deletedAt: null,
        status: { not: "TERMINATED" },
      },
      distinct: ["hotelId"],
      select: { hotelId: true },
    }),
    prisma.transaction.count({
      where: {
        supplierId: supplier.id,
        deletedAt: null,
        status: "PENDING",
      },
    }),
    prisma.transaction.count({
      where: {
        supplierId: supplier.id,
        deletedAt: null,
        status: { in: ["LOCKED", "ACTIVE"] },
      },
    }),
    prisma.transaction.count({
      where: {
        supplierId: supplier.id,
        deletedAt: null,
        OR: [
          { invoices: { none: {} } },
          { invoices: { some: { status: "UNPAID" } } },
        ],
      },
    }),
    prisma.transactionItem.findMany({
      where: {
        transaction: {
          supplierId: supplier.id,
          deletedAt: null,
          status: { in: ["LOCKED", "ACTIVE", "TERMINATED"] },
        },
      },
      select: {
        transactionId: true,
        quantityReceived: true,
        remainingStock: true,
        remainingStockCountedAt: true,
        unitPriceSnapshot: true,
        transaction: { select: { status: true } },
      },
    }),
    prisma.transaction.findMany({
      where: {
        supplierId: supplier.id,
        deletedAt: null,
      },
      include: transactionInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);

  const itemsByTransaction = new Map<string, typeof lockedItems>();
  for (const item of lockedItems) {
    const group = itemsByTransaction.get(item.transactionId) ?? [];
    group.push(item);
    itemsByTransaction.set(item.transactionId, group);
  }

  let verifiedInvoiceValue = 0;
  for (const group of itemsByTransaction.values()) {
    const opnameComplete = group.every(
      (line) =>
        line.remainingStockCountedAt !== null ||
        (line.transaction.status === "ACTIVE" && line.remainingStock !== null),
    );
    if (!opnameComplete) continue;

    for (const line of group) {
      const received = line.quantityReceived ?? 0;
      const remaining = line.remainingStock ?? 0;
      verifiedInvoiceValue += (received - remaining) * line.unitPriceSnapshot;
    }
  }

  return {
    transactions: records.map(mapDbTransactionToUi),
    summary: {
      activePartners: activePartnerRows.length,
      pendingReviews,
      lockedDeliveries,
      verifiedInvoiceValue,
      unpaidCount,
    },
  };
}

/**
 * Queries real transactions for a specific hotel partner from PostgreSQL.
 */
export async function getHotelTransactions(hotelKey: string): Promise<Transaction[]> {
  const hotel = await prisma.hotel.findFirst({
    where: {
      OR: [{ slug: hotelKey }, { id: hotelKey }],
      isActive: true,
    },
    select: { id: true },
  });

  if (!hotel) return [];

  const records = await prisma.transaction.findMany({
    where: {
      hotelId: hotel.id,
      deletedAt: null,
    },
    include: transactionInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  return records.map(mapDbTransactionToUi);
}

/**
 * Resolves (or provisions for demo accounts) the PostgreSQL User row matching the signed-in session user.
 */
export async function resolveDbUser(
  sessionUser: User,
  ids: { supplierId?: string; hotelId?: string },
): Promise<{ id: string }> {
  const existing = await prisma.user.findUnique({
    where: { email: sessionUser.email },
    select: { id: true },
  });
  if (existing) return existing;

  const passwordHash =
    demoPasswordHashes[sessionUser.email] ??
    "scrypt$16384$8$1$00000000000000000000000000000000$0000000000000000000000000000000000000000000000000000000000000000";

  return prisma.user.upsert({
    where: { email: sessionUser.email },
    update: {},
    create: {
      email: sessionUser.email,
      name: sessionUser.name,
      passwordHash,
      role: sessionUser.role,
      supplierId: sessionUser.role === "SELLER" ? ids.supplierId ?? null : null,
      hotelId: sessionUser.role === "BUYER" ? ids.hotelId ?? null : null,
    },
    select: { id: true },
  });
}
