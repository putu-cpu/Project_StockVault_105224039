import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { z } from "zod";
import { KEY_ALGORITHM, KEY_BYTES, type KeyRingManager } from "./key-manager";

const IV_BYTES = 12; // 96-bit nonce recommended for AES-GCM (NIST SP 800-38D)
const SALT_BYTES = 16; // 128-bit random salt per record for HKDF-SHA256
const AUTH_TAG_BYTES = 16; // 128-bit full authentication tag
const HKDF_DOMAIN = "StokVault:consignment-vault-dek:v1";
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

export const VaultResourceTypeSchema = z.enum([
  "PAYMENT_RECEIPT",
  "INVOICE_NOTE",
  "CONTRACT_ATTACHMENT",
]);
export type VaultResourceType = z.infer<typeof VaultResourceTypeSchema>;

export const VaultContextSchema = z.strictObject({
  hotelId: z.string().trim().min(1).max(128),
  resourceType: VaultResourceTypeSchema,
  resourceId: z.string().trim().min(1).max(128),
});
export type VaultContext = z.infer<typeof VaultContextSchema>;

export const EncryptedVaultEnvelopeSchema = z.strictObject({
  version: z.literal(1),
  algorithm: z.literal(KEY_ALGORITHM),
  keyId: z.string().trim().min(3).max(128),
  keyVersion: z.number().int().positive().safe(),
  salt: z.string().min(20).max(32).regex(BASE64_PATTERN),
  iv: z.string().min(16).max(24).regex(BASE64_PATTERN),
  authTag: z.string().min(20).max(32).regex(BASE64_PATTERN),
  ciphertext: z.string().min(1).regex(BASE64_PATTERN),
  aad: z.string().min(1).max(512),
  encryptedAt: z.string().datetime({ offset: true }),
});
export type EncryptedVaultEnvelope = z.infer<
  typeof EncryptedVaultEnvelopeSchema
>;

export class VaultDecryptionError extends Error {
  constructor(message = "Failed to decrypt or authenticate vault record.") {
    super(message);
    this.name = "VaultDecryptionError";
  }
}

function buildAad(context: VaultContext, keyId: string, keyVersion: number): string {
  return `${context.hotelId}:${context.resourceType}:${context.resourceId}:${keyId}:v${keyVersion}`;
}

function deriveRecordKey(
  masterKey: Buffer,
  salt: Buffer,
  context: VaultContext,
  keyId: string,
  keyVersion: number,
): Buffer {
  const info = Buffer.from(
    [
      HKDF_DOMAIN,
      context.hotelId,
      context.resourceType,
      context.resourceId,
      keyId,
      `v${keyVersion}`,
    ].join("\0"),
    "utf8",
  );
  const derived = hkdfSync("sha256", masterKey, salt, info, KEY_BYTES);
  return Buffer.from(derived);
}

/**
 * Encrypts sensitive consignment data (e.g., payment receipt metadata or contract notes)
 * using a per-record HKDF-SHA256 derived key and AES-256-GCM AEAD with strict AAD binding.
 */
export function encryptVaultRecord(
  plaintext: string,
  contextInput: VaultContext,
  keyRing: KeyRingManager,
  now = new Date(),
): EncryptedVaultEnvelope {
  const context = VaultContextSchema.parse(contextInput);
  if (plaintext.length === 0) {
    throw new Error("Plaintext payload must not be empty.");
  }

  const { metadata, keyMaterial } = keyRing.getActiveKey(now);
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const dek = deriveRecordKey(
    keyMaterial,
    salt,
    context,
    metadata.keyId,
    metadata.version,
  );
  const aad = buildAad(context, metadata.keyId, metadata.version);

  try {
    const cipher = createCipheriv("aes-256-gcm", dek, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(aad, "utf8"));

    const encrypted = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return {
      version: 1,
      algorithm: KEY_ALGORITHM,
      keyId: metadata.keyId,
      keyVersion: metadata.version,
      salt: salt.toString("base64"),
      iv: iv.toString("base64"),
      authTag: authTag.toString("base64"),
      ciphertext: encrypted.toString("base64"),
      aad,
      encryptedAt: now.toISOString(),
    };
  } finally {
    dek.fill(0);
    keyMaterial.fill(0);
  }
}

