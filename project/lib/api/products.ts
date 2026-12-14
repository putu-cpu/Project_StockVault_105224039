import type { Prisma } from "@/src/generated/prisma/client";

export const productSelect = {
  id: true,
  supplierId: true,
  sku: true,
  name: true,
  category: true,
  size: true,
  unitPrice: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProductSelect;

export const productTransactionItemSelect = {
  id: true,
  transactionId: true,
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
  createdAt: true,
  updatedAt: true,
  transaction: {
    select: {
      id: true,
      reference: true,
      status: true,
      deliveryStatus: true,
    },
  },
} satisfies Prisma.TransactionItemSelect;

export function getPrismaErrorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return undefined;
}
