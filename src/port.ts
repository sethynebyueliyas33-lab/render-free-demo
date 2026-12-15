// Strict PORT parsing for the server entrypoint.
//
// Number(process.env.PORT) silently accepts "80.5", "1e3", "0x50",
// and NaN, which then fails deep inside listen() with a confusing
// error (or, worse, binds something unexpected). Parse explicitly:
// unset/blank means the fallback, anything else must be decimal
// digits forming a port in 1..65535.

export function parsePort(raw: string | undefined, fallback = 10000): number {
  if (!Number.isInteger(fallback) || fallback < 1 || fallback > 65535) {
    throw new RangeError(`invalid fallback port: ${fallback}`);
  }
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (trimmed === "") return fallback;
  if (!/^[0-9]+$/.test(trimmed)) {
    throw new RangeError(
      `invalid PORT ${JSON.stringify(trimmed.slice(0, 32))}: ` +
        "expected decimal digits, 1-65535",
    );
  }
  const value = Number(trimmed);
  if (value < 1 || value > 65535) {
    throw new RangeError(
      `invalid PORT ${JSON.stringify(trimmed.slice(0, 32))}: ` +
        "out of range 1-65535",
    );
  }
  return value;
}
