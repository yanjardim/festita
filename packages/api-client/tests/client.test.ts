import { describe, expect, it, vi } from "vitest";
import { ApiError, FestitaClient, type TokenStore } from "../src/index.js";

describe("@festita/api-client", () => {
  it("attaches bearer token and retries automatically after a 401 token refresh", async () => {
    let access = "expired-token";
    let refresh = "valid-refresh";

    const tokenStore: TokenStore = {
      getAccessToken: () => access,
      getRefreshToken: () => refresh,
      setTokens: (a, r) => {
        access = a;
        refresh = r;
      },
      clearTokens: () => {
        access = "";
        refresh = "";
      },
    };

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Token expired" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: "fresh-token",
            refreshToken: "fresh-refresh",
            user: { id: "u1", email: "a@b.com", handle: "marina", displayName: "Marina", avatarUrl: null, bio: null, homeCity: null, calendarToken: "cal", createdAt: "" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ user: { id: "u1", handle: "marina" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );

    const client = new FestitaClient({
      baseUrl: "http://localhost:4000",
      tokenStore,
      fetchImpl: fetchMock,
    });

    const result = await client.me();
    expect(result.user.handle).toBe("marina");
    expect(access).toBe("fresh-token");
    expect(fetchMock).toHaveBeenCalledTimes(3);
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
