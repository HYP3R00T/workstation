// Core on the home network: not there until the owner turns it on, encrypted with a key the phone knows, only for this
// network's own devices by this computer's own addresses, and no way in for the owner token.
import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { Agent, request } from "node:https";
import type { TLSSocket } from "node:tls";
import type {
  AskedSignIn,
  ConnectAddresses,
  ConnectCode,
  ConnectSetUp,
  ConnectState,
  RecordPage,
  Session,
} from "@workstation/protocol";
import { PAGE_KEY } from "@workstation/protocol/names";
import { afterAll, beforeAll, test } from "vitest";
import { homeNetworkFiles } from "../base/storage/home-network.ts";
import { homeCertificate } from "../safety/auth/certificate.ts";
import { client, EventStream, signIn } from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";
import { isFromHome } from "./home-network.ts";

const KEY = "k".repeat(64);

let s: ScriptedCore;
beforeAll(async () => {
  s = await scriptedCore({ homeAddresses: () => ["127.0.0.1"] });
});
afterAll(() => s?.close());

const turn = async (on: boolean) =>
  (await s.request<ConnectState>("PUT", "/api/connect/home", { on })).body.home;
/** Turns it on, and gives its `address:port`. */
const open = async (): Promise<string> => {
  const { addresses } = await turn(true);
  return addresses[0] ?? assert.fail("no address");
};

type Got = { status: number; body: string; cookie: string; pin: string };
/** Asks Core as a phone at home does; the certificate is looked at, not checked. */
const ask = (
  host: string,
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
) =>
  new Promise<Got>((resolve, reject) => {
    const req = request(`https://${host}${path}`, {
      method,
      headers,
      agent: new Agent({ rejectUnauthorized: false, keepAlive: false }),
    });
    req.once("error", reject);
    req.once("response", (res) => {
      const cert = (res.socket as TLSSocket).getPeerX509Certificate();
      let body = "";
      res.on("data", (part) => {
        body += part;
      });
      res.once("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body,
          cookie: res.headers["set-cookie"]?.[0] ?? "",
          pin: createHash("sha256")
            .update(
              cert?.publicKey.export({ type: "spki", format: "der" }) ?? "",
            )
            .digest("base64url"),
        }),
      );
    });
    req.end();
  });

/** What a link says. Tests are at an address that no phone would take (connect-link.test.ts). */
const saidBy = (url: string) => {
  const said = new URLSearchParams(new URL(url).hash.slice(1));
  return {
    code: said.get("c") ?? "",
    home: said.get("h")?.split(","),
    pin: said.get("p"),
  };
};
const code = async () => {
  const { body } = await s.request<ConnectCode>("POST", "/api/connect/code");
  return saidBy(body.url);
};

test("it is off until the owner turns it on, and off again at once", async () => {
  const before = (await s.request<ConnectState>("GET", "/api/connect")).body;
  assert.equal(before.home.on, false);
  assert.deepEqual(before.home.addresses, []);
  assert.equal((await s.request("POST", "/api/connect/code")).status, 409);

  const host = await open();
  assert.equal((await ask(host, "/api/session")).status, 401);
  await turn(false);
  // It closes once the answer is out.
  await new Promise((resolve) => setTimeout(resolve, 100));
  await assert.rejects(ask(host, "/api/session"), /ECONNREFUSED/);
});

test("it answers only to this computer's own addresses there, and to its own page", async () => {
  const host = await open();
  for (const other of [
    "desk.local",
    "evil.example:7443",
    "127.0.0.1",
    "localhost",
  ])
    assert.equal(
      (await ask(host, "/api/session", { host: other })).status,
      421,
      other,
    );
  const asks = "/api/sign-in-asks/claim";
  for (const origin of [s.core.url, "https://elsewhere.example"])
    assert.equal((await ask(host, asks, { origin }, "POST")).status, 403);
  // Its own page's request gets further: it only lacks a body.
  assert.equal(
    (await ask(host, asks, { origin: `https://${host}` }, "POST")).status,
    415,
  );
  // And Core's own address does not take the name of the one at home.
  const here = await fetch(`${s.core.url}/api/session`);
  assert.equal(here.status, 401);
});

test("only a private address, or this computer, gets a word in", () => {
  const own = ["192.168.1.50"];
  const from = (remoteAddress: string, localAddress = "192.168.1.50") =>
    isFromHome({ localAddress, remoteAddress }, own);
  assert.equal(from("192.168.1.20"), true);
  assert.equal(from("192.168.1.50"), true);
  assert.equal(from("8.8.8.8"), false);
  assert.equal(from("100.64.0.10"), false);
  assert.equal(from("127.0.0.1"), false);
  // Another network of this computer's, such as Tailscale's.
  assert.equal(from("192.168.1.20", "100.64.0.10"), false);
  assert.equal(
    isFromHome({ localAddress: undefined, remoteAddress: undefined }, own),
    false,
  );
});

test("the owner token is no key there", async () => {
  const host = await open();
  const token = (await readFile(s.core.home.token, "utf8")).trim();
  for (const path of ["/api/login-links", "/api/connect-setup", "/api/web"])
    assert.equal(
      (await ask(host, path, { authorization: `Bearer ${token}` }, "POST"))
        .status,
      403,
    );
});