/**
 * Decrypts and authenticates an encrypted vault envelope using the expected tenant/resource context.
 * Fails closed on wrong context (cross-tenant AAD mismatch), tampered bytes, unknown key, or revoked key.
 */
export function decryptVaultRecord(
  envelopeInput: unknown,
  contextInput: VaultContext,
  keyRing: KeyRingManager,
): string {
  const context = VaultContextSchema.parse(contextInput);
  const parsedEnvelope = EncryptedVaultEnvelopeSchema.safeParse(envelopeInput);
  if (!parsedEnvelope.success) {
    throw new VaultDecryptionError("Invalid encrypted vault envelope format.");
  }

  const envelope = parsedEnvelope.data;
  const expectedAad = buildAad(context, envelope.keyId, envelope.keyVersion);
  if (envelope.aad !== expectedAad) {
    throw new VaultDecryptionError("Vault context (AAD) mismatch.");
  }

  const salt = Buffer.from(envelope.salt, "base64");
  const iv = Buffer.from(envelope.iv, "base64");
  const authTag = Buffer.from(envelope.authTag, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");

  if (
    salt.length !== SALT_BYTES ||
    iv.length !== IV_BYTES ||
    authTag.length !== AUTH_TAG_BYTES ||
    ciphertext.length === 0
  ) {
    throw new VaultDecryptionError("Malformed cryptographic envelope parameters.");
  }

  // Propagates KeyNotFoundError / KeyRevokedError explicitly (fail-closed).
  const { metadata, keyMaterial } = keyRing.getKeyForDecryption(envelope.keyId);
  if (metadata.version !== envelope.keyVersion) {
    keyMaterial.fill(0);
    throw new VaultDecryptionError("Envelope key version does not match key ring.");
  }

  const dek = deriveRecordKey(
    keyMaterial,
    salt,
    context,
    envelope.keyId,
    envelope.keyVersion,
  );

  try {
    const decipher = createDecipheriv("aes-256-gcm", dek, iv, {
      authTagLength: AUTH_TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(expectedAad, "utf8"));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new VaultDecryptionError("Authentication tag verification failed.");
  } finally {
    dek.fill(0);
    keyMaterial.fill(0);
  }
}

/**
 * Re-encrypts an existing record (e.g., encrypted under a ROTATED key)
 * under the current ACTIVE key with fresh HKDF salt and GCM IV.
 */
export function reEncryptVaultRecord(
  envelopeInput: unknown,
  contextInput: VaultContext,
  keyRing: KeyRingManager,
  now = new Date(),
): EncryptedVaultEnvelope {
  const plaintext = decryptVaultRecord(envelopeInput, contextInput, keyRing);
  return encryptVaultRecord(plaintext, contextInput, keyRing, now);
}

/**
 * Convenience helpers for encrypting/decrypting structured JSON objects safely.
 */
export function encryptVaultJson<T>(
  data: T,
  context: VaultContext,
  keyRing: KeyRingManager,
  now = new Date(),
): EncryptedVaultEnvelope {
  return encryptVaultRecord(JSON.stringify(data), context, keyRing, now);
}

export function decryptVaultJson<T>(
  envelope: unknown,
  context: VaultContext,
  keyRing: KeyRingManager,
  schema: z.ZodType<T>,
): T {
  const plaintext = decryptVaultRecord(envelope, context, keyRing);
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new VaultDecryptionError("Decrypted vault payload is not valid JSON.");
  }
  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    throw new VaultDecryptionError("Decrypted vault payload failed schema validation.");
  }
  return validated.data;
}
