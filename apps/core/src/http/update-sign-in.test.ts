// Who may update the installed Workstation: only a sign-in that may answer for the owner, and only
// from Workstation's own page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Session } from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { client, EventStream, signIn } from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";

// Core runs from a folder of code here, so past the check there is nothing to update: 409.
const UPDATE = "/api/about/update";

let s: ScriptedCore;

beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s?.close());

test("a page at another port, such as Workstation Dev, starts no update with the owner's sign-in", async () => {
  // The browser sends the owner's sign-in along to every port of a name.
  for (const origin of ["http://127.0.0.1:5174", "http://dev.localhost:5174"])
    assert.equal(
      (
        await fetch(`${s.core.url}${UPDATE}`, {
          method: "POST",
          headers: { cookie: s.cookie, origin },
        })
      ).status,
      403,
      origin,
    );
});

test("a sign-in that waits, or the owner token's own, starts none; one that may gets through", async () => {
  const { url, home } = s.core;
  const window = await EventStream.open(url, s.cookie);
  try {
    for (const kind of ["command", "desktop", undefined] as const) {
      const cookie = await signIn(url, home.token, kind);
      const request = client(() => ({ url, cookie }));
      assert.equal((await request("POST", UPDATE)).status, 403, kind);
      if (kind === "command") continue;
      const { id } = (await request<Session>("GET", "/api/session")).body;
      await s.request("POST", `/api/sessions/${id}/allow`);
      assert.equal((await request("POST", UPDATE)).status, 409, kind);
    }
    const token = (await readFile(home.token, "utf8")).trim();
    const headers = { authorization: `Bearer ${token}` };
    const { status } = await fetch(`${url}${UPDATE}`, {
      method: "POST",
      headers,
    });
    assert.equal(status, 401);
  } finally {
    await window.close();
  }
});
