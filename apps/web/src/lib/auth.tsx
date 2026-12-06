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
  toast: (message: string, tone?: ToastItem["tone"]) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUser | null>(null);
  const [loading, setLoading] = React.useState(true);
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
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshUser();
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
    const me = await getApiClient().me();
    setUser(me.user);
  }, []);

  const logout = React.useCallback(async () => {
    try {
      await getAuthClient().signOut();
    } finally {
      browserTokenStore.clearTokens();
      setUser(null);
      toast(festitaI18n.t("profile.signedOutToast"));
    }
  }, [toast]);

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