test("a code from the window signs a phone in once, and its yes counts", async () => {
  const host = await open();
  const link = await code();
  assert.deepEqual(link.home, [host]);
  const login = await ask(host, `/login?code=${link.code}`);
  assert.equal(login.status, 303);
  assert.match(login.cookie, /; Secure$/);
  assert.equal(login.pin, link.pin);
  const cookie = login.cookie.split(";")[0] ?? "";
  const session = JSON.parse(
    (await ask(host, "/api/session", { cookie })).body,
  ) as Session;
  assert.equal(session.waits, undefined);

  // It learns where the computer is now.
  const addresses = JSON.parse(
    (await ask(host, "/api/connect/addresses", { cookie })).body,
  ) as ConnectAddresses;
  assert.deepEqual(addresses.home, [host]);
  assert.equal(addresses.pin, link.pin);
  assert.equal((await ask(host, "/api/connect/addresses")).status, 401);

  const again = await ask(host, `/login?code=${link.code}`);
  assert.equal(again.cookie, "");
  const { entries } = (await s.request<RecordPage>("GET", "/api/record")).body;
  assert.ok(entries.some(({ text }) => text.startsWith("Connect a phone")));
});

test("a code from the terminal waits for Allow, also when no window is open", async () => {
  const host = await open();
  const token = (await readFile(s.core.home.token, "utf8")).trim();
  const answer = await fetch(`${s.core.url}/api/connect-setup`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ code: true }),
  });
  const made = (await answer.json()) as ConnectSetUp;
  const link = saidBy(made.code?.url ?? "");
  const login = await ask(host, `/login?code=${link.code}`);
  const cookie = login.cookie.split(";")[0] ?? "";
  const mine = async () =>
    JSON.parse((await ask(host, "/api/session", { cookie })).body) as Session;
  const { id, waits } = await mine();
  assert.equal(waits, true);
  assert.equal(
    (await ask(host, `/api/sessions/${id}/allow`, { cookie }, "POST")).status,
    403,
  );
  assert.equal(
    (await ask(host, "/api/connect/code", { cookie }, "POST")).status,
    403,
  );
  await s.request("POST", `/api/sessions/${id}/allow`);
  assert.equal((await mine()).waits, undefined);
});

test("a device at home may ask with digits only while the page for it is open", async () => {
  const host = await open();
  const asks = () => ask(host, "/api/sign-in-asks", {}, "POST");
  assert.equal((await asks()).status, 403);
  const window = await EventStream.open(s.core.url, s.cookie);
  try {
    await s.request("PUT", "/api/connect/open", { on: true });
    const got = await asks();
    assert.equal(got.status, 200);
    const { code } = JSON.parse(got.body) as AskedSignIn;
    const told = await window.next("sign-ins", (event) =>
      event.asks.some((one) => one.code === code),
    );
    assert.equal(told.asks.find((one) => one.code === code)?.home, true);
    // Those at home cannot take the places of what asks from here.
    await asks();
    await asks();
    assert.equal((await asks()).status, 429);
    const here = client(() => ({ url: s.core.url, cookie: "" }));
    assert.equal((await here("POST", "/api/sign-in-asks")).status, 200);
    await s.request("PUT", "/api/connect/open", { on: false });
    assert.equal((await asks()).status, 403);
  } finally {
    await window.close();
  }
});

test("a neighbour who guesses all the time does not lock the owner out", async () => {
  const host = await open();
  let last = "";
  for (let n = 0; n < 12; n++)
    last = await new Promise((resolve, reject) => {
      request(
        `https://${host}/login?code=wrong`,
        { agent: new Agent({ rejectUnauthorized: false }) },
        (res) => {
          res.resume();
          resolve(res.headers.location ?? "");
        },
      )
        .once("error", reject)
        .end();
    });
  assert.equal(last, "/?login=rate_limited");
  const cookie = await signIn(s.core.url, s.core.home.token);
  assert.notEqual(cookie, "");
});

test("opening the app starts the 30 days anew, but only with the page's key", async () => {
  const cookie = await signIn(s.core.url, s.core.home.token);
  const page = client(() => ({ url: s.core.url, cookie }));
  const open = (headers: Record<string, string>) =>
    fetch(`${s.core.url}/api/session`, { headers: { cookie, ...headers } });
  const real = Date.now;
  try {
    // Before a page took a key, none is right.
    const later = real() + 2 * 24 * 60 * 60 * 1000;
    Date.now = () => later;
    assert.equal(
      (await open({ [PAGE_KEY]: KEY })).headers.get("set-cookie"),
      null,
    );
    Date.now = real;
    await page("POST", "/api/session/page", { key: KEY });
    Date.now = () => later;
    assert.equal((await open({})).headers.get("set-cookie"), null);
    assert.equal(
      (await open({ [PAGE_KEY]: "x".repeat(64) })).headers.get("set-cookie"),
      null,
    );
    assert.match(
      (await open({ [PAGE_KEY]: KEY })).headers.get("set-cookie") ?? "",
      /Max-Age=2\d{6}/,
    );
  } finally {
    Date.now = real;
  }
});

test("the key is the owner's alone, and outlives its certificate", async () => {
  await open();
  const home = s.core.home.root;
  const files = homeNetworkFiles(home);
  for (const file of Object.values(files))
    assert.equal((await stat(file)).mode & 0o777, 0o600);
  const now = await homeCertificate(home);
  assert.deepEqual(await homeCertificate(home), now);
  const cert = new X509Certificate(now.cert);
  assert.equal(cert.ca, false);
  const anew = await homeCertificate(home, cert.validToDate.getTime() - 1000);
  assert.equal(anew.pin, now.pin);
  assert.notEqual(anew.cert, now.cert);
});
