// Redaction helpers for request logging.
//
// Logs must never carry credentials. Query values for sensitive keys,
// URL userinfo, fragments, token-shaped substrings, and credential
// assignments embedded inside innocent-looking values (a nested
// redirect URL, a semicolon-joined pair, a JSON fragment) are replaced
// before anything reaches stdout.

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
  "passphrase",
  "oauth",
  "secret",
  "session",
  "session_id",
  "subscription",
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
// Bare `code` is deliberately absent: `status_code` / `country_code`
// are innocent, only a qualified code (mfa/verification/reset/...)
// or a standalone `code` field is a credential. See isSensitiveKey.
const CODE_QUALIFIERS = new Set([
  "mfa", "verification", "reset", "login", "confirm", "auth", "otp", "totp",
]);
const SENSITIVE_TOKENS = new Set([
  "auth",
  "key",
  "otp",
  "totp",
  "pin",
  "pwd",
  "mnemonic",
  "csrf",
  "xsrf",
  "jwt",
  "bearer",
  "token",
  "secret",
  "password",
  "passwd",
  "passcode",
  "passphrase",
  "oauth",
  "cookie",
  "session",
  "credential",
  "credentials",
  "signature",
  "subscription",
  "subscribe",
  "apikey",
  "authorization",
  "privatekey",
]);

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_.]/g, "");
  if (SENSITIVE_KEYS.has(key.toLowerCase())) return true;
  // Split on separators and camelCase humps, then match whole word
  // tokens: `signing_key`, `mfa_code`, `encryptionKey`, and
  // `accessKeyId` carry a sensitive token, while innocent single
  // words that merely contain one (`author`, `monkey`, `keyboard`,
  // `passengers`) stay untouched.
  const tokens = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (tokens.some((token) => SENSITIVE_TOKENS.has(token))) return true;
  // `pass` only as the last token is a credential (`db_pass`, bare
  // `pass`); `pass_rate` / `passengers` keep their values.
  if (tokens[tokens.length - 1] === "pass") return true;
  // `seed_phrase` / `recovery_phrase` are wallet credentials; a bare
  // `seed` (RNG seed) is innocent.
  if (tokens.includes("phrase") && tokens.some((t) => t === "seed" || t === "recovery")) return true;
  if (tokens.length === 1 && tokens[0] === "code") return true;
  if (tokens.includes("code") && tokens.some((t) => CODE_QUALIFIERS.has(t))) return true;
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
    "passcode",
    "passphrase",
    "otpcode",
    "verificationcode",
    "seedphrase",
    "recoveryphrase",
    "mnemonic",
    "subscription",
    "csrf",
    "xsrf",
  ].some((stem) => normalized.includes(stem));
}

