import { describe, expect, it, vi } from "vitest";
import { ApiError, FestitaClient, type TokenStore } from "../src/index.js";

describe("@festita/api-client", () => {
  it("signs in via Better Auth, captures set-auth-token, and attaches bearer token to API calls", async () => {
    let token: string | null = null;

    const tokenStore: TokenStore = {
      getAccessToken: () => token,
      setTokens: (a) => {
        token = a;
      },
      clearTokens: () => {
        token = null;
      },
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: "ba-session-token",
            user: { id: "u1", email: "marina@festita.com", name: "Marina Costa" },
          }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              "set-auth-token": "ba-session-token",
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: {
              id: "u1",
              email: "marina@festita.com",
              handle: "marina",
              displayName: "Marina Costa",
              avatarUrl: "/avatars/marina.jpg",
              bio: null,
              homeCity: "São Paulo",
              calendarToken: "cal_1",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
      );

    const client = new FestitaClient({
      baseUrl: "http://localhost:4000",
      tokenStore,
      fetchImpl: fetchMock,
    });

    const result = await client.login({ email: "marina@festita.com", password: "festita1234" });
    expect(result.user.handle).toBe("marina");
    expect(result.user.avatarUrl).toBe("/avatars/marina.jpg");
    expect(token).toBe("ba-session-token");
    expect(client.resolveMediaUrl(result.user.avatarUrl)).toBe("http://localhost:4000/avatars/marina.jpg");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:4000/api/auth/sign-in/email");
  });

  it("throws structured ApiError on server error responses", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Event not found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );

    const client = new FestitaClient({ baseUrl: "http://localhost:4000", fetchImpl: fetchMock });
    await expect(client.getEvent("missing")).rejects.toMatchObject({
      name: "ApiError",
      status: 404,
      message: "Event not found",
    });
    expect(ApiError).toBeDefined();
  });
});
