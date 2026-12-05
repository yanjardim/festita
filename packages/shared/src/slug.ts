const SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function slugifyText(input: string, maxLength = 42): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/, "");
}

export function randomSuffix(length = 4): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += SLUG_ALPHABET[Math.floor(Math.random() * SLUG_ALPHABET.length)];
  }
  return out;
}

export function createEventSlug(title: string, suffix = randomSuffix(4)): string {
  const base = slugifyText(title) || "festita-plan";
  return `${base}-${suffix}`;
}

export function sanitizeHandle(input: string): string {
  const clean = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "")
    .slice(0, 18);
  return clean.length >= 3 ? clean : `host_${randomSuffix(4)}`;
}
