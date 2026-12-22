import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoUsers } from "../data/mockData";
import { getSessionUser } from "../lib/session";
import { prisma } from "../../lib/prisma";
import {
  createHotelOrder,
  deleteTransactionAction,
  lockDeliveryAction,
  updateDeliveryStatusAction,
} from "./transactions";

const { signDeliveryPayloadMock } = vi.hoisted(() => ({
  signDeliveryPayloadMock: vi.fn(() => ({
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

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("../utils/digital-signature", () => ({
  signDeliveryPayload: signDeliveryPayloadMock,
}));
vi.mock("../../lib/prisma", () => ({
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
        productId: "test-product",
        skuSnapshot: "soap-100",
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

describe("delivery lock authorization & permanent lock", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("denies a request without an authenticated session", async () => {
    sessionUser.mockResolvedValue(undefined);
    const result = await lockDeliveryAction({
      transactionId: "test-transaction",
      receivedQuantities: { "test-product": 1 },
    });

    expect(result.success).toBe(false);
    expect(signDeliveryPayloadMock).not.toHaveBeenCalled();
  });

  it("denies the seller role before generating a signature", async () => {
    sessionUser.mockResolvedValue(demoUsers[0]);
    const result = await lockDeliveryAction({
      transactionId: "test-transaction",
      receivedQuantities: { "test-product": 1 },
    });

    expect(result.success).toBe(false);
    expect(signDeliveryPayloadMock).not.toHaveBeenCalled();
  });

  it("allows an authenticated buyer role to reach the lock operation and sets LOCKED", async () => {
    sessionUser.mockResolvedValue(demoUsers[1]);
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue(makeDbTransaction() as never);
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
                aad: "test",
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
      receivedQuantities: { "test-product": 8 },
    });

    expect(result.success).toBe(true);
    expect(result.transaction?.status).toBe("LOCKED");
    expect(signDeliveryPayloadMock).toHaveBeenCalledTimes(1);
  });

  it("blocks edits and deletes on LOCKED transactions", async () => {
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue(
      makeDbTransaction({ status: "LOCKED", deliveryStatus: "ARRIVED" }) as never,
    );

    sessionUser.mockResolvedValue(demoUsers[0]);
    const editResult = await updateDeliveryStatusAction({
      transactionId: "LF-2612-001",
      deliveryStatus: "IN_TRANSIT",
    });
    expect(editResult.success).toBe(false);

    sessionUser.mockResolvedValue(demoUsers[1]);
    const deleteResult = await deleteTransactionAction({
      transactionId: "LF-2612-001",
    });
    expect(deleteResult.success).toBe(false);
  });

  it("validates createHotelOrder with Zod and rejects empty item lists", async () => {
    sessionUser.mockResolvedValue(demoUsers[1]);
    const result = await createHotelOrder({
      contractDurationMonths: 1,
      items: [],
    });

    expect(result.success).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
