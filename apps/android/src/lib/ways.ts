// The ways to the owner's computer, and which one to take. Nothing here touches the network, so that it can be tested.
import type { ConnectAddresses } from "@workstation/protocol";
import { isHomeHost } from "@workstation/protocol/connect-link";
import { SESSION_COOKIE } from "@workstation/protocol/names";

export type Computer = {
  name: string;
  /** On the home network, each as `address:port`. */
  home: readonly string[];
  /** The SHA-256 of the public key it shows there. */
  pin?: string;
  /** Its address everywhere else, by Tailscale. */
  away?: string;
};

/** The home network has this long before Tailscale is tried too. */
export const HEAD_START_MS = 1500;

const MOST_HOME = 8;

export const homeOrigins = ({ home, pin }: Computer): string[] =>
  pin === undefined ? [] : home.map((host) => `https://${host}`);

export const originsOf = (computer: Computer): string[] => [
  ...homeOrigins(computer),
  ...(computer.away === undefined ? [] : [computer.away]),
];

/** The pin to ask for at each address at home. */
export const pinsOf = (
  computers: readonly (Computer | undefined)[],
): Record<string, string> =>
  Object.fromEntries(
    computers.flatMap((computer) =>
      computer?.pin === undefined
        ? []
        : computer.home.map((host) => [host.split(":")[0], computer.pin]),
    ),
  );

/** The first of them that is there, or undefined when none is. */
const first = (
  asked: readonly Promise<string | undefined>[],
): Promise<string | undefined> =>
  new Promise((resolve) => {
    for (const one of asked)
      void one.then((found) => {
        if (found !== undefined) resolve(found);
      });
    void Promise.all(asked).then(() => resolve(undefined));
  });

/** The address to take now: at home when the computer is there, else by Tailscale; undefined when neither answers. */
export async function reach(
  computer: Computer,
  answers: (origin: string) => Promise<boolean>,
  wait: (ms: number) => Promise<undefined>,
): Promise<string | undefined> {
  const ask = async (origin: string) =>
    (await answers(origin)) ? origin : undefined;
  const atHome = first(homeOrigins(computer).map(ask));
  if (computer.away === undefined) return atHome;
  // Without anything at home this is over at once.
  const early = await Promise.race([atHome, wait(HEAD_START_MS)]);
  return early ?? first([atHome, ask(computer.away)]);
}

/** The computer with what it says about itself now. Addresses from before stay for a while: it may move between networks. */
export function withAddresses(
  computer: Computer,
  { name, home, pin, away }: ConnectAddresses,
): Computer {
  const known = home.filter(isHomeHost);
  const kept = pin === computer.pin ? computer.home : [];
  return {
    name,
    // None means that the owner turned the home network off.
    home:
      known.length === 0 || pin === undefined
        ? []
        : [...new Set([...known, ...kept])].slice(0, MOST_HOME),
    ...(pin === undefined ? {} : { pin }),
    ...((away ?? computer.away) === undefined
      ? {}
      : { away: away ?? computer.away }),
  };
}

const portOf = (origin: string): string => /:(\d+)$/.exec(origin)?.[1] ?? "80";

const COOKIE = new RegExp(
  `^(${SESSION_COOKIE}(?:_[0-9a-f]{12})?)(?:_(\\d{1,5}))?$`,
);

/** What `cookies` at one address say about the sign-in there: its name without the port, and its value. */
function signInOf(cookies: string, origin: string) {
  const all = cookies.split(";").flatMap((one) => {
    const [, whole = "", value = ""] = /^\s*([^=]+)=(.*)$/.exec(one) ?? [];
    const [, name, port] = COOKIE.exec(whole) ?? [];
    return name === undefined || value === "" ? [] : [{ name, port, value }];
  });
  const port = portOf(origin);
  return (
    all.find((one) => one.port === port) ??
    all.find((one) => one.port === undefined)
  );
}

/** Core renews a sign-in to this long, and decides when it ends. */
const KEPT_SECONDS = 30 * 24 * 60 * 60;

/**
 * The cookie that makes the sign-in at one address count at another of the same computer. Its name has the address's
 * port in it (`cookieAt` in apps/core/src/safety/auth/auth.ts).
 */
export function cookieFor(
  cookies: string,
  from: string,
  to: string,
): string | undefined {
  const signIn = signInOf(cookies, from);
  if (signIn === undefined) return undefined;
  return `${signIn.name}_${portOf(to)}=${signIn.value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${KEPT_SECONDS}${to.startsWith("https:") ? "; Secure" : ""}`;
}

/** The cookies that take a sign-in away from an address. */
export const endedCookies = (cookies: string): string[] =>
  cookies.split(";").flatMap((one) => {
    const name = one.split("=")[0]?.trim() ?? "";
    return COOKIE.test(name) ? [`${name}=; Path=/; Max-Age=0`] : [];
  });

export type Check = { title: string; text: string; code?: string };

/** What to look at when the computer does not answer, the likeliest first. */
export function checks(
  { home, away }: Pick<Computer, "home" | "away">,
  hasVpn: boolean,
  /** Whether this is Workstation Dev, which no command of the installed Workstation knows. */
  dev = false,
): Check[] {
  const atHome = home.length > 0;
  return [
    ...(atHome
      ? [
          {
            title: "Are you on your home Wi-Fi?",
            text: `Mobile data and guest Wi-Fi do not reach your computer.${away === undefined ? "" : " Elsewhere, Tailscale has to be on here."}`,
          },
        ]
      : [
          {
            title: "Is Tailscale on here?",
            text: "It has to be connected on this phone. The first time can take a minute.",
          },
        ]),
    ...(atHome && hasVpn
      ? [
          {
            title: "A VPN is on",
            text: "Some VPNs block the home network. If yours has a setting to allow the local network, turn it on.",
          },
        ]
      : []),
    {
      title: "Is your computer on and awake?",
      text: "A computer that sleeps cannot answer.",
    },
    {
      title: "Is it open to your phone?",
      text: `${atHome ? "A firewall on it may be in the way. " : ""}${dev ? "The page Connect a device in Workstation Dev says what is missing." : "This command sets up what is missing and shows a new code:"}`,
      ...(dev ? {} : { code: "workstation phone" }),
    },
  ];
}
