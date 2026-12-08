import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it, vi } from "vitest";
import { installErrorHandling } from "../src/lib/http-errors.js";

function buildApp(isProduction: boolean) {
  const log = vi.fn();
  const app = new Hono();
  installErrorHandling(app, { isProduction, log });
  app.get("/boom", () => {
    throw new Error("db password is hunter2");
  });
  app.get("/teapot", () => {
    throw new HTTPException(418, { message: "I am a teapot." });
  });
  app.get("/ok", (c) => c.json({ ok: true }));
  return { app, log };
}

describe("installErrorHandling", () => {
  it("adds an X-Request-Id header to every response", async () => {
    const { app } = buildApp(true);
    const res = await app.request("/ok");
    expect(res.headers.get("X-Request-Id")).toMatch(/^[\w-]{8,}$/);
  });

  it("echoes a well-formed incoming request id", async () => {
    const { app } = buildApp(true);
    const res = await app.request("/ok", { headers: { "X-Request-Id": "trace-abc-123" } });
    expect(res.headers.get("X-Request-Id")).toBe("trace-abc-123");
  });

  it("replaces a malformed incoming request id", async () => {
    const { app } = buildApp(true);
    const res = await app.request("/ok", { headers: { "X-Request-Id": "bad id <script>" } });
    expect(res.headers.get("X-Request-Id")).not.toContain(" ");
  });

  it("returns JSON 404 with the request id", async () => {
    const { app } = buildApp(true);
    const res = await app.request("/missing");
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({ error: "Not found.", requestId: res.headers.get("X-Request-Id") });
  });

  it("hides error details in production and logs them with the request id", async () => {
    const { app, log } = buildApp(true);
    const res = await app.request("/boom");
    expect(res.status).toBe(500);
    const requestId = res.headers.get("X-Request-Id");
    const body = await res.json();
    expect(body).toEqual({ error: "Internal server error.", requestId });
    expect(JSON.stringify(body)).not.toContain("hunter2");
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain(requestId);
    expect(log.mock.calls[0]![1]).toBeInstanceOf(Error);
  });

  it("includes the message and stack outside production", async () => {
    const { app } = buildApp(false);
    const res = await app.request("/boom");
    const body = await res.json();
    expect(body.detail).toBe("db password is hunter2");
    expect(body.stack).toContain("Error");
  });

  it("keeps the status and message of HTTP exceptions", async () => {
    const { app, log } = buildApp(true);
    const res = await app.request("/teapot");
    expect(res.status).toBe(418);
    expect(await res.json()).toEqual({ error: "I am a teapot.", requestId: res.headers.get("X-Request-Id") });
    expect(log).not.toHaveBeenCalled();
  });
});
