/**
 * The plugin's own per-source request limits.
 *
 * Stash stores them under `sourceRateLimits` as one JSON object keyed by the
 * source's lowercase endpoint. A source without an entry follows Stash's own
 * `max_requests_per_minute` setting, which itself defaults to 240.
 */
export type SourceRateLimits = Record<string, number>;

/**
 * A positive whole number of requests per minute, or null for anything else.
 *
 * Accepts the number as stored (JSON numbers or strings) and the draft text
 * an input holds. Zero, negatives, fractions, and blanks are not limits.
 */
export function positiveRateLimit(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  const text = String(value ?? "").trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : null;
}

/**
 * The stored limits, checked: endpoints are lowercased, and entries whose
 * value is not a positive whole number are dropped.
 */
export function parseSourceRateLimits(raw: unknown): SourceRateLimits {
  let data: unknown = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return {};
    try {
      data = JSON.parse(text);
    } catch {
      return {};
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const out: SourceRateLimits = {};
  for (const [endpoint, value] of Object.entries(
    data as Record<string, unknown>
  )) {
    const key = endpoint.trim().toLowerCase();
    const limit = positiveRateLimit(value);
    if (key && limit !== null) out[key] = limit;
  }
  return out;
}

/** The limits as the JSON string the setting stores, keys sorted. */
export function serializeSourceRateLimits(limits: SourceRateLimits): string {
  const parsed = parseSourceRateLimits(limits);
  const out: SourceRateLimits = {};
  for (const endpoint of Object.keys(parsed).sort()) {
    out[endpoint] = parsed[endpoint] as number;
  }
  return JSON.stringify(out);
}
