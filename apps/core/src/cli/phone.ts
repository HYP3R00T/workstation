// `workstation phone`: lets the owner's phone in from a terminal, and shows the QR code that connects it. A program can
// run it too, so what the code signs in waits until the owner presses Allow in a window (http/connect.ts, setUp).
import type { ConnectSetUp } from "@workstation/protocol";
import { encode } from "uqr";
import type { Home } from "../base/storage/home.ts";
import {
  homeNetworkIsOn,
  keepHomeNetwork,
} from "../base/storage/home-network.ts";
import {
  keepPhoneAddress,
  phoneAddress,
  phoneOrigin,
} from "../base/storage/phone-address.ts";
import { webIsOn } from "../base/storage/web-switch.ts";
import { setUpConnect, tellWeb } from "../install/lifecycle/client.ts";

type Terminal = {
  home: Home;
  /** Whether Core runs. */
  runs: boolean;
  /** Starts Core where it does not run; says why when it cannot. */
  start(): Promise<boolean>;
  say(text: string, about?: object): void;
  fail(why: string): void;
  /** Asks yes or no; undefined where nobody can answer. */
  ask(question: string): Promise<boolean | undefined>;
};

const HOME =
  "Also open it on your home network? Everyone on your Wi-Fi can then reach the sign-in page, and nobody gets in without a code.";

/** Two rows of the code in each line, dark on white whatever the terminal's colours are. */
export function qrLines(text: string): string[] {
  const { data, size } = encode(text, { ecc: "L", border: 2 });
  const lines: string[] = [];
  for (let y = 0; y < size; y += 2) {
    const line = Array.from({ length: size }, (_, x) => {
      const [top, bottom] = [data[y]?.[x], data[y + 1]?.[x]];
      if (top) return bottom ? "█" : "▀";
      return bottom ? "▄" : " ";
    });
    lines.push(`\x1b[38;5;16;48;5;231m${line.join("")}\x1b[0m`);
  }
  return lines;
}

/** The home network and Tailscale as they stand, one line each. */
function ways({ home, away }: ConnectSetUp["state"]): string[] {
  const lines: string[] = [];
  if (home.on)
    lines.push(
      home.problem ??
        (home.addresses.length === 0
          ? "Home network: on, but this computer is on none now."
          : `✓ Home network: ${home.addresses.join(", ")}`),
    );
  if (home.on && home.firewall !== undefined)
    lines.push(
      `  If your phone gets no answer at home, let it through the firewall:\n  ${home.firewall}`,
    );
  if (away.address !== undefined)
    lines.push(`✓ Tailscale: ${away.address.replace("https://", "")}`);
  if (away.need !== undefined)
    lines.push(
      [away.need.text, away.need.command, away.need.link]
        .filter((part) => part !== undefined)
        .join("\n  "),
    );
  return lines;
}

/** Turns one or both off, also while Core does not run. */
async function close(terminal: Terminal, both: boolean): Promise<void> {
  const { home, runs, say } = terminal;
  if (runs)
    await setUpConnect(home, { home: false, ...(both ? { away: false } : {}) });
  else {
    keepHomeNetwork(home.root, false);
    if (both) keepPhoneAddress(home.root, undefined);
  }
  say(
    both
      ? "Workstation opens on this computer only."
      : "The home network is off.",
    both ? { address: null } : { home: false },
  );
}

/** An address of the owner's own private network, given by hand. */
async function byHand(terminal: Terminal, to: string): Promise<void> {
  const { home, runs, say, fail } = terminal;
  const origin = phoneOrigin(to);
  if (origin === undefined)
    return fail(
      "Say home on, home off or off, or the address your private network gives this computer, such as https://computer.example.ts.net",
    );
  keepPhoneAddress(home.root, origin);
  // Ends the lines that are open, so the address from before closes at once.
  if (runs) await tellWeb(home);
  const closed = webIsOn(home.root)
    ? ""
    : "\nThe browser version is off, so a browser does not open it yet: workstation web on";
  say(`Open this on your phone: ${origin}${closed}`, { address: origin });
}

async function connect(terminal: Terminal, openHome: boolean): Promise<void> {
  const { home, start, say, fail, ask } = terminal;
  if (!(await start())) return;
  const toHome =
    openHome || (!homeNetworkIsOn(home.root) && (await ask(HOME)) === true);
  // An address given by hand stays. For the home network alone, Tailscale is left as it is.
  const given = phoneAddress(home.root);
  const toAway =
    !openHome && (given === undefined || given.endsWith(".ts.net"));
  const { state, code } = await setUpConnect(home, {
    ...(toHome ? { home: true } : {}),
    ...(toAway ? { away: true } : {}),
    code: true,
  });
  const lines = ways(state);
  if (code === undefined)
    return fail([...lines, "There is no way in for a phone yet."].join("\n"));
  const qr = qrLines(code.url);
  const fits =
    (process.stdout.columns ?? 0) >=
    encode(code.url, { ecc: "L", border: 2 }).size;
  say(
    [
      ...lines,
      "",
      ...(fits
        ? qr
        : ["Make this window wider and run it again to see the code to scan."]),
      "",
      "Scan this with your phone. It works once, for 5 minutes.",
      "Then press Allow in Workstation on this computer.",
      "To close it again: workstation phone off",
    ].join("\n"),
    { state, ...code },
  );
}

export async function phone(
  terminal: Terminal,
  [to, how]: readonly string[],
): Promise<void> {
  if (to === undefined) return connect(terminal, false);
  if (to === "off") return close(terminal, true);
  if (to !== "home") return byHand(terminal, to);
  if (how === "on") return connect(terminal, true);
  if (how === "off") return close(terminal, false);
  terminal.fail("Say home on or home off.");
}
