/**
 * Minimal, leak-free health check endpoint used by Docker healthcheck and Nginx.
 * Does NOT expose database credentials, environment variables, or stack versions.
 */
export async function GET() {
  return Response.json(
    {
      status: "ok",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
