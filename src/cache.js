const mem = new Map();

function now() {
  return Date.now();
}

export function getCached(key) {
  const v = mem.get(key);
  if (!v) return null;
  if (v.expiresAt && v.expiresAt < now()) {
    mem.delete(key);
    return null;
  }
  return v.value;
}

export function setCached(key, value, ttlMs = 1000 * 60 * 5) {
  mem.set(key, { value, expiresAt: now() + ttlMs });
  return value;
}

export async function cached(key, fn, ttlMs) {
  const hit = getCached(key);
  if (hit !== null) return hit;
  const value = await fn();
  setCached(key, value, ttlMs);
  return value;
}

