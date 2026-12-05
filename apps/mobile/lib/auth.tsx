import * as React from "react";
import * as SecureStore from "expo-secure-store";
import { FestitaClient, type TokenStore } from "@festita/api-client";
import type { AuthUser, LoginInput, RegisterInput } from "@festita/shared";
import { resolveMobileApiUrl } from "./config";

const ACCESS_KEY = "festita_mobile_access";
const REFRESH_KEY = "festita_mobile_refresh";

export function createSecureTokenStore(storage = SecureStore): TokenStore {
  return {
    getAccessToken: () => storage.getItemAsync(ACCESS_KEY).catch(() => null),
    getRefreshToken: () => storage.getItemAsync(REFRESH_KEY).catch(() => null),
    setTokens: async (access, refresh) => {
      await Promise.all([
        storage.setItemAsync(ACCESS_KEY, access),
        storage.setItemAsync(REFRESH_KEY, refresh),
      ]);
    },
    clearTokens: async () => {
      await Promise.all([
        storage.deleteItemAsync(ACCESS_KEY).catch(() => {}),
        storage.deleteItemAsync(REFRESH_KEY).catch(() => {}),
      ]);
    },
  };
}

export const mobileTokenStore = createSecureTokenStore();

export const mobileApi = new FestitaClient({
  baseUrl: resolveMobileApiUrl(),
  tokenStore: mobileTokenStore,
});

interface MobileAuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const MobileAuthContext = React.createContext<MobileAuthContextValue | null>(null);

export function MobileAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refreshUser = React.useCallback(async () => {
    const token = await mobileTokenStore.getAccessToken();
    if (!token) {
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
    const res = await mobileApi.login(input);
    setUser(res.user);
  }, []);

  const register = React.useCallback(async (input: RegisterInput) => {
    const res = await mobileApi.register(input);
    setUser(res.user);
  }, []);

  const logout = React.useCallback(async () => {
    await mobileApi.logout();
    setUser(null);
  }, []);

  return (
    <MobileAuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </MobileAuthContext.Provider>
  );
}

export function useMobileAuth() {
  const ctx = React.useContext(MobileAuthContext);
  if (!ctx) throw new Error("useMobileAuth must be used inside MobileAuthProvider");
  return ctx;
}
