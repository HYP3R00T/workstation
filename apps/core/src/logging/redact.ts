// Removes secrets from text before it reaches a log line. Core's own messages never put a secret in on purpose;
// this catches the ones that arrive inside errors from providers, libraries and the network.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Rule = readonly [RegExp, string | ((match: string) => string)];

/** Text that is a key or a token by its shape alone. */
const KEYS: readonly Rule[] = [
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 [hidden]"],
  // JSON Web Tokens.
  [/\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]*/g, "[hidden]"],
  // Keys with a well-known prefix.
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[hidden]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, "[hidden]"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "[hidden]"],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/g, "[hidden]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[hidden]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[hidden]"],
  [
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
    "[hidden]",
  ],
];

const RULES: readonly Rule[] = [
  ...KEYS,
  // name=value and "name": "value" where the name says it is a secret.
  [
    /\b((?:access|refresh|id|session|auth)?_?token|api[_-]?key|secret|password|passwd|code|cookie|authorization|credential)s?(["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi,
    "$1$2[hidden]",
  ],
  // Any other long run of key-like characters, which is what most tokens look like. IDs in UUID form stay.
  [/[A-Za-z0-9_+=-]{32,}/g, (match) => (UUID.test(match) ? match : "[hidden]")],
];

function apply(rules: readonly Rule[], text: string): string {
  let out = text;
  for (const [pattern, replacement] of rules) {
    out = out.replace(pattern, replacement as string);
  }
  return out;
}

export const redact = (text: string): string => apply(RULES, text);

/** Hides only what is surely a key, for text a person will read: code and long IDs stay. */
export const redactKeys = (text: string): string =>
  apply(
    [
      ...KEYS,
      // A value given for a secret's name, when it has the letters and digits of one.
      [
        /\b((?:access|refresh|auth)?_?token|api[_-]?key|secret|password|passwd)(["']?\s*[:=]\s*["']?)(?=[^\s"'&,;()]*\d)(?=[^\s"'&,;()]*[A-Za-z])[^\s"'&,;()]{8,}/gi,
        "$1$2[hidden]",
      ],
    ],
    text,
  );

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
