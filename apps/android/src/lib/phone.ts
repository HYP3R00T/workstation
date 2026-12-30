// What the app asks of Android itself (modules/computer): whom to trust at home, the sign-in cookies, the camera,
// and what goes on with the networks.
import { requireNativeModule } from "expo";

/** What Android says about a permission. */
type Allowed = { granted: boolean; canAskAgain: boolean };

type Native = {
  trust(pins: Record<string, string>): void;
  hasVpn(): boolean;
  cookiesAt(url: string): Promise<string>;
  setCookie(url: string, cookie: string): Promise<boolean>;
  find(pin: string): Promise<string | null>;
  hasCamera(): Promise<Allowed>;
  askForCamera(): Promise<Allowed>;
  addListener(event: "onNetwork", listener: () => void): { remove(): void };
};

export type Camera = "allowed" | "refused" | "blocked";

const native = requireNativeModule<Native>("Computer");

export const phone = {
  /** For each address at home, the pin of the only certificate that counts there. */
  trust: (pins: Record<string, string>): void => native.trust(pins),
  hasVpn: (): boolean => native.hasVpn(),
  cookiesAt: (origin: string): Promise<string> => native.cookiesAt(origin),
  setCookie: async (origin: string, cookie: string): Promise<void> => {
    await native.setCookie(origin, cookie);
  },
  hasCamera: async (): Promise<boolean> => (await native.hasCamera()).granted,
  /** Asks for the camera. "blocked" means that Android asks no more, and only its settings can allow it. */
  askForCamera: async (): Promise<Camera> => {
    const { granted, canAskAgain } = await native.askForCamera();
    if (granted) return "allowed";
    return canAskAgain ? "refused" : "blocked";
  },
  /** Where the computer with this pin is on the network now, as `address:port`. */
  find: async (pin: string): Promise<string | undefined> =>
    (await native.find(pin)) ?? undefined,
  /** Runs `then` whenever a network comes or goes. Returns what ends that. */
  onNetwork: (then: () => void): (() => void) => {
    const listening = native.addListener("onNetwork", then);
    return () => listening.remove();
  },
};
