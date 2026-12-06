import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import * as SecureStore from "expo-secure-store";
import { resolveMobileApiUrl } from "./config";

export const MOBILE_SESSION_TOKEN_KEY = "festita_mobile_ba_token";

export const mobileAuthClient = createAuthClient({
  baseURL: resolveMobileApiUrl(),
  plugins: [
    expoClient({
      scheme: "festita",
      storagePrefix: "festita",
      storage: SecureStore,
    }),
  ],
  fetchOptions: {
    auth: {
      type: "Bearer",
      token: async () =>
        (await SecureStore.getItemAsync(MOBILE_SESSION_TOKEN_KEY).catch(() => null)) ?? undefined,
    },
    onSuccess: (ctx) => {
      const authToken = ctx.response.headers.get("set-auth-token");
      if (authToken) {
        void SecureStore.setItemAsync(MOBILE_SESSION_TOKEN_KEY, authToken).catch(() => {});
      }
    },
  },
});
