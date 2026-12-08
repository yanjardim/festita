import * as React from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { FestitaClient, type TokenStore } from "@festita/api-client";
import type { AuthUser, LoginInput, RegisterInput, UpdateProfileInput } from "@festita/shared";
import { resolveMobileApiUrl } from "./config";
import { analyticsPlatformFromOs } from "./analytics-platform";
import { mobileAuthClient, MOBILE_SESSION_TOKEN_KEY } from "./auth-client";

const LEGACY_ACCESS_KEY = "festita_mobile_access";
const LEGACY_REFRESH_KEY = "festita_mobile_refresh";

export function createSecureTokenStore(storage = SecureStore): TokenStore {
  return {
    getAccessToken: () => storage.getItemAsync(MOBILE_SESSION_TOKEN_KEY).catch(() => null),
    getCookieHeader: () => {
      try {
        return mobileAuthClient.getCookie() || null;
      } catch {
        return null;
      }
    },
    setTokens: async (access) => {
      await storage.setItemAsync(MOBILE_SESSION_TOKEN_KEY, access);
    },
    clearTokens: async () => {
      await Promise.all([
        storage.deleteItemAsync(MOBILE_SESSION_TOKEN_KEY).catch(() => {}),
        storage.deleteItemAsync(LEGACY_ACCESS_KEY).catch(() => {}),
        storage.deleteItemAsync(LEGACY_REFRESH_KEY).catch(() => {}),
      ]);
    },
  };
}

export const mobileTokenStore = createSecureTokenStore();

const MOBILE_ANON_ID_KEY = "festita_mobile_anon_id";
let cachedMobileAnonId: string | null = null;

async function resolveStoredMobileAnonId(): Promise<string | null> {
  if (cachedMobileAnonId) return cachedMobileAnonId;
  try {
    const stored = await SecureStore.getItemAsync(MOBILE_ANON_ID_KEY);
    if (stored && stored.length >= 6) {
      cachedMobileAnonId = stored;
      return stored;
    }
    const generated = `mob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    cachedMobileAnonId = generated;
    await SecureStore.setItemAsync(MOBILE_ANON_ID_KEY, generated).catch(() => {});
    return generated;
  } catch {
    return null;
  }
}

export const mobileApi = new FestitaClient({
  baseUrl: resolveMobileApiUrl(),
  tokenStore: mobileTokenStore,
  getAnonId: resolveStoredMobileAnonId,
  // X-Festita-Platform on every request, so analytics (client batches and the events the API
  // records itself, like sign-ups and RSVPs) are attributed to iOS or Android.
  platform: analyticsPlatformFromOs(Platform.OS),
});

type MobileUploadPayload =
  | { uri: string; name: string; type: string }
  | { base64: string; name?: string; type?: string };

interface MobileAuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (input: UpdateProfileInput) => Promise<void>;
  uploadAvatar: (file: MobileUploadPayload) => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Permanently deletes the account (password required), then drops the local session. */
  deleteAccount: (password: string) => Promise<void>;
}

const MobileAuthContext = React.createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refreshUser = React.useCallback(async () => {
    const token = await mobileTokenStore.getAccessToken();
    const cookie = mobileTokenStore.getCookieHeader ? await mobileTokenStore.getCookieHeader() : null;
    if (!token && !cookie) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await mobileApi.me();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = React.useCallback(async (input: LoginInput) => {
    const result = await mobileAuthClient.signIn.email({
      email: input.email,
      password: input.password,
    });
    if (result.error) {
      throw new Error(result.error.message || "Email or password did not match.");
    }
    if (result.data?.token) {
      await mobileTokenStore.setTokens(result.data.token);
    }
    const me = await mobileApi.me();
    setUser(me.user);
  }, []);

  const register = React.useCallback(async (input: RegisterInput) => {
    const payload = {
      email: input.email,
      password: input.password,
      name: input.displayName,
      displayName: input.displayName,
      ...(input.handle ? { handle: input.handle } : {}),
      ...(input.homeCity ? { homeCity: input.homeCity } : {}),
      ...(input.homeLatitude !== undefined ? { homeLatitude: input.homeLatitude } : {}),
      ...(input.homeLongitude !== undefined ? { homeLongitude: input.homeLongitude } : {}),
    };
    const result = await mobileAuthClient.signUp.email(
      payload as Parameters<typeof mobileAuthClient.signUp.email>[0],
    );
    if (result.error) {
      throw new Error(result.error.message || "Could not create account.");
    }
    if (result.data?.token) {
      await mobileTokenStore.setTokens(result.data.token);
    }
    const me = await mobileApi.me();
    setUser(me.user);
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await mobileAuthClient.signOut();
    } finally {
      await mobileTokenStore.clearTokens();
      setUser(null);
    }
  }, []);

  const deleteAccount = React.useCallback(async (password: string) => {
    await mobileApi.deleteAccount(password);
    await mobileTokenStore.clearTokens();
    setUser(null);
  }, []);

  const updateProfile = React.useCallback(async (input: UpdateProfileInput) => {
    const res = await mobileApi.updateProfile(input);
    setUser(res.user);
  }, []);

  const uploadAvatar = React.useCallback(async (file: MobileUploadPayload) => {
    const res = await mobileApi.uploadAvatar(file, file.name ?? "avatar.jpg");
    setUser(res.user);
  }, []);

  return (
    <MobileAuthContext.Provider
      value={{ user, loading, login, register, logout, updateProfile, uploadAvatar, refreshUser, deleteAccount }}
    >
      {children}
    </MobileAuthContext.Provider>
  );
}

export function useMobileAuth() {
  const ctx = React.useContext(MobileAuthContext);
  if (!ctx) throw new Error("useMobileAuth must be used inside MobileAuthProvider");
  return ctx;
}
