// Each guard is told by its own words, taken here from the guards themselves, so that a new wording is noticed.
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  notForHelpers,
  notForYou,
} from "../../models/claude-code/session/notes.ts";
import { whyStopped } from "../../models/engine/fenced-env.ts";
import { fenceState } from "../../safety/fence/fence.ts";
import { NotForAgents } from "../../safety/fence/guard.ts";
import { whyReadOnly } from "../../safety/fence/reach.ts";
import { heldBy } from "./held-by.ts";

test("what held a step back is told from what the guard says", () => {
  assert.equal(heldBy(new NotForAgents("/x").message, "failed"), "the fence");
  assert.equal(
    heldBy(new NotForAgents("/x", true).message, "failed"),
    "the fence",
  );
  assert.equal(
    heldBy(new NotForAgents("/x", true, "Devices.").message, "failed"),
    "the fence",
  );
  assert.equal(heldBy(notForYou("Bash"), "failed"), "a switch");
  assert.equal(heldBy(notForHelpers("Bash"), "refused"), "a switch");
  const readOnly = whyReadOnly("touch: x: Read-only file system");
  assert.ok(readOnly);
  // Also where the command itself ended well.
  assert.equal(
    heldBy(`touch: x\n${readOnly}\n`, "done"),
    "the fence: read only",
  );
  if (fenceState().on)
    assert.equal(
      heldBy(
        whyStopped("docker ps", "Cannot connect to the Docker daemon at", 0, {
          folder: "/",
          conversation: undefined,
        }) ?? "",
        "failed",
      ),
      "the fence",
    );
  assert.equal(heldBy("Not today.", "refused"), "a hook or a rule");
});

test("a step that only failed, or that read those words, was not held back", () => {
  assert.equal(heldBy("No such file", "failed"), undefined);
  assert.equal(
    heldBy('  "[Workstation keeps Docker, sudo, systemd', "done"),
    undefined,
  );
  assert.equal(heldBy(notForYou("Bash"), "done"), undefined);
});
