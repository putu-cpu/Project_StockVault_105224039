import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";

export const KEY_BYTES = 32;
export const KEY_ALGORITHM = "AES-256-GCM+HKDF-SHA256" as const;
const KEY_HEX_PATTERN = /^[a-fA-F0-9]{64}$/;
const DEFAULT_TTL_DAYS = 90;

export const KeyStatusSchema = z.enum(["ACTIVE", "ROTATED", "REVOKED"]);
export type KeyStatus = z.infer<typeof KeyStatusSchema>;

export const StoredKeyEntrySchema = z.strictObject({
  keyId: z.string().trim().min(3).max(128),
  version: z.number().int().positive().safe(),
  algorithm: z.literal(KEY_ALGORITHM),
  status: KeyStatusSchema,
  keyHex: z.string().regex(KEY_HEX_PATTERN),
  createdAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }).optional(),
  rotatedAt: z.string().datetime({ offset: true }).optional(),
  revokedAt: z.string().datetime({ offset: true }).optional(),
  revocationReason: z.string().trim().min(1).max(256).optional(),
});

export type StoredKeyEntry = z.infer<typeof StoredKeyEntrySchema>;

export const KeyRingConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  keys: z.array(StoredKeyEntrySchema).min(1),
});

export type KeyRingConfig = z.infer<typeof KeyRingConfigSchema>;

/**
 * Public, non-sensitive key metadata safe for audit logs, UI tables, and telemetry.
 * Never contains key material (`keyHex`).
 */
export interface PublicKeyMetadata {
  keyId: string;
  version: number;
  algorithm: typeof KEY_ALGORITHM;
  status: KeyStatus;
  keyFingerprint: string;
  createdAt: string;
  expiresAt?: string;
  rotatedAt?: string;
  revokedAt?: string;
  revocationReason?: string;
}

export class KeyNotFoundError extends Error {
  constructor(keyId: string) {
    super(`Encryption key '${keyId}' was not found in the key ring.`);
    this.name = "KeyNotFoundError";
  }
}

export class KeyRevokedError extends Error {
  constructor(keyId: string) {
    super(`Encryption key '${keyId}' has been revoked and cannot be used.`);
    this.name = "KeyRevokedError";
  }
}

export class KeyExpiredError extends Error {
  constructor(keyId: string) {
    super(`Encryption key '${keyId}' has expired and must be rotated.`);
    this.name = "KeyExpiredError";
  }
}

export class NoActiveKeyError extends Error {
  constructor() {
    super("No active encryption key is available in the key ring.");
    this.name = "NoActiveKeyError";
  }
}

export class InvalidKeyRingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidKeyRingError";
  }
}

export interface KeyGenerationOptions {
  version: number;
  prefix?: string;
  ttlDays?: number;
  now?: Date;
}

function computeKeyFingerprint(keyBuffer: Buffer): string {
  // Domain-separated SHA-256 commitment for safe identification without exposing the key.
  return createHash("sha256")
    .update("StokVault:vault-key-fingerprint:v1\0")
    .update(keyBuffer)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Generates a fresh 256-bit cryptographically strong key entry using Node CSPRNG.
 */
export function generateKeyEntry(options: KeyGenerationOptions): StoredKeyEntry {
  const { version, prefix = "vault", ttlDays = DEFAULT_TTL_DAYS, now = new Date() } = options;
  if (!Number.isInteger(version) || version < 1) {
    throw new InvalidKeyRingError("Key version must be a positive integer.");
  }
  if (!Number.isFinite(ttlDays) || ttlDays <= 0) {
    throw new InvalidKeyRingError("Key TTL days must be a positive number.");
  }

  const keyBytes = randomBytes(KEY_BYTES);
  const createdAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlDays * 86_400_000).toISOString();
  const keyId = `${prefix}-v${version}-${randomUUID().slice(0, 8)}`;

  const entry: StoredKeyEntry = {
    keyId,
    version,
    algorithm: KEY_ALGORITHM,
    status: "ACTIVE",
    keyHex: keyBytes.toString("hex"),
    createdAt,
    expiresAt,
  };

  keyBytes.fill(0);
  return entry;
}

