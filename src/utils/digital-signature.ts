import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
  verify as cryptoVerify,
} from "node:crypto";
import { z } from "zod";
import {
  TransactionPayloadSchema,
  type TransactionPayload,
} from "./crypto";

const NONCE_BYTES = 16;
const NONCE_HEX_PATTERN = /^[a-fA-F0-9]{32}$/;
const SIGNATURE_DOMAIN_SEPARATOR = "StokVault:delivery-lock-ed25519:v3";
const FINGERPRINT_HEX_PATTERN = /^[a-f0-9]{64}$/;
const BASE64_SIGNATURE_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export const DIGITAL_SIGNATURE_ALGORITHM = "Ed25519" as const;

export const SignerRoleSchema = z.enum(["BUYER", "SELLER", "SYSTEM"]);
export type SignerRole = z.infer<typeof SignerRoleSchema>;

export const DigitalSignatureEnvelopeSchema = z.strictObject({
  version: z.literal(3),
  algorithm: z.literal(DIGITAL_SIGNATURE_ALGORITHM),
  keyId: z.string().trim().min(1).max(128),
  publicKeyFingerprint: z.string().regex(FINGERPRINT_HEX_PATTERN),
  signerRole: SignerRoleSchema,
  signerHotelId: z.string().trim().min(1).max(128),
  nonce: z.string().regex(NONCE_HEX_PATTERN),
  aad: z.string().min(1).max(512),
  signedAt: z.string().datetime({ offset: true }),
  payloadDigest: z.string().regex(FINGERPRINT_HEX_PATTERN),
  signature: z
    .string()
    .min(80)
    .max(128)
    .regex(BASE64_SIGNATURE_PATTERN),
});

export type DigitalSignatureEnvelope = z.infer<
  typeof DigitalSignatureEnvelopeSchema
>;

export interface Ed25519KeyPair {
  keyId: string;
  algorithm: typeof DIGITAL_SIGNATURE_ALGORITHM;
  publicKeyPem: string;
  privateKeyPem: string;
  publicKeyFingerprint: string;
  createdAt: string;
}

export interface PublicKeyRegistryEntry {
  publicKeyPem: string;
  status: "ACTIVE" | "ROTATED" | "REVOKED";
  hotelId?: string;
}

export type PublicKeyRegistry = Record<string, PublicKeyRegistryEntry>;

export interface SignDeliveryOptions {
  privateKeyPem?: string;
  keyId?: string;
  signerRole?: SignerRole;
  customNonce?: string;
  signedAt?: string;
}

export interface VerificationResult {
  valid: boolean;
  reason?:
    | "invalid_payload"
    | "invalid_envelope"
    | "unsupported_algorithm"
    | "aad_mismatch"
    | "signer_hotel_mismatch"
    | "payload_digest_mismatch"
    | "unknown_key_id"
    | "key_revoked"
    | "key_hotel_mismatch"
    | "fingerprint_mismatch"
    | "invalid_public_key"
    | "invalid_signature";
  keyId?: string;
  algorithm?: string;
}

function createAad(payload: TransactionPayload): string {
  return `${payload.hotelId}:${payload.timestamp}:${payload.transactionId}`;
}

export function canonicalizeDeliveryPayload(
  payload: TransactionPayload,
): string {
  return JSON.stringify({
    transactionId: payload.transactionId,
    hotelId: payload.hotelId,
    timestamp: payload.timestamp,
    totalItems: payload.totalItems,
    itemsJson: payload.itemsJson,
  });
}

export function computePayloadDigest(payload: TransactionPayload): string {
  return createHash("sha256")
    .update(SIGNATURE_DOMAIN_SEPARATOR)
    .update("\0payload\0")
    .update(canonicalizeDeliveryPayload(payload))
    .digest("hex");
}

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  const keyObject = createPublicKey(publicKeyPem);
  if (keyObject.asymmetricKeyType !== "ed25519") {
    throw new Error("Public key must use the Ed25519 algorithm.");
  }
  const spkiDer = keyObject.export({ type: "spki", format: "der" });
  return createHash("sha256").update(spkiDer).digest("hex");
}

function derivePublicKeyPemFromPrivate(privateKeyPem: string): string {
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Private key must use the Ed25519 algorithm.");
  }
  return createPublicKey(privateKey)
    .export({ type: "spki", format: "pem" })
    .toString();
}

