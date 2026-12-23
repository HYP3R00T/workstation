// A client of the running Core for programs on the owner's machine (such as the `ws` terminal client):
// it finds Core through its own note of where it runs (`home.running`), signs in with the owner token the way a browser does (a one-time link for
// a session cookie), and signs out when done. Only the owner can read the token.
import { readFile } from "node:fs/promises";
import type { ServerEvent } from "@workstation/protocol";
import type { Discovery } from "../core.ts";
import { resolveHome } from "../storage/home.ts";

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

/** Signs in to the Core running on `root` (the data home; `WORKSTATION_HOME` or `~/.workstation` unless given). */
export async function connect(root?: string): Promise<CoreClient> {
  const home = resolveHome(root);
  let discovery: Discovery;
  try {
    discovery = JSON.parse(await readFile(home.running, "utf8")) as Discovery;
  } catch {
    throw new Error("No running Core found: start it with `mise run server`.");
  }
  const token = (await readFile(home.token, "utf8")).trim();
  const link = await fetch(`${discovery.url}/api/login-links`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!link.ok)
    throw new Error(
      `Core at ${discovery.url} did not sign in (${link.status}).`,
    );
  const issued = new URL(((await link.json()) as { url: string }).url);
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