interface InternalKeyRecord {
  metadata: PublicKeyMetadata;
  material: Buffer;
}

/**
 * Manages the lifecycle of StokVault symmetric master keys (KEK):
 * generation, validated loading, rotation, revocation, and best-effort memory zeroization.
 */
export class KeyRingManager {
  private readonly records = new Map<string, InternalKeyRecord>();

  private constructor(entries: StoredKeyEntry[]) {
    this.validateInvariants(entries);
    for (const entry of entries) {
      const material = Buffer.from(entry.keyHex, "hex");
      const metadata: PublicKeyMetadata = {
        keyId: entry.keyId,
        version: entry.version,
        algorithm: entry.algorithm,
        status: entry.status,
        keyFingerprint: computeKeyFingerprint(material),
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        rotatedAt: entry.rotatedAt,
        revokedAt: entry.revokedAt,
        revocationReason: entry.revocationReason,
      };
      this.records.set(entry.keyId, { metadata, material });
    }
  }

  private validateInvariants(entries: StoredKeyEntry[]): void {
    const seenIds = new Set<string>();
    const seenVersions = new Set<number>();
    let activeCount = 0;

    for (const entry of entries) {
      if (seenIds.has(entry.keyId)) {
        throw new InvalidKeyRingError(`Duplicate keyId detected: '${entry.keyId}'.`);
      }
      if (seenVersions.has(entry.version)) {
        throw new InvalidKeyRingError(`Duplicate key version detected: ${entry.version}.`);
      }
      seenIds.add(entry.keyId);
      seenVersions.add(entry.version);
      if (entry.status === "ACTIVE") {
        activeCount += 1;
      }
    }

    if (activeCount > 1) {
      throw new InvalidKeyRingError("Key ring must contain at most one ACTIVE key.");
    }
  }

  static createInitial(options?: Omit<KeyGenerationOptions, "version">): KeyRingManager {
    const initialEntry = generateKeyEntry({
      version: 1,
      prefix: options?.prefix,
      ttlDays: options?.ttlDays,
      now: options?.now,
    });
    return new KeyRingManager([initialEntry]);
  }

  static fromConfig(config: unknown): KeyRingManager {
    const parsed = KeyRingConfigSchema.safeParse(config);
    if (!parsed.success) {
      throw new InvalidKeyRingError("Invalid key ring configuration schema.");
    }
    return new KeyRingManager(parsed.data.keys);
  }

