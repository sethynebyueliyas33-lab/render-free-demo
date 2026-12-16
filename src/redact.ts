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

// Log lines are a flooding surface too: cap every piece so a crafted
// multi-kilobyte URL cannot blow up stdout or the log sink.
const MAX_PATH_CHARS = 200;
const MAX_QUERY_PARAMS = 20;
const MAX_VALUE_CHARS = 100;
const MAX_LOGGED_CHARS = 512;

/**
 * Sensitive-key test that survives spelling variants: `access-token`,
 * `x_api_key`, `clientSecret`, and `refresh_token` all normalize to a
 * form containing a sensitive stem. Short stems (`auth`, `key`, `code`)
 * only match exactly, so innocent keys like `author` or `monkey`
 * keep their values.
 */
function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_.]/g, "");
  if (SENSITIVE_KEYS.has(key.toLowerCase())) return true;
  if (["auth", "key", "code", "otp", "pin", "pwd"].includes(normalized)) {
    return true;
  }
  return [
    "token",
    "secret",
    "password",
    "passwd",
    "apikey",
    "authorization",
    "cookie",
    "session",
    "credential",
    "privatekey",
    "signature",
  ].some((stem) => normalized.includes(stem));
}

// Token shapes that must not survive even inside an innocent-looking
// path segment or query value: bearer credentials, provider API keys,
// GitHub tokens, and long opaque hex/base64 blobs.
const TOKEN_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[A-Fa-f0-9]{40,}\b/g,
  // JWTs (three base64url segments, header starts with eyJ).
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  // AWS access key ids and Slack / GitLab / npm tokens.
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{15,}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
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
  let seen = 0;
  for (const [key, value] of url.searchParams) {
    if (seen >= MAX_QUERY_PARAMS) break;
    seen += 1;
    params.append(
      redactText(key).slice(0, MAX_VALUE_CHARS),
      isSensitiveKey(key)
        ? REDACTED
        : redactText(value).slice(0, MAX_VALUE_CHARS),
    );
  }
  const query = params.toString().replaceAll("%5Bredacted%5D", REDACTED);
  const path = redactText(url.pathname).slice(0, MAX_PATH_CHARS);
  const logged = query ? `${path}?${query}` : path;
  return logged.slice(0, MAX_LOGGED_CHARS);
}
