// What the app asks of Android itself (modules/computer): whom to trust at home, the sign-in cookies, Google's scanner,
// and what goes on with the networks.
import { requireNativeModule } from "expo";

type Native = {
  trust(pins: Record<string, string>): void;
  hasVpn(): boolean;
  cookiesAt(url: string): Promise<string>;
  setCookie(url: string, cookie: string): Promise<boolean>;
  getScanner(): Promise<void>;
  scan(): Promise<string | null>;
  find(pin: string): Promise<string | null>;
  addListener(event: "onNetwork", listener: () => void): { remove(): void };
  addListener(
    event: "onScanner",
    listener: (at: { part: number }) => void,
  ): { remove(): void };
};

const native = requireNativeModule<Native>("Computer");

export const phone = {
  /** For each address at home, the pin of the only certificate that counts there. */
  trust: (pins: Record<string, string>): void => native.trust(pins),
  hasVpn: (): boolean => native.hasVpn(),
  cookiesAt: (origin: string): Promise<string> => native.cookiesAt(origin),
  setCookie: async (origin: string, cookie: string): Promise<void> => {
    await native.setCookie(origin, cookie);
  },
  /** Has Google fetch its scanner, and says how much of it is here, from 0 to 1. Fails when Google cannot. */
  getScanner: async (told: (part: number) => void): Promise<void> => {
    const listening = native.addListener("onScanner", ({ part }) => told(part));
    try {
      await native.getScanner();
    } finally {
      listening.remove();
    }
  },
  /** What a QR code says; undefined when the person went back. Fails where Google's scanner is not there. */
  scan: async (): Promise<string | undefined> =>
    (await native.scan()) ?? undefined,
  /** Where the computer with this pin is on the network now, as `address:port`. */
  find: async (pin: string): Promise<string | undefined> =>
    (await native.find(pin)) ?? undefined,
  /** Runs `then` whenever a network comes or goes. Returns what ends that. */
  onNetwork: (then: () => void): (() => void) => {
    const listening = native.addListener("onNetwork", then);
    return () => listening.remove();
  },
};
