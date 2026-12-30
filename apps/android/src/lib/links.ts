// Links that connect this phone: from a QR code, from the camera app or from a website. Whoever opens one from outside
// the app is asked first, since anyone can send one.
import {
  type ConnectLink,
  readConnectLink,
} from "@workstation/protocol/connect-link";
import { phone } from "./phone";
import {
  type Answer,
  answersAt,
  forgetServer,
  request,
  type SignedIn,
  server,
  signIn,
} from "./server";
import { createStore } from "./store";
import { type Computer, originsOf, pinsOf, reach } from "./ways";

export type Read = { link: ConnectLink } | { problem: string };

export function readLink(text: string): Read {
  const link = readConnectLink(text);
  if (link === "newer")
    return {
      problem: "This code is from a newer Workstation. Update the app.",
    };
  return link === undefined
    ? { problem: "That is not a code from Workstation." }
    : { link };
}

/** The link the app was opened with, until it is answered. */
export const incoming = createStore<Read | undefined>(undefined);

export const computerOf = ({
  name,
  home,
  pin,
  away,
}: ConnectLink): Computer => ({
  name,
  home,
  ...(pin === undefined ? {} : { pin }),
  ...(away === undefined ? {} : { away }),
});

const wait = (ms: number) =>
  new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), ms));

/** Signs in with a link, at the address that answers. Status 0 means that none did. */
export async function connectBy(link: ConnectLink): Promise<Answer<SignedIn>> {
  const computer = computerOf(link);
  const before = server.get()?.computer;
  phone.trust(pinsOf([before, computer]));
  const at = await reach(computer, (origin) => answersAt(origin), wait);
  const answer: Answer<SignedIn> =
    at === undefined
      ? { ok: false, status: 0, problem: "Your computer did not answer." }
      : await signIn(computer, at, link.code);
  if (!answer.ok) phone.trust(pinsOf([before]));
  return answer;
}

/** Leaves the computer this phone is signed in to, unless the new one is the same: there the new sign-in took its place. */
export async function leaveFor(next: ConnectLink): Promise<void> {
  const now = server.get();
  if (now === undefined) return;
  const taken = new Set(originsOf(computerOf(next)));
  if (originsOf(now.computer).some((origin) => taken.has(origin))) return;
  await request("POST", "/api/logout");
  await forgetServer();
}
