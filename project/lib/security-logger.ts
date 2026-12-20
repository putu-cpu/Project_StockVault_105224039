/**
 * Structured NDJSON security event logger for StokVault (sec-0.3).
 *
 * Guarantees:
 * - UTC ISO-8601 timestamps for correlation with Nginx, PostgreSQL, and host syslog.
 * - Automatic redaction of sensitive keys (passwords, tokens, cookies, PEM keys, keyHex).
 * - Never throws so logging cannot break request handling.
 */

export type SecurityEventSeverity = "INFO" | "WARN" | "HIGH" | "CRITICAL";

export type SecurityEventType =
  | "auth_login_success"
  | "auth_login_failed"
  | "auth_session_denied"
  | "rbac_access_denied"
  | "idor_object_not_found"
  | "validation_rejected"
  | "signature_verification_failed"
  | "vault_key_rotated"
  | "vault_key_revoked"
  | "vault_access_denied"
  | "suspicious_request";

export interface SecurityEventInput {
  event_type: SecurityEventType;
  severity: SecurityEventSeverity;
  request_id?: string;
  src_ip?: string;
  actor_id?: string | null;
  actor_role?: string | null;
  method?: string;
  path?: string;
  status?: number;
  outcome: "allow" | "deny" | "error" | "alert";
  reason?: string;
  metadata?: Record<string, unknown>;
}

const REDACTED_KEY_PATTERN =
  /(password|secret|token|cookie|authorization|private.?key|keyhex|keyring|pem|passphrase|session)/i;

function sanitizeMetadata(
  input?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEY_PATTERN.test(key)) {
      output[key] = "[REDACTED]";
      continue;
    }
    if (typeof value === "string" && value.length > 256) {
      output[key] = `${value.slice(0, 256)}...[truncated]`;
      continue;
    }
    output[key] = value;
  }
  return output;
}

export function extractClientIp(request?: Request): string {
  if (!request) return "unknown";
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export function logSecurityEvent(event: SecurityEventInput): void {
  try {
    const record = {
      timestamp: new Date().toISOString(),
      service: "stokvault-app",
      event_type: event.event_type,
      severity: event.severity,
      request_id: event.request_id ?? null,
      src_ip: event.src_ip ?? "unknown",
      actor_id: event.actor_id ?? null,
      actor_role: event.actor_role ?? null,
      method: event.method ?? null,
      path: event.path ?? null,
      status: event.status ?? null,
      outcome: event.outcome,
      reason: event.reason ?? null,
      ...(event.metadata ? { metadata: sanitizeMetadata(event.metadata) } : {}),
    };

    const line = JSON.stringify(record);
    if (event.severity === "HIGH" || event.severity === "CRITICAL") {
      console.error(line);
    } else {
      console.log(line);
    }
  } catch {
    // Fail-safe: logging failure must never crash application flows.
  }
}