  /**
   * Loads and validates a key ring JSON blob from an environment variable.
   * Never logs or leaks the secret material in error messages.
   */
  static fromEnv(envVarName = "STOKVAULT_VAULT_KEYRING"): KeyRingManager {
    const raw = process.env[envVarName];
    if (!raw || raw.trim().length === 0) {
      throw new InvalidKeyRingError(
        `Environment variable '${envVarName}' is not configured.`,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      throw new InvalidKeyRingError(
        `Environment variable '${envVarName}' does not contain valid JSON.`,
      );
    }

    return KeyRingManager.fromConfig(parsedJson);
  }

  /**
   * Returns a defensive copy of the current ACTIVE key for new encryption operations.
   */
  getActiveKey(now = new Date()): { metadata: PublicKeyMetadata; keyMaterial: Buffer } {
    for (const record of this.records.values()) {
      if (record.metadata.status === "ACTIVE") {
        if (
          record.metadata.expiresAt &&
          Date.parse(record.metadata.expiresAt) <= now.getTime()
        ) {
          throw new KeyExpiredError(record.metadata.keyId);
        }
        return {
          metadata: { ...record.metadata },
          keyMaterial: Buffer.from(record.material),
        };
      }
    }
    throw new NoActiveKeyError();
  }

  /**
   * Retrieves an ACTIVE or ROTATED key for decryption.
   * Fails closed if the key is unknown or has been REVOKED.
   */
  getKeyForDecryption(keyId: string): { metadata: PublicKeyMetadata; keyMaterial: Buffer } {
    const record = this.records.get(keyId);
    if (!record) {
      throw new KeyNotFoundError(keyId);
    }
    if (record.metadata.status === "REVOKED") {
      throw new KeyRevokedError(keyId);
    }
    return {
      metadata: { ...record.metadata },
      keyMaterial: Buffer.from(record.material),
    };
  }

  /**
   * Rotates the key ring: marks any current ACTIVE key as ROTATED (decrypt-only)
   * and generates a new 256-bit ACTIVE key with an incremented version.
   */
  rotateKey(options?: {
    prefix?: string;
    ttlDays?: number;
    now?: Date;
  }): { previousKeyId: string | null; newKey: PublicKeyMetadata } {
    const now = options?.now ?? new Date();
    const timestamp = now.toISOString();

    let maxVersion = 0;
    let previousKeyId: string | null = null;

    for (const record of this.records.values()) {
      if (record.metadata.version > maxVersion) {
        maxVersion = record.metadata.version;
      }
      if (record.metadata.status === "ACTIVE") {
        record.metadata.status = "ROTATED";
        record.metadata.rotatedAt = timestamp;
        previousKeyId = record.metadata.keyId;
      }
    }

    const nextEntry = generateKeyEntry({
      version: maxVersion + 1,
      prefix: options?.prefix,
      ttlDays: options?.ttlDays,
      now,
    });
    const material = Buffer.from(nextEntry.keyHex, "hex");
    const metadata: PublicKeyMetadata = {
      keyId: nextEntry.keyId,
      version: nextEntry.version,
      algorithm: nextEntry.algorithm,
      status: nextEntry.status,
      keyFingerprint: computeKeyFingerprint(material),
      createdAt: nextEntry.createdAt,
      expiresAt: nextEntry.expiresAt,
    };

    this.records.set(nextEntry.keyId, { metadata, material });

    return {
      previousKeyId,
      newKey: { ...metadata },
    };
  }

  /**
   * Revokes a key permanently so it can no longer be used for encryption or decryption.
   * Performs best-effort zeroization of the revoked key material in memory.
   */
  revokeKey(keyId: string, reason: string, now = new Date()): PublicKeyMetadata {
    const record = this.records.get(keyId);
    if (!record) {
      throw new KeyNotFoundError(keyId);
    }

    const trimmedReason = reason.trim();
    if (trimmedReason.length === 0 || trimmedReason.length > 256) {
      throw new InvalidKeyRingError("Revocation reason must be 1–256 characters.");
    }

    record.metadata.status = "REVOKED";
    record.metadata.revokedAt = now.toISOString();
    record.metadata.revocationReason = trimmedReason;
    record.material.fill(0);

    return { ...record.metadata };
  }

  /**
   * Exports safe metadata sorted by version ascending.
   * Never includes `keyHex` or raw key buffers.
   */
  listMetadata(): PublicKeyMetadata[] {
    return Array.from(this.records.values())
      .map((record) => ({ ...record.metadata }))
      .sort((a, b) => a.version - b.version);
  }

  /**
   * Exports the full key ring config for secure external persistence (e.g., KMS/secret manager).
   * Caller must never commit this output to Git or write it to logs.
   */
  exportConfigForSecretStore(): KeyRingConfig {
    const keys: StoredKeyEntry[] = Array.from(this.records.values())
      .sort((a, b) => a.metadata.version - b.metadata.version)
      .map(({ metadata, material }) => ({
        keyId: metadata.keyId,
        version: metadata.version,
        algorithm: metadata.algorithm,
        status: metadata.status,
        keyHex: material.toString("hex"),
        createdAt: metadata.createdAt,
        ...(metadata.expiresAt ? { expiresAt: metadata.expiresAt } : {}),
        ...(metadata.rotatedAt ? { rotatedAt: metadata.rotatedAt } : {}),
        ...(metadata.revokedAt ? { revokedAt: metadata.revokedAt } : {}),
        ...(metadata.revocationReason
          ? { revocationReason: metadata.revocationReason }
          : {}),
      }));

    return { schemaVersion: 1, keys };
  }

  /**
   * Best-effort cleanup of key material held in memory.
   */
  destroy(): void {
    for (const record of this.records.values()) {
      record.material.fill(0);
    }
    this.records.clear();
  }
}
