// The whole way in, but for the camera: the link that Core makes for its code, read by the app, and the sign-in with it
// over the home network. A stand-in for Android's own requests holds to the pin and keeps the cookies.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { Agent, request } from "node:https";
import { type AddressInfo, createServer } from "node:net";
import type { TLSSocket } from "node:tls";
import { afterAll, beforeAll, test, vi } from "vitest";
import {
  type ScriptedCore,
  scriptedCore,
} from "../../../core/src/testing/scripted-core.ts";

/** An address at home that a link may hold. The Core of this test is at 127.0.0.1, which no link may. */
const HOME = "192.168.1.20";
const HERE = "127.0.0.1";

const android = vi.hoisted(() => ({
  pins: {} as Record<string, string>,
  cookies: new Map<string, string>(),
  kept: new Map<string, string>(),
}));
vi.mock("./phone", () => ({
  phone: {
    trust: (pins: Record<string, string>) => {
      android.pins = pins;
    },
    cookiesAt: async (at: string) => android.cookies.get(at) ?? "",
    setCookie: async () => undefined,
  },
}));
vi.mock("./keep", () => ({
  keep: {
    get: (key: string) => android.kept.get(key),
    set: (key: string, value: string) => android.kept.set(key, value),
    drop: async (key: string) => void android.kept.delete(key),
  },
}));
vi.mock("expo-crypto", () => ({
  getRandomBytes: (length: number) => new Uint8Array(length).fill(7),
}));

function fetchAsAndroid(
  url: string,
  { method = "GET", headers = {}, body }: RequestInit = {},
): Promise<Response> {
  const to = new URL(url);
  const cookie = android.cookies.get(to.origin);
  return new Promise((resolve, reject) => {
    const req = request(url.replace(HOME, HERE), {
      method,
      headers: {
        ...(headers as Record<string, string>),
        ...(cookie === undefined ? {} : { cookie }),
      },
      agent: new Agent({ rejectUnauthorized: false, keepAlive: false }),
    });
    req.once("socket", (socket) =>
      socket.once("secureConnect", () => {
        const key = (socket as TLSSocket)
          .getPeerX509Certificate()
          ?.publicKey.export({ type: "spki", format: "der" });
        const pin = createHash("sha256")
          .update(key ?? "")
          .digest("base64url");
        if (android.pins[to.hostname] !== pin)
          req.destroy(new Error("not the computer's key"));
      }),
    );
    req.once("error", reject);
    req.once("response", async (res) => {
      const set = res.headers["set-cookie"]?.[0]?.split(";")[0];
      if (set !== undefined) android.cookies.set(to.origin, set);
      let text = "";
      for await (const part of res) text += part;
      resolve(new Response(text || null, { status: res.statusCode ?? 0 }));
    });
    req.end(body);
  });
}

const { connectBy, readLink } = await import("./links");

let s: ScriptedCore;
beforeAll(async () => {
  // Workstation Dev has a page of its own address. Here that is Core's own, so that nothing asks the real one.
  const probe = createServer().listen(0, HERE);
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, "close");
  s = await scriptedCore({
    homeAddresses: () => [HERE],
    port,
    webOrigin: `http://${HERE}:${port}`,
  });
  await s.request("PUT", "/api/connect/home", { on: true });
  const fetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    url.startsWith(`https://${HOME}`)
      ? fetchAsAndroid(url, init)
      : fetch(url, init),
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await s?.close();
});

/** The link in a new QR code, as the app reads it. */
async function scanned() {
  const { body } = await s.request<{ url: string }>(
    "POST",
    "/api/connect/code",
  );
  assert.equal(body.url.split("#")[0], "workstation-dev://connect");
  const read = readLink(body.url.replaceAll(HERE, HOME));
  return "link" in read ? read.link : assert.fail(read.problem);
}

test("the app connects with the code that Workstation Dev shows, once", async () => {
  const link = await scanned();

  // Someone else at that address, with another key, gets nothing: not even the code.
  const other = { ...link, pin: "x".repeat(43) };
  const refused = await connectBy(other);
  assert.equal(refused.ok, false);
  assert.equal(android.cookies.size, 0);

  const answer = await connectBy(link);
  assert.ok(answer.ok, answer.ok ? "" : answer.problem);
  assert.equal(answer.value.at, `https://${link.home[0]}`);
  assert.equal(answer.value.waits, false);

  android.cookies.clear();
  const again = await connectBy(link);
  assert.ok(!again.ok);
  assert.match(again.problem, /used already/);
});
