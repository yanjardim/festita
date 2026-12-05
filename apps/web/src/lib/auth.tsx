import * as React from "react";
import type { AuthUser, LoginInput, RegisterInput, UpdateProfileInput } from "@festita/shared";
import { browserTokenStore, getApiClient } from "./api";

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
    const token = browserTokenStore.getAccessToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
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
    const res = await getApiClient().login(input);
    setUser(res.user);
  }, []);

  const register = React.useCallback(async (input: RegisterInput) => {
    const res = await getApiClient().register(input);
    setUser(res.user);
  }, []);

  const logout = React.useCallback(async () => {
    await getApiClient().logout();
    setUser(null);
    toast("Signed out");
  }, [toast]);

  const updateProfile = React.useCallback(async (input: UpdateProfileInput) => {
    const res = await getApiClient().updateProfile(input);
    setUser(res.user);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, logout, updateProfile, refreshUser, toast }}
    >
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-5 right-5 z-50 flex flex-col gap-2"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            className={`pointer-events-auto rounded-[var(--radius-control)] border-[1.5px] border-[var(--border-strong)] px-4 py-2.5 text-sm font-semibold shadow-[var(--shadow-press)] ${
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
