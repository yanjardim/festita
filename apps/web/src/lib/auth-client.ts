import { createAuthClient } from "better-auth/react";
import { browserTokenStore, getPublicApiUrl } from "./api";

type WebAuthClient = ReturnType<typeof createAuthClient>;

let cachedAuthClient: WebAuthClient | null = null;

export function getAuthClient(): WebAuthClient {
  if (!cachedAuthClient) {
    cachedAuthClient = createAuthClient({
      baseURL: getPublicApiUrl(),
      fetchOptions: {
        credentials: "include",
        auth: {
          type: "Bearer",
          token: async () => (await browserTokenStore.getAccessToken()) ?? undefined,
        },
        onSuccess: (ctx) => {
          const authToken = ctx.response.headers.get("set-auth-token");
          if (authToken) {
            browserTokenStore.setTokens(authToken);
          }
        },
      },
    });
  }
  return cachedAuthClient;
}
