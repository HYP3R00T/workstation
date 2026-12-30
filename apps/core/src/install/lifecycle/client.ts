// A client of the running Core for programs on the owner's machine (such as `workstation chat`):
// it finds Core through its own note of where it runs (`home.running`), signs in with the owner token the way a browser does (a one-time link for
// a session cookie), and signs out when done. Only the owner can read the token.
import { readFile } from "node:fs/promises";
import {
  type ConnectSetUp,
  type ConnectSetup,
  LoginLink,
  type ServerEvent,
} from "@workstation/protocol";
import type { Discovery } from "../../base/storage/discovery.ts";
import { type Home, resolveHome } from "../../base/storage/home.ts";
import type { WebAnswer } from "../../base/storage/web-switch.ts";
import type { OwnClient } from "../../safety/auth/auth.ts";

export type CoreClient = {
  url: string;
  request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }>;
  /** Reads Core's event stream for one conversation until `signal` aborts or the stream ends. */
  events(
    conversation: number | undefined,
    onEvent: (event: ServerEvent) => void,
    signal: AbortSignal,
  ): Promise<void>;
  /** Ends the session this client signed in with. */
  close(): Promise<void>;
};

/** Asks Core as the owner, whose token only they can read. */
async function asOwner(
  home: Home,
  path: string,
  body?: unknown,
): Promise<Response> {
  let url: string;
  try {
    ({ url } = JSON.parse(await readFile(home.running, "utf8")) as Discovery);
  } catch {
    throw new Error("Workstation is not running.");
  }
  const token = (await readFile(home.token, "utf8")).trim();
  const answer = await fetch(`${url}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!answer.ok)
    throw new Error(`Core at ${url} refused ${path} (${answer.status}).`);
  return answer;
}

/** A link that signs in once: a browser, or this program itself. */
export const loginLink = async (
  home: Home,
  kind?: OwnClient,
): Promise<string> =>
  LoginLink.parse(
    await (
      await asOwner(
        home,
        `/api/login-links${kind === undefined ? "" : `?for=${kind}`}`,
      )
    ).json(),
  ).url;

/** Has a running Core look at the switch of the page again (base/storage/web-switch.ts); gives why the page could not open. */
export const tellWeb = async (home: Home): Promise<string | undefined> =>
  ((await (await asOwner(home, "/api/web")).json()) as WebAnswer).problem;

/** Opens or closes the ways in for other devices, and gets a code for a phone (http/connect.ts). */
export const setUpConnect = async (
  home: Home,
  order: ConnectSetup,
): Promise<ConnectSetUp> =>
  (await (
    await asOwner(home, "/api/connect-setup", order)
  ).json()) as ConnectSetUp;

/** Has a running Core read again which versions the owner gets (releases.ts). */
export const tellChannel = async (home: Home): Promise<void> => {
  await asOwner(home, "/api/channel");
};

/** Signs in to the Core running on `root` (the data home; `WORKSTATION_HOME` or `~/.workstation` unless given). */
export async function connect(root?: string): Promise<CoreClient> {
  const home = resolveHome(root);
  const issued = new URL(await loginLink(home, "command"));
  const discovery = JSON.parse(
    await readFile(home.running, "utf8"),
  ) as Discovery;
  // The link may point at the web dev server; Core itself takes it as well.
  const login = await fetch(
    `${discovery.url}${issued.pathname}${issued.search}`,
    { redirect: "manual" },
  );
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  if (login.status !== 303 || cookie === undefined)
    throw new Error(`Signing in to Core failed (${login.status}).`);
  const request = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${discovery.url}${path}`, {
      method,
      headers: {
        cookie,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text === "" ? undefined : JSON.parse(text)) as T,
    };
  };
  return {
    url: discovery.url,
    request,
    async events(conversation, onEvent, signal) {
      const query =
        conversation === undefined ? "" : `?conversation=${conversation}`;
      const response = await fetch(`${discovery.url}/api/events${query}`, {
        headers: { cookie, accept: "text/event-stream" },
        signal,
      });
      if (!response.ok || response.body === null)
        throw new Error(`The event stream did not open (${response.status}).`);
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        for await (const chunk of response.body) {
          buffer += decoder.decode(chunk, { stream: true });
          let end = buffer.indexOf("\n\n");
          while (end >= 0) {
            const frame = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = frame
              .split("\n")
              .filter((line) => line.startsWith("data: "))
              .map((line) => line.slice(6))
              .join("\n");
            if (data !== "") onEvent(JSON.parse(data) as ServerEvent);
            end = buffer.indexOf("\n\n");
          }
        }
      } catch (error) {
        if (!signal.aborted) throw error;
      }
    },
    async close() {
      await request("POST", "/api/logout").catch(() => undefined);
    },
  };
}
