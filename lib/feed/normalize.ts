const GTIN_PATTERN = /^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$/;

const SENSITIVE_PARAM_KEYS = new Set([
  "token",
  "key",
  "secret",
  "auth",
  "sig",
  "signature",
  "email",
  "password",
  "session",
  "code",
  "jwt",
  "bearer",
  "access_token",
]);

const EMAIL_PATTERN = /[^\s@/?#&]+@[^\s@/?#&]+\.[^\s@/?#&]+/;
const EMAIL_PATTERN_GLOBAL = /[^\s@/?#&]+@[^\s@/?#&]+\.[^\s@/?#&]+/g;
const SENSITIVE_QUERY_FALLBACK =
  /([?&](?:token|key|secret|auth|sig|signature|email|password|session|code|jwt|bearer|access_token)=)[^&#\s]*/gi;

export type GtinValidationResult =
  | { ok: true; raw: string; normalized14: string }
  | {
      ok: false;
      raw: string;
      reason: "INVALID_GTIN_FORMAT" | "INVALID_GTIN_CHECK_DIGIT";
    };

export function foldSpaces(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export function validateAndNormalizeGtin(raw: string): GtinValidationResult {
  if (!GTIN_PATTERN.test(raw)) {
    return { ok: false, raw, reason: "INVALID_GTIN_FORMAT" };
  }
  let sum = 0;
  let weight = 3;
  for (let i = raw.length - 2; i >= 0; i--) {
    sum += Number(raw[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  const expected = (10 - (sum % 10)) % 10;
  const actual = Number(raw[raw.length - 1]);
  if (actual !== expected) {
    return { ok: false, raw, reason: "INVALID_GTIN_CHECK_DIGIT" };
  }
  return {
    ok: true,
    raw,
    normalized14: raw.padStart(14, "0"),
  };
}

export function normalizeUrlForCompare(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname) {
    return null;
  }
  return parsed.toString();
}

export function scrubSensitiveUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      parsed.username = "";
      parsed.password = "";
      if (parsed.pathname) {
        parsed.pathname = parsed.pathname.replace(EMAIL_PATTERN_GLOBAL, "[REDACTED]");
      }
      if (parsed.hash) {
        parsed.hash = parsed.hash.replace(EMAIL_PATTERN_GLOBAL, "[REDACTED]");
      }
      if (parsed.search) {
        const nextParams = new URLSearchParams();
        for (const [k, v] of parsed.searchParams.entries()) {
          if (SENSITIVE_PARAM_KEYS.has(k.toLowerCase()) || EMAIL_PATTERN.test(v)) {
            nextParams.append(k, "[REDACTED]");
          } else {
            nextParams.append(k, v);
          }
        }
        const serialized = nextParams.toString();
        parsed.search = serialized ? `?${serialized}` : "";
      }
      return parsed.toString();
    }
  } catch {
    // Fall through to plain-string redaction for non-URL strings.
  }
  return trimmed
    .replace(SENSITIVE_QUERY_FALLBACK, "$1[REDACTED]")
    .replace(EMAIL_PATTERN_GLOBAL, "[REDACTED]");
}
