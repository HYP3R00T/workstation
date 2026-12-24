// Who may keep or leave a trial of the installed Workstation: only a sign-in that may answer for the owner, and only
// from Workstation's own page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Session } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { client, EventStream, signIn } from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";

// Core runs from a folder of code here, so past the check there is no trial to end: 409.
const ENDS = [
  ["GET", "/api/trial/back"],
  ["POST", "/api/trial/keep"],
  ["POST", "/api/trial/back"],
] as const;

let s: ScriptedCore;

beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s?.close());

test("a page at another port, such as Workstation Dev, ends no trial with the owner's sign-in", async () => {
  // The browser sends the owner's sign-in along to every port of a name.
  for (const origin of ["http://127.0.0.1:5174", "http://dev.localhost:5174"])
    for (const [method, path] of ENDS) {
      if (method === "GET") continue;
      const { status } = await fetch(`${s.core.url}${path}`, {
        method,
        headers: { cookie: s.cookie, origin },
      });
      assert.equal(status, 403, `${origin} ${path}`);
    }
});

test("a sign-in that waits, or the owner token's own, ends no trial; one that may gets through", async () => {
  const { url, home } = s.core;
  const window = await EventStream.open(url, s.cookie);
  try {
    for (const kind of ["command", "desktop", undefined] as const) {
      const cookie = await signIn(url, home.token, kind);
      const request = client(() => ({ url, cookie }));
      for (const [method, path] of ENDS)
        assert.equal(
          (await request(method, path)).status,
          method === "GET" ? 409 : 403,
          `${kind} ${path}`,
        );
      if (kind === "command") continue;
      const { id } = (await request<Session>("GET", "/api/session")).body;
      await s.request("POST", `/api/sessions/${id}/allow`);
      for (const [method, path] of ENDS)
        assert.equal((await request(method, path)).status, 409, path);
    }
    const token = (await readFile(home.token, "utf8")).trim();
    for (const [method, path] of ENDS) {
      const headers = { authorization: `Bearer ${token}` };
      const { status } = await fetch(`${url}${path}`, { method, headers });
      assert.equal(status, 401, path);
    }
  } finally {
    await window.close();
  }
});
