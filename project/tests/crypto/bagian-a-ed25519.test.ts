import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/src/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn(), upsert: vi.fn() },
    transaction: { findFirst: vi.fn(), update: vi.fn() },
    transactionItem: { update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from "@/lib/prisma";
import { lockDeliveryAction } from "@/src/actions/transactions";
import { demoUsers } from "@/src/data/mockData";
import { getSessionUser } from "@/src/lib/session";
import {
  generateEd25519KeyPair,
  parseSignatureEnvelope,
  signDeliveryPayload,
  verifyDeliverySignature,
  verifyDeliverySignatureDetailed,
  type PublicKeyRegistry,
} from "@/src/utils/digital-signature";
import type { TransactionPayload } from "@/src/utils/crypto";

const syntheticPayload: TransactionPayload = {
  transactionId: "LF-2612-101",
  hotelId: "grand-hyatt",
  timestamp: "2026-12-20T08:00:00.000Z",
  totalItems: 25,
  itemsJson: '[["prod-soap-100",15],["prod-shampoo-250",10]]',
};

describe("Bagian A — Tanda Tangan Digital Ed25519 pada Alur Utama StokVault", () => {
  const originalPrivateKey = process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM;
  const originalKeyId = process.env.STOKVAULT_SIGNING_KEY_ID;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalPrivateKey === undefined) {
      delete process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM;
    } else {
      process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM = originalPrivateKey;
    }
    if (originalKeyId === undefined) {
      delete process.env.STOKVAULT_SIGNING_KEY_ID;
    } else {
      process.env.STOKVAULT_SIGNING_KEY_ID = originalKeyId;
    }
  });

  it("A1. membangkitkan pasangan kunci Ed25519 dan menandatangani payload valid", () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const envelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
      signerRole: "BUYER",
      signedAt: syntheticPayload.timestamp,
    });

    expect(envelope.algorithm).toBe("Ed25519");
    expect(envelope.version).toBe(3);
    expect(envelope.keyId).toBe("hotel-grand-hyatt-k1");
    expect(envelope.publicKeyFingerprint).toBe(keyPair.publicKeyFingerprint);
    expect(envelope.nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(Buffer.from(envelope.signature, "base64").length).toBe(64);
  });

  it("A2. memverifikasi tanda tangan valid hanya menggunakan kunci publik (non-repudiation)", () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const envelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
      signerRole: "BUYER",
    });

    expect(
      verifyDeliverySignature(syntheticPayload, envelope, keyPair.publicKeyPem),
    ).toBe(true);
  });

  it("A3. menghasilkan nonce dan tanda tangan berbeda untuk dua penandatanganan berurutan", () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const first = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
      signedAt: syntheticPayload.timestamp,
    });
    const second = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
      signedAt: syntheticPayload.timestamp,
    });

    expect(first.nonce).not.toBe(second.nonce);
    expect(first.signature).not.toBe(second.signature);
    expect(verifyDeliverySignature(syntheticPayload, first, keyPair.publicKeyPem)).toBe(true);
    expect(verifyDeliverySignature(syntheticPayload, second, keyPair.publicKeyPem)).toBe(true);
  });

  it("A4. mengintegrasikan tanda tangan Ed25519 secara end-to-end pada alur utama lockDeliveryAction", async () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-live");
    process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM = keyPair.privateKeyPem;
    process.env.STOKVAULT_SIGNING_KEY_ID = keyPair.keyId;

    vi.mocked(getSessionUser).mockResolvedValue(demoUsers[1]);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "db-buyer-1" } as never);
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue({
      id: "tx-int-1",
      reference: "LF-2612-202",
      supplierId: "sup-1",
      hotelId: "hotel-1",
      createdById: "user-1",
      contractDurationMonths: 1,
      status: "PENDING",
      deliveryStatus: "ARRIVED",
      hashSignature: null,
      createdAt: new Date("2026-12-20T08:00:00.000Z"),
      hotel: {
        id: "hotel-1",
        slug: "grand-hyatt",
        name: "Grand Hyatt Bali",
        location: "Nusa Dua, Bali",
      },
      items: [
        {
          id: "line-1",
          productId: "prod-soap-100",
          skuSnapshot: "soap-100",
          nameSnapshot: "Natural Soap 100g",
          categorySnapshot: "SOAP",
          sizeSnapshot: "100g",
          unitPriceSnapshot: 42000,
          quantitySent: 15,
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
    } as never);

    let savedSignature = "";
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
      callback({
        transactionItem: { update: vi.fn().mockResolvedValue({}) },
        transaction: {
          update: vi.fn().mockImplementation(async (args) => {
            savedSignature = String(args.data.hashSignature);
            return {
              id: "tx-int-1",
              reference: "LF-2612-202",
              contractDurationMonths: 1,
              status: "LOCKED",
              deliveryStatus: "ARRIVED",
              hashSignature: savedSignature,
              createdAt: new Date("2026-12-20T08:00:00.000Z"),
              hotel: {
                id: "hotel-1",
                slug: "grand-hyatt",
                name: "Grand Hyatt Bali",
                location: "Nusa Dua, Bali",
              },
              items: [
                {
                  id: "line-1",
                  productId: "prod-soap-100",
                  skuSnapshot: "soap-100",
                  nameSnapshot: "Natural Soap 100g",
                  categorySnapshot: "SOAP",
                  sizeSnapshot: "100g",
                  unitPriceSnapshot: 42000,
                  quantitySent: 15,
                  quantityReceived: 12,
                  remainingStock: null,
                  remainingStockCountedAt: null,
                },
              ],
              invoices: [],
            };
          }),
        },
      } as never),
    );

    const actionResult = await lockDeliveryAction({
      transactionId: "LF-2612-202",
      receivedQuantities: { "prod-soap-100": 12 },
    });

    expect(actionResult.success).toBe(true);
    const parsedEnvelope = parseSignatureEnvelope(savedSignature);
    expect(parsedEnvelope).not.toBeNull();

    const reconstructedPayload: TransactionPayload = {
      transactionId: "LF-2612-202",
      hotelId: "grand-hyatt",
      timestamp: parsedEnvelope!.signedAt,
      totalItems: 12,
      itemsJson: JSON.stringify([["prod-soap-100", 12]]),
    };

    const registry: PublicKeyRegistry = {
      [keyPair.keyId]: {
        publicKeyPem: keyPair.publicKeyPem,
        status: "ACTIVE",
        hotelId: "grand-hyatt",
      },
    };
    expect(
      verifyDeliverySignature(reconstructedPayload, parsedEnvelope, registry),
    ).toBe(true);
  });

  it("A5. tetap memverifikasi tanda tangan valid melalui registry kunci publik berstatus ROTATED", () => {
    const oldKey = generateEd25519KeyPair("hotel-grand-hyatt-v1");
    const newKey = generateEd25519KeyPair("hotel-grand-hyatt-v2");
    const envelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: oldKey.privateKeyPem,
      keyId: oldKey.keyId,
    });

    const registry: PublicKeyRegistry = {
      [oldKey.keyId]: {
        publicKeyPem: oldKey.publicKeyPem,
        status: "ROTATED",
        hotelId: "grand-hyatt",
      },
      [newKey.keyId]: {
        publicKeyPem: newKey.publicKeyPem,
        status: "ACTIVE",
        hotelId: "grand-hyatt",
      },
    };

    expect(verifyDeliverySignature(syntheticPayload, envelope, registry)).toBe(true);
  });

  it("A6. [NEGATIF] menolak tanda tangan bila isi payload dimodifikasi setelah dikunci", () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const envelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
    });
    const tamperedPayload: TransactionPayload = {
      ...syntheticPayload,
      totalItems: 999,
    };

    const result = verifyDeliverySignatureDetailed(
      tamperedPayload,
      envelope,
      keyPair.publicKeyPem,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("payload_digest_mismatch");
  });

  it("A7. [NEGATIF] menolak verifikasi dengan kunci publik milik pihak lain (pemalsuan identitas)", () => {
    const hotelA = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const attacker = generateEd25519KeyPair("hotel-ayana-k1");
    const forgedEnvelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: attacker.privateKeyPem,
      keyId: hotelA.keyId,
    });

    const result = verifyDeliverySignatureDetailed(
      syntheticPayload,
      forgedEnvelope,
      hotelA.publicKeyPem,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("fingerprint_mismatch");
  });

  it("A8. [NEGATIF] menolak replay lintas hotel (AAD mismatch), tanda tangan korup, dan kunci dicabut", () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const envelope = signDeliveryPayload(syntheticPayload, {
      privateKeyPem: keyPair.privateKeyPem,
      keyId: keyPair.keyId,
    });

    // Cross-hotel replay attempt
    const otherHotelPayload = { ...syntheticPayload, hotelId: "ayana-resort" };
    expect(
      verifyDeliverySignatureDetailed(
        otherHotelPayload,
        envelope,
        keyPair.publicKeyPem,
      ).valid,
    ).toBe(false);

    // Corrupted signature byte
    const rawSig = Buffer.from(envelope.signature, "base64");
    rawSig[0] ^= 0xff;
    expect(
      verifyDeliverySignatureDetailed(
        syntheticPayload,
        { ...envelope, signature: rawSig.toString("base64") },
        keyPair.publicKeyPem,
      ).valid,
    ).toBe(false);

    // Revoked key in registry
    const revokedRegistry: PublicKeyRegistry = {
      [keyPair.keyId]: {
        publicKeyPem: keyPair.publicKeyPem,
        status: "REVOKED",
        hotelId: "grand-hyatt",
      },
    };
    const revokedResult = verifyDeliverySignatureDetailed(
      syntheticPayload,
      envelope,
      revokedRegistry,
    );
    expect(revokedResult.valid).toBe(false);
    expect(revokedResult.reason).toBe("key_revoked");
  });

  it("A9. [NEGATIF] menolak paket HMAC-SHA256 legacy (anti-downgrade) dan gagal tertutup saat env kunci hilang", async () => {
    const keyPair = generateEd25519KeyPair("hotel-grand-hyatt-k1");
    const legacyHmacPackage = {
      nonce: "a".repeat(32),
      aad: `${syntheticPayload.hotelId}:${syntheticPayload.timestamp}:${syntheticPayload.transactionId}`,
      authTag: "b".repeat(64),
    };

    const result = verifyDeliverySignatureDetailed(
      syntheticPayload,
      legacyHmacPackage,
      keyPair.publicKeyPem,
    );
    expect(result.valid).toBe(false);
    expect(result.reason).toBe("unsupported_algorithm");
    expect(parseSignatureEnvelope(JSON.stringify(legacyHmacPackage))).toBeNull();

    delete process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM;
    expect(() => signDeliveryPayload(syntheticPayload)).toThrow();
  });
});
