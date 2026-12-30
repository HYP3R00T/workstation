// Which address of the computer the app uses: at home the home network, elsewhere Tailscale (ways.ts). It looks when the
// app opens, when a network comes or goes, and when the line breaks.
import { isHomeHost } from "@workstation/protocol/connect-link";
import { phone } from "./phone";
import { answersAt, learn, moveTo, origin, server } from "./server";
import { type Computer, homeOrigins, pinsOf, reach } from "./ways";

const wait = (ms: number) =>
  new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms));

let looking: Promise<string | undefined> | undefined;
let again = false;
let held = 0;

/** Stays at the address while it answers, for a page that would lose what was typed in it. Returns what ends that. */
export function hold(): () => void {
  held += 1;
  return () => {
    held -= 1;
    if (held === 0) void look();
  };
}

/** Goes to the best address there is now. Resolves to it, or to undefined when the computer answers nowhere. */
export function look(): Promise<string | undefined> {
  if (looking !== undefined) {
    // What it found so far may be about the network before.
    again = true;
    return looking;
  }
  looking = (async () => {
    let found: string | undefined;
    do {
      again = false;
      found = await lookOnce();
    } while (again);
    return found;
  })().finally(() => {
    looking = undefined;
  });
  return looking;
}

async function lookOnce(): Promise<string | undefined> {
  const now = server.get();
  if (now === undefined) return undefined;
  const { computer, key } = now;
  const found = await reach(computer, (at) => answersAt(at, key), wait);
  if (found !== undefined) await goTo(found, key);
  if (homeOrigins(computer).includes(found ?? "")) return found;
  // By Tailscale the app works already, so the search at home goes on behind it.
  if (found === undefined) return findHome(computer, key);
  void findHome(computer, key);
  return found;
}

async function goTo(next: string, key: string): Promise<void> {
  const at = origin.get();
  if (next === at || server.get()?.key !== key) return;
  if (held > 0 && (await answersAt(at, key))) return;
  await moveTo(next);
}

let finding = false;

/** Looks for the computer at home, where the router gives it another address now and then. */
async function findHome(
  computer: Computer,
  key: string,
): Promise<string | undefined> {
  const { pin, home } = computer;
  if (finding || pin === undefined || home.length === 0) return undefined;
  finding = true;
  try {
    const host = await phone.find(pin);
    if (host === undefined || !isHomeHost(host) || home.includes(host))
      return undefined;
    // Anyone there can say that they have the pin. Only the computer can answer with it.
    const there = { ...computer, home: [host, ...home] };
    phone.trust(pinsOf([there]));
    const at = `https://${host}`;
    if (server.get()?.key !== key || !(await answersAt(at, key))) {
      phone.trust(pinsOf([server.get()?.computer]));
      return undefined;
    }
    learn(there);
    await goTo(at, key);
    return at;
  } finally {
    finding = false;
  }
}
