// The link in the QR code that connects a phone. Everything is after the #, so no server sees it: not the website's,
// whose page opens on a phone without the app. Without Zod, for the Android app.

export const CONNECT_PAGE = "https://workstation.hyperoot.dev/connect";
/** The same for the app alone, as the website's page opens it. */
export const CONNECT_SCHEME = "workstation://connect";
/** What the code of Workstation Dev holds, so that any camera opens the app Workstation Dev and not the released one. */
export const CONNECT_SCHEME_DEV = "workstation-dev://connect";

const VERSION = "1";

export type ConnectLink = {
  /** What the computer is called. */
  name: string;
  /** The code for `/login?code=…`, good once. */
  code: string;
  /** On the home network, each as `address:port`; none while that is off. */
  home: readonly string[];
  /** The SHA-256 of the public key that the computer shows there, in base64url. */
  pin?: string;
  /** Its address on the private network, such as `https://desk.example.ts.net`. */
  away?: string;
};

export function connectLink(
  { name, code, home, pin, away }: ConnectLink,
  page: string = CONNECT_PAGE,
): string {
  const parts: [string, string | undefined][] = [
    ["v", VERSION],
    ["n", name],
    ["c", code],
    ["p", home.length === 0 ? undefined : pin],
    ["h", home.length === 0 ? undefined : home.join(",")],
    ["t", away?.replace(/^https:\/\//, "")],
  ];
  return `${page}#${parts
    .filter(([, value]) => value !== undefined)
    .map(
      ([key, value = ""]) =>
        // A colon and a comma may stand there as they are, which keeps the QR code small.
        `${key}=${encodeURIComponent(value).replace(/%3A/g, ":").replace(/%2C/g, ",")}`,
    )
    .join("&")}`;
}

/** Whether an IPv4 address is one of a home or office network: nobody on the internet has it. */
export function isPrivateAddress(address: string): boolean {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
    .exec(address)
    ?.slice(1)
    .map(Number);
  if (parts === undefined || parts.some((part) => part > 255)) return false;
  const [a = 0, b = 0] = parts;
  return (
    a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
  );
}

/** Whether it is `address:port` on a home network. */
export function isHomeHost(host: string): boolean {
  const [address = "", port = "", ...more] = host.split(":");
  return (
    more.length === 0 &&
    isPrivateAddress(address) &&
    /^\d{1,5}$/.test(port) &&
    Number(port) > 0 &&
    Number(port) < 65_536
  );
}

/** What a scanned or opened link says: `newer` when another version of Workstation made it, undefined when it is none. */
export function readConnectLink(
  text: string,
): ConnectLink | "newer" | undefined {
  const link = text.trim();
  const hash = link.indexOf("#");
  if (
    hash < 0 ||
    ![CONNECT_PAGE, CONNECT_SCHEME, CONNECT_SCHEME_DEV].includes(
      link.slice(0, hash).replace(/\/$/, ""),
    )
  )
    return undefined;
  const said = new Map<string, string>();
  try {
    for (const part of link.slice(hash + 1).split("&")) {
      const at = part.indexOf("=");
      if (at > 0)
        said.set(part.slice(0, at), decodeURIComponent(part.slice(at + 1)));
    }
  } catch {
    return undefined;
  }
  if (said.get("v") !== VERSION) return said.has("v") ? "newer" : undefined;
  const name = said.get("n") ?? "";
  const code = said.get("c") ?? "";
  const pin = said.get("p");
  const home = (said.get("h") ?? "").split(",").filter((one) => one !== "");
  const away = said.get("t");
  if (
    name === "" ||
    name.length > 100 ||
    !/^[\w-]{20,100}$/.test(code) ||
    home.length > 8 ||
    !home.every(isHomeHost) ||
    (home.length > 0 && !/^[\w-]{43}$/.test(pin ?? "")) ||
    (away !== undefined &&
      !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/.test(away)) ||
    (home.length === 0 && away === undefined)
  )
    return undefined;
  return {
    name,
    code,
    home,
    ...(home.length > 0 && pin !== undefined ? { pin } : {}),
    ...(away === undefined ? {} : { away: `https://${away}` }),
  };
}
