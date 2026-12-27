/**
 * The computer's address as an origin, from what was typed: `desk.example.ts.net` and `https://desk.example.ts.net/` are
 * the same. Undefined for what is none. Without encryption only this device itself is reached, which is how the app is
 * tried in an emulator; Android refuses even that in a copy that was not built for it.
 */
export function originOf(typed: string): string | undefined {
  const text = typed.trim();
  if (text === "" || /\s/.test(text)) return undefined;
  const match = /^(?:(https?):\/\/)?([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(
    text,
  );
  if (match === null) return undefined;
  const [, scheme = "https", name = "", port] = match;
  const host = name.toLowerCase();
  const plain = scheme.toLowerCase() === "http";
  if (
    plain ? host !== "localhost" : !host.includes(".") && host !== "localhost"
  )
    return undefined;
  if (/^[.-]|[.-]$|\.\./.test(host) || Number(port ?? 1) > 65_535)
    return undefined;
  const usual = plain ? "80" : "443";
  return `${plain ? "http" : "https"}://${host}${port === undefined || port === usual ? "" : `:${port}`}`;
}

/** The address as people say it. */
export const hostOf = (origin: string): string =>
  origin.replace(/^https?:\/\//, "");
