const DEFAULT_RETRY_AFTER_MS = 60_000;

/** Parse Retry-After as delta-seconds or HTTP-date; fallback to a safe delay. */
export function parseRetryAfterMs(value, now = Date.now(), fallbackMs = DEFAULT_RETRY_AFTER_MS) {
  if (typeof value !== 'string' || value.trim() === '') return fallbackMs;
  const normalized = value.trim();
  if (/^\d+$/.test(normalized)) {
    const seconds = Number(normalized);
    if (Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= Math.floor(Number.MAX_SAFE_INTEGER / 1000)) {
      return seconds * 1000;
    }
    return fallbackMs;
  }
  const retryAt = Date.parse(normalized);
  if (!Number.isFinite(retryAt)) return fallbackMs;
  return Math.max(0, retryAt - now);
}
