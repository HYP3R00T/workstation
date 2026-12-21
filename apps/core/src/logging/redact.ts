// Removes secrets from text before it reaches a log line. Core's own messages never put a secret in on purpose;
// this catches the ones that arrive inside errors from providers, libraries and the network.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RULES: readonly [RegExp, string | ((match: string) => string)][] = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [hidden]"],
  // JSON Web Tokens.
  [/\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/g, "[hidden]"],
  // Keys with a well-known prefix.
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[hidden]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[hidden]"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "[hidden]"],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/g, "[hidden]"],
  // name=value and "name": "value" where the name says it is a secret.
  [
    /\b((?:access|refresh|id|session|auth)?_?token|api[_-]?key|secret|password|passwd|code|cookie|authorization|credential)s?(["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi,
    "$1$2[hidden]",
  ],
  // Any other long run of key-like characters, which is what most tokens look like. IDs in UUID form stay.
  [/[A-Za-z0-9_+=-]{32,}/g, (match) => (UUID.test(match) ? match : "[hidden]")],
];

export function redact(text: string): string {
  let out = text;
  for (const [pattern, replacement] of RULES) {
    out = out.replace(pattern, replacement as string);
  }
  return out;
}

/** Field names whose values are never logged, at any depth. */
export const SECRET_FIELDS = [
  "token",
  "accessToken",
  "refreshToken",
  "apiKey",
  "key",
  "secret",
  "password",
  "code",
  "cookie",
  "authorization",
  "credential",
  "credentials",
] as const;
