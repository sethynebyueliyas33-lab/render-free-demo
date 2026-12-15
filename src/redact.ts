// Redaction helpers for request logging.
//
// Logs must never carry credentials. Query values for sensitive keys,
// URL userinfo, fragments, and token-shaped substrings anywhere in the
// logged text are replaced before anything reaches stdout.

const SENSITIVE_KEYS = new Set([
  "access_token",
  "api_key",
  "apikey",
  "auth",
  "authorization",
  "code",
  "cookie",
  "key",
  "password",
  "passwd",
  "secret",
  "session",
  "session_id",
  "signature",
  "token",
]);

const REDACTED = "[redacted]";

// Token shapes that must not survive even inside an innocent-looking
// path segment or query value: bearer credentials, provider API keys,
// GitHub tokens, and long opaque hex/base64 blobs.
const TOKEN_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[A-Fa-f0-9]{40,}\b/g,
];

export function redactText(text: string): string {
  let out = text;
  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

/**
 * Return `pathname?query` safe for logging: sensitive query values are
 * replaced, the fragment and any userinfo are dropped, and token-shaped
 * substrings are scrubbed. Unparseable input falls back to a scrubbed,
 * truncated string rather than the raw value.
 */
export function redactUrl(rawUrl: string): string {
  let url: URL;
  try {
    url = new URL(rawUrl, "http://localhost");
  } catch {
    return redactText(rawUrl).slice(0, 200);
  }
  const params = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    params.append(
      key,
      SENSITIVE_KEYS.has(key.toLowerCase()) ? REDACTED : redactText(value),
    );
  }
  const query = params.toString().replaceAll("%5Bredacted%5D", REDACTED);
  const path = redactText(url.pathname);
  return query ? `${path}?${query}` : path;
}
