// The phone's address: Core answers there only once the owner set it, to that name alone, and never to the open internet.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { afterAll, beforeAll, test } from "vitest";
import {
  keepPhoneAddress,
  phoneAddress,
  phoneOrigin,
} from "../base/storage/phone-address.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";

const PHONE = "https://computer.example.ts.net";

let s: ScriptedCore;

beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s?.close());

/** Asks Core as the private network hands it on: under the name the phone used. */
const ask = (
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
) =>
  new Promise<{ status: number; cookie: string }>((resolve, reject) => {
    const req = request(`${s.core.url}${path}`, {
      method,
      headers: { host: new URL(PHONE).host, ...headers },
    });
    req.once("error", reject);
    req.once("response", (res) => {
      res.resume();
      resolve({
        status: res.statusCode ?? 0,
        cookie: res.headers["set-cookie"]?.[0] ?? "",
      });
    });
    req.end();
  });

test("only an https name of a private network is taken", () => {
  assert.equal(phoneOrigin(`${PHONE}/`), PHONE);
  assert.equal(phoneOrigin(`${PHONE}:8443`), `${PHONE}:8443`);
  for (const no of [
    "computer.example.ts.net",
    "http://computer.example.ts.net",
    `${PHONE}/page`,
    "https://me@computer.example.ts.net",
    "https://localhost",
    "https://dev.localhost",
    "https://127.0.0.1",
    "*",
  ])
    assert.equal(phoneOrigin(no), undefined, no);
});

test("Core answers there only while the address is set", async () => {
  const home = s.core.home.root;
  assert.equal(phoneAddress(home), undefined);
  assert.equal((await ask("/api/session")).status, 421);
  keepPhoneAddress(home, PHONE);
  try {
    // It asks for a sign-in there, as in any browser.
    assert.equal((await ask("/api/session")).status, 401);
    assert.equal(
      (await ask("/api/session", { host: "other.example.ts.net" })).status,
      421,
    );
    assert.equal(
      (await ask("/api/session", { "tailscale-funnel-request": "?1" })).status,
      403,
    );
  } finally {
    keepPhoneAddress(home, undefined);
  }
  assert.equal((await ask("/api/session")).status, 421);
});

test("a change comes from the phone's own page, over https, and never with the owner token", async () => {
  const home = s.core.home.root;
  keepPhoneAddress(home, PHONE);
  try {
    const asks = "/api/sign-in-asks";
    assert.equal((await ask(asks, { origin: PHONE }, "POST")).status, 200);
    for (const origin of [s.core.url, "https://elsewhere.example"])
      assert.equal((await ask(asks, { origin }, "POST")).status, 403, origin);

    const token = (await readFile(s.core.home.token, "utf8")).trim();
    const authorization = `Bearer ${token}`;
    assert.equal(
      (await ask("/api/login-links", { authorization }, "POST")).status,
      403,
    );

    const code = new URL(s.core.loginLink()).search;
    const { status, cookie } = await ask(`/login${code}`);
    assert.equal(status, 303);
    assert.match(cookie, /; Secure$/);
    const here = await fetch(
      `${s.core.url}/login${new URL(s.core.loginLink()).search}`,
      { redirect: "manual" },
    );
    assert.doesNotMatch(here.headers.get("set-cookie") ?? "", /Secure/);
  } finally {
    keepPhoneAddress(home, undefined);
  }
});
