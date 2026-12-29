import assert from "node:assert/strict";
import { test } from "vitest";
import { blockedBy, fenceHelp, helpText, windowHelp } from "./fence-help.ts";

const system = (files: Record<string, string>) => (path: string) =>
  files[path.replace("/proc/sys/", "")];

test("finds what blocks user namespaces, and nothing on a system without a rule", () => {
  assert.equal(blockedBy(system({})), undefined);
  const open = {
    "kernel/apparmor_restrict_unprivileged_userns": "0\n",
    "kernel/unprivileged_userns_clone": "1\n",
    "user/max_user_namespaces": "62000\n",
  };
  assert.equal(blockedBy(system(open)), undefined);
  const ubuntu = { "kernel/apparmor_restrict_unprivileged_userns": "1\n" };
  assert.equal(blockedBy(system({ ...open, ...ubuntu })), "apparmor");
  assert.equal(
    blockedBy(system({ "user/max_user_namespaces": "0\n" })),
    "user.max_user_namespaces",
  );
});

test("asks for bubblewrap alone, and never to lift the rule for the whole system", () => {
  assert.match(fenceHelp(undefined).text, /Install the package bubblewrap/);
  assert.match(fenceHelp("no uid map").text, /no uid map/);
  for (const help of [
    fenceHelp("x", "apparmor"),
    windowHelp("apparmor", "/a b/profile"),
  ]) {
    assert.ok((help.commands?.length ?? 0) > 1);
    assert.doesNotMatch(helpText(help), /sysctl|apparmor_restrict/);
  }
  assert.match(
    helpText(windowHelp("apparmor", "/a b/profile")),
    /'\/a b\/profile'/,
  );
});
