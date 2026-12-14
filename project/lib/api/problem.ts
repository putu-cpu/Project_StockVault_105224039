import type { ZodError, ZodType } from "zod";
import { productIdSchema } from "../validations";

export const PROBLEM_CONTENT_TYPE = "application/problem+json";

export interface ProblemFieldError {
  field: string;
  message: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance?: string;
  errors?: ProblemFieldError[];
}

export function createProblemResponse(
  problemDetails: ProblemDetails,
  extraHeaders?: HeadersInit,
): Response {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", PROBLEM_CONTENT_TYPE);

  return new Response(JSON.stringify(problemDetails), {
    status: problemDetails.status,
    headers,
  });
}

export function problem(
  status: number,
  title: string,
  detail: string,
  instance?: string,
  extraHeaders?: HeadersInit,
): Response {
  const slugByStatus: Record<number, string> = {
    400: "bad-request",
    401: "unauthorized",
    403: "forbidden",
    404: "not-found",
    409: "conflict",
    422: "validation-error",
  };
  const slug = slugByStatus[status] ?? `http-${status}`;

  return createProblemResponse(
    {
      type: `https://lockfaktur.local/problems/${slug}`,
      title,
      status,
      detail,
      ...(instance ? { instance } : {}),
    },
    extraHeaders,
  );
}

export function formatZodErrors(error: ZodError): ProblemFieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "_root",
    message: issue.message,
  }));
}

export function invalidJsonProblem(instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/invalid-json",
    title: "Malformed JSON payload",
    status: 400,
    detail: "Request body must be valid JSON.",
    ...(instance ? { instance } : {}),
  });
}

export function invalidQueryProblem(error: ZodError, instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/invalid-query",
    title: "Invalid query parameters",
    status: 400,
    detail: "One or more query parameters are invalid.",
    ...(instance ? { instance } : {}),
    errors: formatZodErrors(error),
  });
}

export function invalidIdProblem(error?: ZodError, instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/invalid-id",
    title: "Invalid resource identifier",
    status: 400,
    detail: "The provided resource ID format is invalid.",
    ...(instance ? { instance } : {}),
    ...(error ? { errors: formatZodErrors(error) } : {}),
  });
}

export function validationProblem(error: ZodError, instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/validation-error",
    title: "Unprocessable Entity",
    status: 422,
    detail: "Request payload failed validation.",
    ...(instance ? { instance } : {}),
    errors: formatZodErrors(error),
  });
}

export function notFoundProblem(
  detail = "The requested resource was not found.",
  instance?: string,
): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/not-found",
    title: "Resource not found",
    status: 404,
    detail,
    ...(instance ? { instance } : {}),
  });
}

export function conflictProblem(detail: string, instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/conflict",
    title: "Resource conflict",
    status: 409,
    detail,
    ...(instance ? { instance } : {}),
  });
}

export function methodNotAllowedProblem(
  allowedMethods: string[],
  instance?: string,
): Response {
  const allow = allowedMethods.join(", ");
  return createProblemResponse(
    {
      type: "https://lockfaktur.local/problems/method-not-allowed",
      title: "Method Not Allowed",
      status: 405,
      detail: `Method is not supported for this endpoint. Allowed methods: ${allow}.`,
      ...(instance ? { instance } : {}),
    },
    { Allow: allow },
  );
}

export function internalErrorProblem(instance?: string): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/internal-error",
    title: "Internal Server Error",
    status: 500,
    detail: "An unexpected error occurred while processing the request.",
    ...(instance ? { instance } : {}),
  });
}

export function serviceUnavailableProblem(
  detail = "Layanan cuaca belum dapat dihubungi. Coba lagi beberapa saat.",
  instance?: string,
): Response {
  return createProblemResponse({
    type: "https://lockfaktur.local/problems/service-unavailable",
    title: "Service Unavailable",
    status: 503,
    detail,
    ...(instance ? { instance } : {}),
  });
}

export async function parseJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const instance = getRequestPathname(request);

  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return { ok: false, response: invalidJsonProblem(instance) };
  }
}

export function parseIdParam(
  rawId: string,
  schema: ZodType<string> = productIdSchema,
  instance?: string,
): { ok: true; id: string } | { ok: false; response: Response } {
  const parsed = schema.safeParse(rawId);
  if (!parsed.success) {
    return { ok: false, response: invalidIdProblem(parsed.error, instance) };
  }
  return { ok: true, id: parsed.data };
}

export function getRequestPathname(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "";
  }
}
