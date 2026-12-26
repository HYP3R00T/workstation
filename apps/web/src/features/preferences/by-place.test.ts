import assert from "node:assert/strict";
import { test } from "vitest";
import { byPlace, byPlugin } from "./by-place.ts";

const skill = (name: string, root: string, more = {}) => ({
  ...{ name, root, scope: "user" },
  ...more,
});
const roots = [
  { path: "/w/skills", label: "Workstation" },
  { path: "/h/.agents/skills", label: "Agents" },
  { path: "/h/.claude/skills", label: "Claude Code" },
  { path: "/app/skills", label: "Built in" },
  { path: "/x/mine", label: "mine" },
];
const PLACES = [
  { id: "claude", title: "Claude Code" },
  { id: "plugins", title: "From plugins" },
  { id: "workstation", title: "Workstation" },
  { id: "shared", title: "Shared" },
] as const;

test("each skill stands under the place it lies in, and other folders under their own name", () => {
  const all = [
    skill("own", "/w/skills"),
    skill("shipped", "/app/skills"),
    skill("cut", "/studios/video/skills", { scope: "studio" }),
    skill("debug", "/h/.agents/skills"),
    skill("commit", "/h/.claude/skills"),
    skill("egm:review", "/p/egm", { scope: "plugin", plugin: "egm@egm" }),
    skill("extra", "/x/mine"),
  ];
  const rootOf = ({ root }: { root: string }) =>
    roots.find(({ path }) => path === root);
  assert.deepEqual(
    byPlace(all, rootOf, PLACES).map(({ title, items }) => [
      title,
      items.map(({ name }) => name),
    ]),
    [
      ["Claude Code", ["commit"]],
      ["From plugins", ["egm:review"]],
      ["Workstation", ["own", "shipped", "cut"]],
      ["Shared", ["debug"]],
      ["mine", ["extra"]],
    ],
  );
  // The owner's own place is there to say where one goes, also while it is empty.
  assert.deepEqual(
    byPlace([], rootOf, PLACES, ["workstation"]).map(({ id }) => id),
    ["workstation"],
  );
});

test("what plugins brought is listed by plugin", () => {
  const all = [
    { name: "b:two", plugin: "b@market" },
    { name: "a:one", plugin: "a@market" },
    { name: "b:one", plugin: "b@market" },
    { name: "own" },
  ];
  assert.deepEqual(
    byPlugin(all).map(({ label, items }) => [label, items.length]),
    [
      ["a", 1],
      ["b", 2],
    ],
  );
});
