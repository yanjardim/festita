export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function isNativeAppOrigin(origin: string): boolean {
  return /^(exp|exps|festita):\/\//i.test(origin);
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

function isPrivateOrTailscaleIpv4(host: string): boolean {
  const octets = parseIpv4(host);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 10) return true; // RFC 1918 10.0.0.0/8
  if (a === 192 && b === 168) return true; // RFC 1918 192.168.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918 172.16.0.0/12
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC 6598 CGNAT / Tailscale 100.64.0.0/10
  return false;
}

function isLocalOrTailscaleIpv6(host: string): boolean {
  if (!host.startsWith("[") || !host.endsWith("]")) return false;
  if (host === "[::1]") return true; // Loopback
  if (/^\[f[cd][0-9a-f]{2}:/.test(host)) return true; // ULA fc00::/7 (includes Tailscale fd7a:115c:a1e0::/48)
  if (/^\[fe[89ab][0-9a-f]:/.test(host)) return true; // Link-local fe80::/10
  return false;
}

/**
 * Origins a browser or native dev client may use during local/LAN/Tailscale development.
 * Shared by CORS, Better Auth `trustedOrigins`, and payment return URL validation so they
 * never drift out of sync.
 */
export function isDevelopmentOrigin(origin: string): boolean {
  if (isNativeAppOrigin(origin)) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".ts.net") ||
    host.endsWith(".exp.direct") ||
    isPrivateOrTailscaleIpv4(host) ||
    isLocalOrTailscaleIpv6(host)
  );
}
