import "server-only";

import { z } from "zod";
import { KeyRingManager } from "../utils/key-manager";
import {
  decryptVaultJson,
  encryptVaultJson,
  reEncryptVaultRecord,
  type EncryptedVaultEnvelope,
} from "../utils/vault-crypto";

export const PaymentReceiptSecretSchema = z.strictObject({
  invoicePeriod: z.number().int().min(1).max(12),
  paymentMethod: z.enum(["BCA_VA", "MANDIRI_VA", "QRIS", "BANK_TRANSFER"]),
  amountIdr: z.number().int().nonnegative().safe(),
  receiptFileName: z.string().trim().min(1).max(255),
  bankReference: z.string().trim().min(1).max(128),
  internalNotes: z.string().trim().max(1000).optional(),
});

export type PaymentReceiptSecret = z.infer<typeof PaymentReceiptSecretSchema>;

/**
 * Protects confidential hotel payment receipt metadata with HKDF-SHA256 + AES-256-GCM
 * scoped strictly to the owning hotel and invoice ID.
 */
export function sealPaymentReceipt(
  hotelId: string,
  paymentId: string,
  secret: PaymentReceiptSecret,
  keyRing: KeyRingManager = KeyRingManager.fromEnv(),
  now = new Date(),
): EncryptedVaultEnvelope {
  const validated = PaymentReceiptSecretSchema.parse(secret);
  return encryptVaultJson(
    validated,
    {
      hotelId,
      resourceType: "PAYMENT_RECEIPT",
      resourceId: paymentId,
    },
    keyRing,
    now,
  );
}

/**
 * Decrypts and validates a sealed payment receipt strictly within the owning hotel's context.
 * Cross-hotel access fails closed with VaultDecryptionError.
 */
export function openPaymentReceipt(
  hotelId: string,
  paymentId: string,
  envelope: unknown,
  keyRing: KeyRingManager = KeyRingManager.fromEnv(),
): PaymentReceiptSecret {
  return decryptVaultJson(
    envelope,
    {
      hotelId,
      resourceType: "PAYMENT_RECEIPT",
      resourceId: paymentId,
    },
    keyRing,
    PaymentReceiptSecretSchema,
  );
}

/**
 * Re-seals a payment receipt under the latest ACTIVE key after key rotation.
 */
export function rotatePaymentReceiptEncryption(
  hotelId: string,
  paymentId: string,
  envelope: unknown,
  keyRing: KeyRingManager = KeyRingManager.fromEnv(),
  now = new Date(),
): EncryptedVaultEnvelope {
  return reEncryptVaultRecord(
    envelope,
    {
      hotelId,
      resourceType: "PAYMENT_RECEIPT",
      resourceId: paymentId,
    },
    keyRing,
    now,
  );
}