function buildSigningMessage(
  payload: TransactionPayload,
  nonce: string,
  aad: string,
  keyId: string,
  signerRole: SignerRole,
  signedAt: string,
  payloadDigest: string,
): Buffer {
  return Buffer.from(
    [
      SIGNATURE_DOMAIN_SEPARATOR,
      keyId,
      signerRole,
      payload.hotelId,
      signedAt,
      nonce,
      aad,
      payloadDigest,
      canonicalizeDeliveryPayload(payload),
    ].join("\0"),
    "utf8",
  );
}

/**
 * Generates a fresh Ed25519 key pair in PEM format (SPKI public, PKCS8 private).
 * Used for provisioning new signing identities and synthetic test fixtures.
 */
export function generateEd25519KeyPair(keyId?: string): Ed25519KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const privateKeyPem = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();
  const publicKeyFingerprint = computePublicKeyFingerprint(publicKeyPem);
  const resolvedKeyId =
    keyId?.trim() || `ed25519-${publicKeyFingerprint.slice(0, 12)}`;

  return {
    keyId: resolvedKeyId,
    algorithm: DIGITAL_SIGNATURE_ALGORITHM,
    publicKeyPem,
    privateKeyPem,
    publicKeyFingerprint,
    createdAt: new Date().toISOString(),
  };
}

function resolveSigningPrivateKey(options: SignDeliveryOptions): {
  privateKeyPem: string;
  keyId: string;
} {
  const rawPem =
    options.privateKeyPem ?? process.env.STOKVAULT_SIGNING_PRIVATE_KEY_PEM;
  if (!rawPem || rawPem.trim().length === 0) {
    throw new Error(
      "STOKVAULT_SIGNING_PRIVATE_KEY_PEM is required to sign delivery records.",
    );
  }

  // Support escaped newlines when loaded from single-line .env variables.
  const privateKeyPem = rawPem.includes("\\n")
    ? rawPem.replace(/\\n/g, "\n")
    : rawPem;

  const keyId =
    options.keyId?.trim() ||
    process.env.STOKVAULT_SIGNING_KEY_ID?.trim() ||
    "hotel-signer-default";

  return { privateKeyPem, keyId };
}

/**
 * Signs a validated delivery lock payload with an Ed25519 private key.
 * Fails closed when the payload, nonce, or private key is invalid or missing.
 */
export function signDeliveryPayload(
  payload: unknown,
  options: SignDeliveryOptions = {},
): DigitalSignatureEnvelope {
  const validatedPayload = TransactionPayloadSchema.parse(payload);
  const signerRole = SignerRoleSchema.parse(options.signerRole ?? "BUYER");
  const nonce = options.customNonce ?? randomBytes(NONCE_BYTES).toString("hex");

  if (!NONCE_HEX_PATTERN.test(nonce)) {
    throw new Error("Nonce must be a 128-bit hexadecimal value.");
  }

  const signedAt = options.signedAt ?? new Date().toISOString();
  z.string().datetime({ offset: true }).parse(signedAt);

  const { privateKeyPem, keyId } = resolveSigningPrivateKey(options);
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== "ed25519") {
    throw new Error("Signing private key must be an Ed25519 key.");
  }

  const publicKeyPem = derivePublicKeyPemFromPrivate(privateKeyPem);
  const publicKeyFingerprint = computePublicKeyFingerprint(publicKeyPem);
  const aad = createAad(validatedPayload);
  const payloadDigest = computePayloadDigest(validatedPayload);
  const message = buildSigningMessage(
    validatedPayload,
    nonce,
    aad,
    keyId,
    signerRole,
    signedAt,
    payloadDigest,
  );

  // Ed25519 uses null digest because it defines its own SHA-512 internal hashing (RFC 8032).
  const signatureBytes = cryptoSign(null, message, privateKey);

  return {
    version: 3,
    algorithm: DIGITAL_SIGNATURE_ALGORITHM,
    keyId,
    publicKeyFingerprint,
    signerRole,
    signerHotelId: validatedPayload.hotelId,
    nonce,
    aad,
    signedAt,
    payloadDigest,
    signature: signatureBytes.toString("base64"),
  };
}

/**
 * Safely parses a stored JSON string into an Ed25519 DigitalSignatureEnvelope.
 * Returns null for legacy HMAC packages or malformed JSON (prevents downgrade).
 */
