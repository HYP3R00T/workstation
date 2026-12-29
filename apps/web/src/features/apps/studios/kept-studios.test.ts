import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { ToFrame } from "./frame-words.ts";

vi.mock("@/lib/api.ts", () => ({ request: async () => ({ ok: true }) }));
vi.mock("./actions.tsx", () => ({ doAction() {}, runAction() {} }));

const { within } = await import("./kept-studios.ts");
const { holdFor } = await import("./frame.ts");

const item = (id: string, shown = false) => ({ id, shown });
const names = (items: { id: string }[]) => items.map(({ id }) => id).join(" ");

test("the studios used last stay loaded, and always the one on screen", () => {
  const all = [item("a"), item("b"), item("c"), item("d", true)];
  assert.equal(names(within(all, 2)), "b c d");
  assert.equal(names(within(all, 0)), "d");
  assert.equal(names(within(all, 8)), "a b c d");
  assert.equal(names(within([item("a", true), item("b")], 0)), "a");
});

test("a studio out of sight is told once what changed, and how things are now", () => {
  const event = (type: string, data: unknown): ToFrame => ({
    say: "event",
    type,
    data,
  });
  const told: ToFrame[] = [
    { say: "point", on: true },
    event("data", ["items"]),
    event("moved", 1),
    event("data", ["items"]),
    event("moved", 1),
    { say: "point", on: false },
  ];
  assert.deepEqual(told.reduce(holdFor, [] as ToFrame[]), [
    event("moved", 1),
    event("data", ["items"]),
    event("moved", 1),
    { say: "point", on: false },
  ]);
});
