import type { Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { requestId } from "hono/request-id";

export interface ErrorHandlingOptions {
  isProduction: boolean;
  /** Server-side sink for unexpected errors (defaults to console.error). */
  log?: (message: string, error: unknown) => void;
}

function currentRequestId(c: Context): string | undefined {
  return (c.get as (key: string) => string | undefined)("requestId");
}

/**
 * Tags every request with an `X-Request-Id` (honouring a well-formed incoming one) and
 * turns 404s and thrown errors into consistent JSON. Unexpected errors are logged with
 * the request id; production responses never carry messages or stack traces.
 */
export function installErrorHandling(app: Hono, options: ErrorHandlingOptions) {
  const log = options.log ?? ((message, error) => console.error(message, error));

  app.use("*", requestId({ limitLength: 128 }));

  app.notFound((c) => c.json({ error: "Not found.", requestId: currentRequestId(c) }, 404));

  app.onError((err, c) => {
    const id = currentRequestId(c);
    if (err instanceof HTTPException && err.status < 500) {
      return c.json({ error: err.message || "Request failed.", requestId: id }, err.status);
    }
    log(`[festita-api] ${c.req.method} ${c.req.path} failed (requestId=${id ?? "-"})`, err);
    const status = err instanceof HTTPException ? err.status : 500;
    if (options.isProduction) {
      return c.json({ error: "Internal server error.", requestId: id }, status);
    }
    return c.json(
      {
        error: "Internal server error.",
        requestId: id,
        detail: err.message,
        stack: err.stack,
      },
      status,
    );
  });
}
