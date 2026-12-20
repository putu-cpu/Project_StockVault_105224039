import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/src/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/src/utils/digital-signature", () => ({
  signDeliveryPayload: vi.fn(() => ({
    version: 3,
    algorithm: "Ed25519",
    keyId: "test-ed25519-k1",
    publicKeyFingerprint: "c".repeat(64),
    signerRole: "BUYER",
    signerHotelId: "grand-hyatt",
    nonce: "a".repeat(32),
    aad: "grand-hyatt:2026-12-11T00:00:00.000Z:LF-2612-001",
    signedAt: "2026-12-11T00:00:00.000Z",
    payloadDigest: "d".repeat(64),
    signature: Buffer.alloc(64, 1).toString("base64"),
  })),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supplier: { findUnique: vi.fn() },
    hotel: { findFirst: vi.fn() },
    product: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    transaction: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    transactionItem: { update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { demoUsers } from "@/src/data/mockData";
import { getSessionUser } from "@/src/lib/session";
import {
  createHotelOrder,
  deleteTransactionAction,
  lockDeliveryAction,
  updateDeliveryStatusAction,
} from "@/src/actions/transactions";

const sessionUser = vi.mocked(getSessionUser);

function makeDbTransaction(overrides: Record<string, unknown> = {}) {
  return {
    id: "tx-cuid-1",
    reference: "LF-2612-001",
    supplierId: "sup-1",
    hotelId: "hotel-1",
    createdById: "user-1",
    contractDurationMonths: 1,
    status: "PENDING",
    deliveryStatus: "ARRIVED",
    hashSignature: null,
    createdAt: new Date("2026-12-11T00:00:00.000Z"),
    hotel: {
      id: "hotel-1",
      slug: "grand-hyatt",
      name: "Grand Hyatt Bali",
      location: "Nusa Dua, Bali",
    },
    items: [
      {
        id: "line-1",
        productId: "prod-1",
        skuSnapshot: "soap-natural-100",
        nameSnapshot: "Natural Soap 100g",
        categorySnapshot: "SOAP",
        sizeSnapshot: "100g",
        unitPriceSnapshot: 42000,
        quantitySent: 10,
        quantityReceived: null,
        remainingStock: null,
        remainingStockCountedAt: null,
      },
    ],
    invoices: [
      {
        id: "inv-1",
        period: 1,
        dueDate: new Date("2026-12-01T00:00:00.000Z"),
        status: "UNPAID",
        payments: [],
      },
    ],
    ...overrides,
  };
}

describe("transaction server actions (PostgreSQL persistence & permanent lock)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("createHotelOrder validates Zod schema and rejects empty order items", async () => {
    sessionUser.mockResolvedValue(demoUsers[1]);
    const result = await createHotelOrder({
      contractDurationMonths: 1,
      items: [],
    });

    expect(result.success).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("createHotelOrder persists order to PostgreSQL and revalidates supplier and hotel routes", async () => {
    sessionUser.mockResolvedValue(demoUsers[1]);
    vi.mocked(prisma.supplier.findUnique).mockResolvedValue({ id: "sup-1" } as never);
    vi.mocked(prisma.hotel.findFirst).mockResolvedValue({
      id: "hotel-1",
      slug: "grand-hyatt",
    } as never);
    vi.mocked(prisma.product.findMany).mockResolvedValue([
      {
        id: "prod-1",
        sku: "soap-natural-100",
        name: "Natural Soap 100g",
        category: "SOAP",
        size: "100g",
        unitPrice: 42000,
      },
    ] as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "db-buyer-1" } as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
      callback({
        transaction: {
          count: vi.fn().mockResolvedValue(0),
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue(
            makeDbTransaction({ deliveryStatus: "PREPARING" }),
          ),
        },
      } as never),
    );

    const result = await createHotelOrder({
      contractDurationMonths: 1,
      items: [{ productId: "prod-1", quantity: 10 }],
    });

    expect(result.success).toBe(true);
    expect(result.transaction?.id).toBe("LF-2612-001");
    expect(result.transaction?.hotelId).toBe("grand-hyatt");
    expect(result.transaction?.status).toBe("PENDING");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/hotel");
    expect(revalidatePath).toHaveBeenCalledWith("/hotel/grand-hyatt");
  });

  it("lockDeliveryAction updates status to LOCKED in PostgreSQL", async () => {
    sessionUser.mockResolvedValue(demoUsers[1]);
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue(
      makeDbTransaction() as never,
    );
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "db-buyer-1" } as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
      callback({
        transactionItem: { update: vi.fn().mockResolvedValue({}) },
        transaction: {
          update: vi.fn().mockResolvedValue(
            makeDbTransaction({
              status: "LOCKED",
              hashSignature: JSON.stringify({
                version: 3,
                algorithm: "Ed25519",
                keyId: "test-ed25519-k1",
                publicKeyFingerprint: "c".repeat(64),
                signerRole: "BUYER",
                signerHotelId: "grand-hyatt",
                nonce: "a".repeat(32),
                aad: "grand-hyatt:2026-12-11T00:00:00.000Z:LF-2612-001",
                signedAt: "2026-12-11T00:00:00.000Z",
                payloadDigest: "d".repeat(64),
                signature: Buffer.alloc(64, 1).toString("base64"),
              }),
            }),
          ),
        },
      } as never),
    );

    const result = await lockDeliveryAction({
      transactionId: "LF-2612-001",
      receivedQuantities: { "prod-1": 9 },
    });

    expect(result.success).toBe(true);
    expect(result.transaction?.status).toBe("LOCKED");
    expect(revalidatePath).toHaveBeenCalledWith("/hotel/grand-hyatt");
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  it("blocks future edit and delete mutations on LOCKED records", async () => {
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue(
      makeDbTransaction({ status: "LOCKED", deliveryStatus: "ARRIVED" }) as never,
    );

    sessionUser.mockResolvedValue(demoUsers[0]);
    const editDelivery = await updateDeliveryStatusAction({
      transactionId: "LF-2612-001",
      deliveryStatus: "IN_TRANSIT",
    });
    expect(editDelivery.success).toBe(false);
    expect(prisma.transaction.update).not.toHaveBeenCalled();

    sessionUser.mockResolvedValue(demoUsers[1]);
    const reLock = await lockDeliveryAction({
      transactionId: "LF-2612-001",
      receivedQuantities: { "prod-1": 5 },
    });
    expect(reLock.success).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    const deleteLocked = await deleteTransactionAction({
      transactionId: "LF-2612-001",
    });
    expect(deleteLocked.success).toBe(false);
    expect(prisma.transaction.update).not.toHaveBeenCalled();
  });
});