export function parseSignatureEnvelope(
  rawValue: string | null | undefined,
): DigitalSignatureEnvelope | null {
  if (!rawValue) return null;
  try {
    const parsed: unknown = JSON.parse(rawValue);
    const result = DigitalSignatureEnvelopeSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/**
 * Verifies an Ed25519 delivery signature using ONLY the public key (or a public key registry).
 * Always fails closed (returns { valid: false, reason }) on any mismatch or corruption.
 */
export function verifyDeliverySignatureDetailed(
  payload: unknown,
  envelopeData: unknown,
  publicKeyOrRegistry: string | PublicKeyRegistry,
): VerificationResult {
  const validatedPayload = TransactionPayloadSchema.safeParse(payload);
  if (!validatedPayload.success) {
    return { valid: false, reason: "invalid_payload" };
  }

  // Explicitly detect legacy HMAC or unsupported algorithm envelopes to avoid downgrade confusion.
  if (
    typeof envelopeData === "object" &&
    envelopeData !== null &&
    "algorithm" in envelopeData &&
    (envelopeData as { algorithm?: unknown }).algorithm !==
      DIGITAL_SIGNATURE_ALGORITHM
  ) {
    return {
      valid: false,
      reason: "unsupported_algorithm",
      algorithm: String((envelopeData as { algorithm?: unknown }).algorithm),
    };
  }
  if (
    typeof envelopeData === "object" &&
    envelopeData !== null &&
    "authTag" in envelopeData &&
    !("signature" in envelopeData)
  ) {
    return {
      valid: false,
      reason: "unsupported_algorithm",
      algorithm: "HMAC-SHA256-legacy",
    };
  }

  const validatedEnvelope =
    DigitalSignatureEnvelopeSchema.safeParse(envelopeData);
  if (!validatedEnvelope.success) {
    return { valid: false, reason: "invalid_envelope" };
  }

  const env = validatedEnvelope.data;
  const data = validatedPayload.data;

  const expectedAad = createAad(data);
  if (env.aad !== expectedAad) {
    return { valid: false, reason: "aad_mismatch", keyId: env.keyId };
  }

  if (env.signerHotelId !== data.hotelId) {
    return { valid: false, reason: "signer_hotel_mismatch", keyId: env.keyId };
  }

  const expectedDigest = computePayloadDigest(data);
  if (env.payloadDigest !== expectedDigest) {
    return { valid: false, reason: "payload_digest_mismatch", keyId: env.keyId };
  }

  let publicKeyPem: string;
  if (typeof publicKeyOrRegistry === "string") {
    publicKeyPem = publicKeyOrRegistry.includes("\\n")
      ? publicKeyOrRegistry.replace(/\\n/g, "\n")
      : publicKeyOrRegistry;
  } else {
    const entry = publicKeyOrRegistry[env.keyId];
    if (!entry) {
      return { valid: false, reason: "unknown_key_id", keyId: env.keyId };
    }
    if (entry.status === "REVOKED") {
      return { valid: false, reason: "key_revoked", keyId: env.keyId };
    }
    if (entry.hotelId && entry.hotelId !== data.hotelId) {
      return { valid: false, reason: "key_hotel_mismatch", keyId: env.keyId };
    }
    publicKeyPem = entry.publicKeyPem;
  }

  let publicKey;
  let fingerprint: string;
  try {
    publicKey = createPublicKey(publicKeyPem);
    if (publicKey.asymmetricKeyType !== "ed25519") {
      return { valid: false, reason: "invalid_public_key", keyId: env.keyId };
    }
    fingerprint = computePublicKeyFingerprint(publicKeyPem);
  } catch {
    return { valid: false, reason: "invalid_public_key", keyId: env.keyId };
  }

  if (fingerprint !== env.publicKeyFingerprint) {
    return { valid: false, reason: "fingerprint_mismatch", keyId: env.keyId };
  }

  const message = buildSigningMessage(
    data,
    env.nonce,
    env.aad,
    env.keyId,
    env.signerRole,
    env.signedAt,
    env.payloadDigest,
  );

  const signatureBuffer = Buffer.from(env.signature, "base64");
  if (signatureBuffer.length !== 64) {
    return { valid: false, reason: "invalid_signature", keyId: env.keyId };
  }

  try {
    const ok = cryptoVerify(null, message, publicKey, signatureBuffer);
    return ok
      ? { valid: true, keyId: env.keyId, algorithm: env.algorithm }
      : { valid: false, reason: "invalid_signature", keyId: env.keyId };
  } catch {
    return { valid: false, reason: "invalid_signature", keyId: env.keyId };
  }
}

export function verifyDeliverySignature(
  payload: unknown,
  envelopeData: unknown,
  publicKeyOrRegistry: string | PublicKeyRegistry,
): boolean {
  return verifyDeliverySignatureDetailed(
    payload,
    envelopeData,
    publicKeyOrRegistry,
  ).valid;
}
