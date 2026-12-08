import { Navigate } from "@tanstack/react-router";
import { useAuth } from "@/lib/auth";

/** Renders children only for signed-in users; everyone else goes to sign in. */
export function RequireAuth({
  children,
  returnTo,
}: {
  children: React.ReactNode;
  /** Where to send the user after signing in. Only known app paths. */
  returnTo?: "/create" | "/c/new";
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="min-h-[60vh] bg-[var(--background)]" aria-hidden="true" />;
  }
  if (!user) {
    return <Navigate to="/auth" search={{ redirect: returnTo }} replace />;
  }
  return <>{children}</>;
}
