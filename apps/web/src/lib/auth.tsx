import * as React from "react";
import type { AuthUser, LoginInput, RegisterInput, UpdateProfileInput } from "@festita/shared";
import { festitaI18n } from "@festita/i18n";
import { browserTokenStore, getApiClient } from "./api";
import { getAuthClient } from "./auth-client";

interface ToastItem {
  id: string;
  message: string;
  tone: "default" | "success" | "error";
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (input: UpdateProfileInput) => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
  refreshUser: () => Promise<void>;
  /** Permanently deletes the account (password required), then drops the local session. */
  deleteAccount: (password: string) => Promise<void>;
  toast: (message: string, tone?: ToastItem["tone"]) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

/** Better Auth session cookie names (plain + `__Secure-` prefixed in production). */
export const SESSION_COOKIE_NAMES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
] as const;

/**
 * Non-secret first-party hint that this browser holds a bearer session in localStorage.
 * Lets SSR know a session *may* exist even when the API cookie lives on another host,
 * so private pages render their loading state instead of an anonymous redirect.
 */
export const SESSION_HINT_COOKIE = "festita_session_hint";
const SESSION_HINT_MAX_AGE = 60 * 60 * 24 * 30;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function readCookieValue(cookieHeader: string, name: string): string | null {
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escapeRegExp(name)}=([^;]*)`));
  return match && match[1] ? match[1] : null;
}

/** True when the raw `Cookie` header carries a Better Auth session or the bearer hint. */
export function hasSessionCookieInHeader(cookieHeader: string | null | undefined): boolean {
  if (!cookieHeader) return false;
  if (SESSION_COOKIE_NAMES.some((name) => Boolean(readCookieValue(cookieHeader, name)))) {
    return true;
  }
  return readCookieValue(cookieHeader, SESSION_HINT_COOKIE) === "1";
}

function syncSessionHintCookie(): void {
  if (typeof document === "undefined") return;
  try {
    const hasToken = Boolean(browserTokenStore.getAccessToken());
    const hasHint = readCookieValue(document.cookie, SESSION_HINT_COOKIE) === "1";
    if (hasToken && !hasHint) {
      document.cookie = `${SESSION_HINT_COOKIE}=1; path=/; max-age=${SESSION_HINT_MAX_AGE}; samesite=lax`;
    } else if (!hasToken && hasHint) {
      document.cookie = `${SESSION_HINT_COOKIE}=; path=/; max-age=0; samesite=lax`;
    }
  } catch {
    // Ignore cookie/storage failures (private mode, blocked storage)
  }
}

function hasBrowserBearerToken(): boolean {
  try {
    return Boolean(browserTokenStore.getAccessToken());
  } catch {
    return false;
  }
}

export interface AuthProviderProps {
  children: React.ReactNode;
  /** User resolved during SSR from the forwarded session cookie, if any. */
  initialUser?: AuthUser | null;
  /**
   * True when SSR already knows the auth state (no session cookie → anonymous, or user resolved),
   * so the first render never blocks on a client `/me` round-trip.
   */
  initialAuthResolved?: boolean;
}

export function AuthProvider({
  children,
  initialUser = null,
  initialAuthResolved = false,
}: AuthProviderProps) {
  const [user, setUser] = React.useState<AuthUser | null>(initialUser);
  const [loading, setLoading] = React.useState(() => {
    if (!initialAuthResolved) return true;
    // SSR saw no session, but this browser may still hold a legacy bearer token that
    // predates the hint cookie: keep private routes from redirecting before `/me` answers.
    if (!initialUser && typeof window !== "undefined" && hasBrowserBearerToken()) return true;
    return false;
  });
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);

  const toast = React.useCallback((message: string, tone: ToastItem["tone"] = "default") => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const refreshUser = React.useCallback(async () => {
    if (typeof window === "undefined") return;
    try {
      const res = await getApiClient().me();
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      syncSessionHintCookie();
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    syncSessionHintCookie();
    // SSR already resolved an anonymous visitor and there is no bearer token: nothing to check.
    if (initialAuthResolved && !initialUser && !hasBrowserBearerToken()) {
      setLoading(false);
      return;
    }
    // Otherwise verify silently (SSR user, bearer token) or resolve the pending state.
    void refreshUser();
    // Runs once on mount; the initial props are only a hydration seed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshUser]);

  const login = React.useCallback(async (input: LoginInput) => {
    const authClient = getAuthClient();
    const result = await authClient.signIn.email({
      email: input.email,
      password: input.password,
    });
    if (result.error) {
      throw new Error(result.error.message || "Email or password did not match.");
    }
    if (result.data?.token) {
      browserTokenStore.setTokens(result.data.token);
    }
    syncSessionHintCookie();
    const me = await getApiClient().me();
    setUser(me.user);
  }, []);

  const register = React.useCallback(async (input: RegisterInput) => {
    const authClient = getAuthClient();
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
    const result = await authClient.signUp.email(payload as Parameters<typeof authClient.signUp.email>[0]);
    if (result.error) {
      throw new Error(result.error.message || "Could not create account.");
    }
    if (result.data?.token) {
      browserTokenStore.setTokens(result.data.token);
    }
    syncSessionHintCookie();
    const me = await getApiClient().me();
    setUser(me.user);
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await getAuthClient().signOut();
    } finally {
      browserTokenStore.clearTokens();
      syncSessionHintCookie();
      setUser(null);
      toast(festitaI18n.t("profile.signedOutToast"));
    }
  }, [toast]);

  const deleteAccount = React.useCallback(async (password: string) => {
    await getApiClient().deleteAccount(password);
    browserTokenStore.clearTokens();
    syncSessionHintCookie();
    setUser(null);
  }, []);

  const updateProfile = React.useCallback(async (input: UpdateProfileInput) => {
    const res = await getApiClient().updateProfile(input);
    setUser(res.user);
  }, []);

  const uploadAvatar = React.useCallback(
    async (file: File) => {
      const res = await getApiClient().uploadAvatar(file, file.name || "avatar.jpg");
      setUser(res.user);
      toast(festitaI18n.t("profile.photoUpdatedToast"), "success");
    },
    [toast],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        register,
        logout,
        updateProfile,
        uploadAvatar,
        refreshUser,
        deleteAccount,
        toast,
      }}
    >
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-20 left-4 right-4 z-50 flex flex-col items-center gap-2 md:bottom-5 md:left-auto md:right-5 md:items-end"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-semibold shadow-[var(--shadow-ticket)] ${
              item.tone === "success"
                ? "bg-[var(--going)] text-[var(--going-foreground)]"
                : item.tone === "error"
                  ? "bg-[var(--destructive)] text-[var(--destructive-foreground)]"
                  : "bg-[var(--foreground)] text-[var(--background)]"
            }`}
          >
            {item.message}
          </div>
        ))}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
