import assert from "node:assert/strict";
import type { Item } from "@workstation/protocol";
import { test } from "vitest";
import { pillState, placeAt, readPlace } from "./pill.ts";

const studio = { width: 1000, height: 600 };

test("a dragged pill keeps to the edge it is nearest to, and never leaves the studio", () => {
  const size = { width: 400, height: 50 };
  assert.deepEqual(placeAt({ x: 100, y: 530, ...size }, studio), {
    x: 0.3,
    edge: "bottom",
    off: 20,
  });
  assert.deepEqual(placeAt({ x: -900, y: -40, ...size }, studio), {
    x: 0,
    edge: "top",
    off: 8,
  });
});

test("a pill let go near the middle is in the exact middle", () => {
  const at = (x: number) =>
    placeAt({ x, y: 530, width: 400, height: 50 }, studio).x;
  assert.equal(at(310), 0.5);
  assert.equal(at(286), 0.5);
  assert.equal(at(330), 0.53);
});

test("a place that was kept comes back, and a broken one is the middle of the bottom", () => {
  const place = { x: 0.2, edge: "top", off: 30 };
  assert.deepEqual(readPlace(JSON.stringify(place)), place);
  for (const kept of [null, "{", '{"x":1}', '{"x":0,"edge":"left","off":1}'])
    assert.deepEqual(readPlace(kept), { x: 0.5, edge: "bottom", off: 18 });
});

test("its line says a question first, then the work, then what went wrong, then the answer", () => {
  const items = [
    {
      kind: "assistant",
      id: 1,
      stopReason: "stop",
      blocks: [
        {
          type: "text",
          text: {
            text: "\n## I made it **blue**.\nMore.",
            truncated: false,
            length: 32,
          },
        },
      ],
    },
  ] satisfies Item[];
  const say = (
    live: Parameters<typeof pillState>[0]["live"],
    answered = false,
    problem?: string,
  ) => pillState({ live, items, answered, problem })?.text;
  const ask = { callId: "1", question: { title: "Which one?" } };
  assert.equal(
    say({ busy: true, asks: [ask] }, false, "No"),
    "Needs you: Which one?",
  );
  assert.equal(
    say({ busy: true, asks: [{ ...ask, saved: true }] }),
    "Saved for later: Which one?",
  );
  assert.equal(say({ busy: true }, false, "No"), "Working");
  assert.equal(say({ busy: false }, true, "No"), "No");
  assert.equal(say({ busy: false }, true), "Done: I made it blue.");
  assert.equal(say({ busy: false }), undefined);
  assert.deepEqual(
    pillState({
      ...{ live: { busy: false }, items, answered: true },
      ...{ stopped: true, problem: undefined },
    }),
    { status: "stopped", text: "Stopped" },
  );
});