// Token shapes that must not survive even inside an innocent-looking
// path segment or query value: bearer credentials, provider API keys,
// GitHub tokens, and long opaque hex/base64 blobs.
// URL userinfo password embedded in an innocent value (a nested
// redirect / DSN): scheme://user:pass@host — redactUrl drops
// top-level userinfo, but redactText on a decoded query value
// would otherwise log the password verbatim. Keep scheme+user
// for debuggability, scrub only the password. A plain
// scheme://host:port/path has no @ and is untouched. The password
// itself may contain @ (the last @ before the host is the
// delimiter), so match greedily up to that last @ — stopping at
// the first one leaked the password tail. The password class
// excludes /?# so an @ in the path or query is never swallowed.
const USERINFO_PATTERN =
  /(\b[a-z][a-z0-9+.-]*:\/\/[^\s\/@:]+):[^\s\/?#"'<>]+@(?=[^\s\/?#@]+(?:[\/?#\s"'<>]|$))/gi;

const TOKEN_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // Basic credentials: base64 that carries a digit or +/=, so plain
  // prose like "Basic understanding" is left alone.
  /\bBasic\s+(?=[A-Za-z0-9+/=_-]*[0-9+/=])[A-Za-z0-9+/=_-]{8,}/gi,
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
  // Stripe secret/restricted keys (sk_live_…, rk_test_…) and Google
  // API keys / SendGrid keys, which the generic shapes above miss
  // because of their underscore/dot separators.
  /\b[sr]k_(?:live|test)_[A-Za-z0-9]{8,}\b/g,
  /\bAIza[A-Za-z0-9_-]{20,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g,
  // Google OAuth access tokens and Telegram bot tokens.
  /\bya29\.[A-Za-z0-9_-]{10,}/g,
  /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/g,
];

// A credential assignment hiding inside another value: the outer key
// looks innocent (`redirect`, `x`, `note`), so isSensitiveKey never
// fires, yet the inner `token=...` would reach the log verbatim.
// Separators may be raw (including the pipe/plus/backtick joins a
// log-scraped note uses: x|token=..., x+token=..., a backticked
// assignment) or still percent-encoded (double-encoded
// input), and the value may be quoted (JSON fragments). The key must
// follow a separator, so `author=ann`, `monkey=see`, and
// `keyboard=us` keep their values.
// The key may carry up to three prefix segments (`aws_secret_access_key`,
// `gcp_service_account_key`, `db_password`): without them only the exact
// stem at the separator matched and multi-segment credential names leaked.
// Prefix segments must end in `_`/`-`, so `author=`, `monkey=`, `keyboard=`
// and `passengers=` (no segment boundary before a stem) stay untouched.
// Bare `code` only matches standalone (outside the prefix branch), so
// `status_code=200` / `country_code=US` keep their values while
// `code=...` and `mfa_code=...` are scrubbed.
// CamelCase compounds are the same shape with no separator at all:
// `authToken=`, `sessionToken=`, `idToken=`, `apiSecret=` matched no
// stem (the stem ended mid-word and the `=` check failed), and a
// `hash`/`value` suffix (`passwordHash=`, `tokenValue=`) leaked the
// same way. Those qualifiers/suffixes are explicit alternatives, so
// `token_count=` and `status_code=` still keep their values.
// An optional `_id`/`Id` suffix may follow the stem: the canonical AWS
// name is `aws_access_key_id`, and `api_key_id` / `accessKeyId` are the
// same shape. Without it the stem matched but the trailing `_id=`
// failed the `=` check, so the whole assignment leaked when embedded
// in an innocent value (a top-level query key was already caught by
// isSensitiveKey). `token_type=` keeps its value: only `id` is allowed.
const ASSIGNMENT_PATTERN =
  /((?:^|[\s?&#;,{(\["'=:/|`+]|%3[fd]|%26|%3b|%7c)(?:(?:[A-Za-z0-9]+[_-]){0,3}(?:(?:access|refresh|auth|session|bearer|id)[_-]?token|api[_-]?key|(?:client|api|app)[_-]?secret|(?:private|signing|access|encryption|master|secret)[_-]?key|password|passwd|secret|token|authorization|cookie|session(?:[_-]?id)?|credential|signature|csrf(?:[_-]?token)?|xsrf(?:[_-]?token)?|oauth|auth|bearer|jwt|otp(?:[_-]?code)?|totp(?:[_-]?code)?|(?:verification|mfa|reset|login|confirm|auth)[_-]?code|pass(?:word|code|phrase)?|pin|pwd|(?:seed|recovery)[_-]?phrase|mnemonic|subscription|subscribe|key)(?:[_-]?(?:id|hash|value))?|code)["']?\s*(?:[:=]|%3[da])\s*["']?)[^\s&;,'"}\[\]<>()|`]+/gi;

export function redactText(text: string): string {
  // Token shapes first: otherwise the assignment pattern would eat
  // the scheme word in `Authorization: Basic <base64>` as its value
  // and leave the credential behind. The assignment value class
  // excludes `[`, so an already-redacted value is not re-matched.
  let out = text.replace(USERINFO_PATTERN, `$1:${REDACTED}@`);
  for (const pattern of TOKEN_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out.replace(ASSIGNMENT_PATTERN, `$1${REDACTED}`);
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
