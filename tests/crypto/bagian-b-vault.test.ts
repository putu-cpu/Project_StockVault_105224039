import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  openPaymentReceipt,
  rotatePaymentReceiptEncryption,
  sealPaymentReceipt,
  type PaymentReceiptSecret,
} from "@/src/lib/vault-service";
import {
  InvalidKeyRingError,
  KeyExpiredError,
  KeyNotFoundError,
  KeyRevokedError,
  KeyRingManager,
} from "@/src/utils/key-manager";
import {
  VaultDecryptionError,
  decryptVaultRecord,
  encryptVaultRecord,
  reEncryptVaultRecord,
  type VaultContext,
} from "@/src/utils/vault-crypto";

const syntheticContext: VaultContext = {
  hotelId: "grand-hyatt",
  resourceType: "PAYMENT_RECEIPT",
  resourceId: "pay-synth-2026-001",
};

const syntheticReceipt: PaymentReceiptSecret = {
  invoicePeriod: 1,
  paymentMethod: "BCA_VA",
  amountIdr: 1_260_000,
  receiptFileName: "bukti-transfer-sintetis-001.pdf",
  bankReference: "VA-SYNTH-99887766",
  internalNotes: "Data sintetis untuk pengujian brankas konsinyasi.",
};

describe("Bagian B — Brankas Bukti Pembayaran Terenkripsi & Pengelolaan Kunci", () => {
  const originalVaultEnv = process.env.STOKVAULT_VAULT_KEYRING;

  afterEach(() => {
    if (originalVaultEnv === undefined) {
      delete process.env.STOKVAULT_VAULT_KEYRING;
    } else {
      process.env.STOKVAULT_VAULT_KEYRING = originalVaultEnv;
    }
  });

  it("B1. membangkitkan kunci 256-bit baru dan mengekspor metadata tanpa membocorkan keyHex", () => {
    const keyRing = KeyRingManager.createInitial({ prefix: "sv-vault", ttlDays: 90 });
    try {
      const metadataList = keyRing.listMetadata();
      expect(metadataList).toHaveLength(1);
      expect(metadataList[0].version).toBe(1);
      expect(metadataList[0].status).toBe("ACTIVE");
      expect(metadataList[0].keyFingerprint).toMatch(/^[a-f0-9]{16}$/);
      expect("keyHex" in metadataList[0]).toBe(false);
    } finally {
      keyRing.destroy();
    }
  });

  it("B2. mengenkripsi dan mendekripsi bukti pembayaran konsinyasi (HKDF-SHA256 + AES-256-GCM)", () => {
    const keyRing = KeyRingManager.createInitial();
    try {
      const envelope = sealPaymentReceipt(
        "grand-hyatt",
        "pay-synth-2026-001",
        syntheticReceipt,
        keyRing,
      );

      expect(envelope.algorithm).toBe("AES-256-GCM+HKDF-SHA256");
      expect(envelope.ciphertext).not.toContain(syntheticReceipt.bankReference);
      expect(envelope.ciphertext).not.toContain(syntheticReceipt.receiptFileName);

      const opened = openPaymentReceipt(
        "grand-hyatt",
        "pay-synth-2026-001",
        envelope,
        keyRing,
      );
      expect(opened).toEqual(syntheticReceipt);
    } finally {
      keyRing.destroy();
    }
  });

  it("B3. menghasilkan salt HKDF, IV 96-bit, dan ciphertext berbeda untuk plaintext identik", () => {
    const keyRing = KeyRingManager.createInitial();
    try {
      const first = encryptVaultRecord("rahasia-sintetis", syntheticContext, keyRing);
      const second = encryptVaultRecord("rahasia-sintetis", syntheticContext, keyRing);

      expect(first.salt).not.toBe(second.salt);
      expect(first.iv).not.toBe(second.iv);
      expect(first.ciphertext).not.toBe(second.ciphertext);
    } finally {
      keyRing.destroy();
    }
  });

  it("B4. mendukung rotasi kunci: data lama tetap terbaca dan dapat di-re-enkripsi ke kunci aktif baru", () => {
    const keyRing = KeyRingManager.createInitial({ prefix: "sv-vault" });
    try {
      const v1Envelope = sealPaymentReceipt(
        "grand-hyatt",
        "pay-synth-rot-1",
        syntheticReceipt,
        keyRing,
      );
      expect(v1Envelope.keyVersion).toBe(1);

      const rotation = keyRing.rotateKey({ prefix: "sv-vault" });
      expect(rotation.previousKeyId).toBe(v1Envelope.keyId);
      expect(rotation.newKey.version).toBe(2);
      expect(rotation.newKey.status).toBe("ACTIVE");

      // Old record remains decryptable using the ROTATED key
      expect(
        openPaymentReceipt("grand-hyatt", "pay-synth-rot-1", v1Envelope, keyRing),
      ).toEqual(syntheticReceipt);

      // New records automatically use v2
      const v2Envelope = encryptVaultRecord("catatan-baru", syntheticContext, keyRing);
      expect(v2Envelope.keyId).toBe(rotation.newKey.keyId);
      expect(v2Envelope.keyVersion).toBe(2);

      // Migrate v1 record to v2
      const migrated = rotatePaymentReceiptEncryption(
        "grand-hyatt",
        "pay-synth-rot-1",
        v1Envelope,
        keyRing,
      );
      expect(migrated.keyId).toBe(rotation.newKey.keyId);
      expect(migrated.keyVersion).toBe(2);
      expect(migrated.ciphertext).not.toBe(v1Envelope.ciphertext);
      expect(
        openPaymentReceipt("grand-hyatt", "pay-synth-rot-1", migrated, keyRing),
      ).toEqual(syntheticReceipt);
    } finally {
      keyRing.destroy();
    }
  });

  it("B5. [NEGATIF] mencabut kunci (revocation) menghentikan dekripsi record yang memakai kunci tersebut", () => {
    const keyRing = KeyRingManager.createInitial();
    try {
      const envelope = encryptVaultRecord("dokumen-rahasia", syntheticContext, keyRing);
      const revokedMeta = keyRing.revokeKey(
        envelope.keyId,
        "Simulasi kebocoran kunci pada pengujian keamanan",
      );

      expect(revokedMeta.status).toBe("REVOKED");
      expect(() =>
        decryptVaultRecord(envelope, syntheticContext, keyRing),
      ).toThrow(KeyRevokedError);
    } finally {
      keyRing.destroy();
    }
  });

  it("B6. [NEGATIF] menolak ciphertext atau authTag AES-GCM yang dimodifikasi", () => {
    const keyRing = KeyRingManager.createInitial();
    try {
      const envelope = encryptVaultRecord("nominal: 5000000", syntheticContext, keyRing);

      const tamperedCipher = Buffer.from(envelope.ciphertext, "base64");
      tamperedCipher[0] ^= 0x01;
      expect(() =>
        decryptVaultRecord(
          { ...envelope, ciphertext: tamperedCipher.toString("base64") },
          syntheticContext,
          keyRing,
        ),
      ).toThrow(VaultDecryptionError);

      const tamperedTag = Buffer.from(envelope.authTag, "base64");
      tamperedTag[0] ^= 0x80;
      expect(() =>
        decryptVaultRecord(
          { ...envelope, authTag: tamperedTag.toString("base64") },
          syntheticContext,
          keyRing,
        ),
      ).toThrow(VaultDecryptionError);
    } finally {
      keyRing.destroy();
    }
  });

  it("B7. [NEGATIF] mencegah serangan transplantasi ciphertext lintas hotel (AAD mismatch)", () => {
    const keyRing = KeyRingManager.createInitial();
    try {
      const envelope = sealPaymentReceipt(
        "grand-hyatt",
        "pay-synth-2026-001",
        syntheticReceipt,
        keyRing,
      );

      expect(() =>
        openPaymentReceipt("ayana-resort", "pay-synth-2026-001", envelope, keyRing),
      ).toThrow(VaultDecryptionError);

      expect(() =>
        reEncryptVaultRecord(
          envelope,
          { ...syntheticContext, resourceId: "pay-lain" },
          keyRing,
        ),
      ).toThrow(VaultDecryptionError);
    } finally {
      keyRing.destroy();
    }
  });

  it("B8. [NEGATIF] menolak kunci yang tidak dikenal atau sudah kedaluwarsa (fail-closed)", () => {
    const keyA = KeyRingManager.createInitial({
      ttlDays: 1,
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    const keyB = KeyRingManager.createInitial();

    try {
      const envelope = encryptVaultRecord(
        "data-uji",
        syntheticContext,
        keyA,
        new Date("2026-01-01T12:00:00.000Z"),
      );

      // Unknown key in a different key ring
      expect(() =>
        decryptVaultRecord(envelope, syntheticContext, keyB),
      ).toThrow(KeyNotFoundError);

      // Expired active key cannot encrypt new data
      expect(() =>
        encryptVaultRecord(
          "data-baru",
          syntheticContext,
          keyA,
          new Date("2026-01-03T00:00:00.000Z"),
        ),
      ).toThrow(KeyExpiredError);
    } finally {
      keyA.destroy();
      keyB.destroy();
    }
  });

  it("B9. memuat keyring valid dari env dan [NEGATIF] menolak konfigurasi env tidak valid", () => {
    const source = KeyRingManager.createInitial();
    const exportedConfig = source.exportConfigForSecretStore();
    source.destroy();

    process.env.STOKVAULT_VAULT_KEYRING = JSON.stringify(exportedConfig);
    const loaded = KeyRingManager.fromEnv();
    try {
      const sealed = encryptVaultRecord("ok-from-env", syntheticContext, loaded);
      expect(decryptVaultRecord(sealed, syntheticContext, loaded)).toBe("ok-from-env");
    } finally {
      loaded.destroy();
    }

    // Two ACTIVE keys must be rejected
    const second = KeyRingManager.createInitial().exportConfigForSecretStore().keys[0];
    process.env.STOKVAULT_VAULT_KEYRING = JSON.stringify({
      schemaVersion: 1,
      keys: [
        exportedConfig.keys[0],
        { ...second, version: 2, status: "ACTIVE" },
      ],
    });
    expect(() => KeyRingManager.fromEnv()).toThrow(InvalidKeyRingError);

    // Malformed JSON must be rejected
    process.env.STOKVAULT_VAULT_KEYRING = "{not-json";
    expect(() => KeyRingManager.fromEnv()).toThrow(InvalidKeyRingError);

    // Missing env must be rejected
    delete process.env.STOKVAULT_VAULT_KEYRING;
    expect(() => KeyRingManager.fromEnv()).toThrow(InvalidKeyRingError);
  });
});
