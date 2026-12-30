// Whether Core also answers on the owner's home network (http/home-network.ts), and the key and certificate it shows
// there. Off until the owner turns it on.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** In the part of the machine folder that no agent reaches. */
const at = (home: string, name: string) => join(home, "core", name);

export const homeNetworkFiles = (home: string) => ({
  key: at(home, "home-network.key"),
  certificate: at(home, "home-network.crt"),
});

export const homeNetworkIsOn = (home: string): boolean =>
  existsSync(at(home, "home-network-on"));

export function keepHomeNetwork(home: string, on: boolean): void {
  const file = at(home, "home-network-on");
  if (!on) rmSync(file, { force: true });
  else {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, "", { mode: 0o600 });
  }
}
