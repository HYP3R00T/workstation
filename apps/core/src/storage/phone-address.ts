// The one address other than this computer's own that Core answers to: where the owner's private network, such as Tailscale
// Serve, hands on what their phone asks. There is none until the command sets it. Core listens on this computer alone all
// the same.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** In the part of the machine folder that no agent reaches. */
const file = (home: string) => join(home, "core", "phone-address");

/** `https://name` of what the owner typed, or undefined when it is not an address on a private network's https. */
export function phoneOrigin(text: string): string | undefined {
  if (!URL.canParse(text)) return undefined;
  const url = new URL(text);
  const plain =
    url.pathname === "/" &&
    `${url.search}${url.hash}${url.username}${url.password}` === "";
  const local =
    !url.hostname.includes(".") ||
    url.hostname.endsWith(".localhost") ||
    url.hostname.startsWith("127.");
  return url.protocol === "https:" && plain && !local ? url.origin : undefined;
}

export function phoneAddress(home: string): string | undefined {
  try {
    return phoneOrigin(readFileSync(file(home), "utf8").trim());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export function keepPhoneAddress(
  home: string,
  origin: string | undefined,
): void {
  if (origin === undefined) rmSync(file(home), { force: true });
  else {
    mkdirSync(dirname(file(home)), { recursive: true, mode: 0o700 });
    writeFileSync(file(home), `${origin}\n`, { mode: 0o600 });
  }
}
