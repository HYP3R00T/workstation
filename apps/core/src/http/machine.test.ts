// What Preferences asks of this computer, over HTTP: backups, start at login, and the licences of what Workstation is made of.
import assert from "node:assert/strict";
import type {
  BackupState,
  Licence,
  LoginStartState,
} from "@workstation/protocol";
import { afterAll, beforeAll, test } from "vitest";
import { until } from "../testing/helpers.ts";
import { type ScriptedCore, scriptedCore } from "../testing/scripted-core.ts";

let s: ScriptedCore;
beforeAll(async () => {
  s = await scriptedCore();
});
afterAll(() => s.close());

test("a backup is made apart from Core, listed and checked", async () => {
  const state = async () =>
    (await s.request<BackupState>("GET", "/api/backups")).body;
  assert.deepEqual((await state()).backups, []);
  const made = await s.request<BackupState>("POST", "/api/backups");
  assert.equal(made.status, 202);
  assert.equal(made.body.running, true);
  const [backup] = await until(async () => {
    const { backups, running } = await state();
    return backups.length === 1 && !running ? backups : undefined;
  }, 30_000);
  assert.ok(backup);
  const checked = await s.request<{ files: number }>(
    "POST",
    "/api/backups/check",
    { name: backup.name },
  );
  assert.equal(checked.status, 200);
  assert.ok(checked.body.files > 0);
});

test("only a backup that is listed is checked or restored", async () => {
  for (const action of ["check", "restore"])
    assert.equal(
      (
        await s.request("POST", `/api/backups/${action}`, {
          name: "../data/core/owner-token",
        })
      ).status,
      404,
    );
});

test("a Core with a machine folder of its own does not start at login", async () => {
  const { body } = await s.request<LoginStartState>("GET", "/api/login-start");
  assert.deepEqual(body, { available: false, on: false });
  const set = await s.request("PUT", "/api/login-start", { on: true });
  assert.equal(set.status, 409);
});

test("the licences name each package that is part of Workstation", async () => {
  const { status, body } = await s.request<{ licences: Licence[] }>(
    "GET",
    "/api/licences",
  );
  assert.equal(status, 200);
  const react = body.licences.find(({ name }) => name === "react");
  assert.equal(react?.licence, "MIT");
  assert.ok(
    !body.licences.some(({ name }) => name.startsWith("@workstation/")),
  );
});
