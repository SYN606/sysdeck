const SECONDS_PER_DAY = 86400;

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split("; ");
  for (const part of parts) {
    if (part.startsWith(prefix)) {
      return decodeURIComponent(part.slice(prefix.length));
    }
  }
  return null;
}

export function setCookie(name: string, value: string, maxAgeDays = 7): void {
  if (typeof document === "undefined") return;
  const maxAgeSeconds = Math.max(0, Math.floor(maxAgeDays * SECONDS_PER_DAY));
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; max-age=${maxAgeSeconds}; path=/; SameSite=Lax`;
}

export function getCookieJson<T>(name: string, fallback: T): T {
  const raw = getCookie(name);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function setCookieJson<T>(name: string, value: T, maxAgeDays = 7): void {
  try {
    setCookie(name, JSON.stringify(value), maxAgeDays);
  } catch {
    // Ignore serialization errors
  }
}
