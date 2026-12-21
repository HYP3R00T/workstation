import assert from "node:assert/strict";
import { test } from "node:test";
import {
  conflictsOf,
  effectiveRules,
  type KeyRule,
  resolveKey,
} from "./bindings.ts";
import {
  chordFromEvent,
  displayChord,
  isTypingKey,
  normalizeChord,
} from "./keys.ts";
import { CommandRegistry, DuplicateCommand } from "./registry.ts";

const defaults: KeyRule[] = [
  { key: "Mod+B", command: "view.toggleSidebar" },
  { key: "Mod+Enter", command: "chat.send", when: "focus == 'chatInput'" },
];
const studio: KeyRule[] = [
  {
    key: "Mod+Enter",
    command: "video.render",
    when: "studio == 'video' && video.timelineFocus",
  },
];

test("chords are written one way, with Mod for the platform's command key", () => {
  assert.equal(normalizeChord("shift+mod+k", "other"), "Mod+Shift+K");
  assert.equal(normalizeChord("Ctrl+K", "other"), "Mod+K");
  assert.equal(normalizeChord("Cmd+K", "mac"), "Mod+K");
  assert.equal(normalizeChord("Ctrl+K", "mac"), "Ctrl+K");
  assert.throws(() => normalizeChord("Shift", "other"), /names no key/);
  const event = {
    code: "KeyK",
    ctrlKey: false,
    metaKey: true,
    altKey: false,
    shiftKey: true,
  };
  assert.equal(chordFromEvent(event, "mac"), "Mod+Shift+K");
  assert.equal(
    chordFromEvent({ ...event, code: "ShiftLeft" }, "mac"),
    undefined,
  );
  assert.equal(displayChord("Mod+Shift+K", "mac"), "⌘⇧K");
  assert.equal(displayChord("Mod+Shift+K", "other"), "Ctrl+Shift+K");
});

test("while typing, plain keys and editing chords stay with the text field", () => {
  assert.equal(isTypingKey("K"), true);
  assert.equal(isTypingKey("Shift+K"), true);
  assert.equal(isTypingKey("Mod+C"), true);
  assert.equal(isTypingKey("Mod+Shift+Z"), true);
  assert.equal(isTypingKey("Mod+K"), false);
  assert.equal(isTypingKey("Alt+K"), false);
});

test("the same key runs different commands depending on where you are", () => {
  const rules = effectiveRules(
    [
      { layer: "default", rules: defaults },
      { layer: "studio", rules: studio },
    ],
    "other",
  );
  const inStudio = {
    focus: "chatInput",
    studio: "video",
    "video.timelineFocus": true,
  };
  const inChat = { focus: "chatInput" };
  assert.equal(
    resolveKey("Mod+Enter", rules, inStudio)?.command,
    "video.render",
  );
  assert.equal(resolveKey("Mod+Enter", rules, inChat)?.command, "chat.send");
  assert.equal(resolveKey("Mod+Enter", rules, {}), undefined);
});

test("user rules win, can rebind, and can remove a default", () => {
  const user: KeyRule[] = [
    { key: "Mod+B", command: "-view.toggleSidebar" },
    { key: "Mod+Alt+S", command: "view.toggleSidebar" },
    { key: "Mod+Enter", command: "my.thing" },
  ];
  const rules = effectiveRules(
    [
      { layer: "default", rules: defaults },
      { layer: "user", rules: user },
    ],
    "other",
  );
  assert.equal(resolveKey("Mod+B", rules, {}), undefined);
  assert.equal(
    resolveKey("Mod+Alt+S", rules, {})?.command,
    "view.toggleSidebar",
  );
  // A user rule beats a more specific default.
  assert.equal(
    resolveKey("Mod+Enter", rules, { focus: "chatInput" })?.command,
    "my.thing",
  );
});

test("within a layer, the more specific rule wins, then the later one", () => {
  const rules = effectiveRules(
    [
      {
        layer: "default",
        rules: [
          { key: "Escape", command: "a" },
          { key: "Escape", command: "b", when: "paletteOpen" },
          { key: "Escape", command: "c" },
        ],
      },
    ],
    "other",
  );
  assert.equal(
    resolveKey("Escape", rules, { paletteOpen: true })?.command,
    "b",
  );
  assert.equal(resolveKey("Escape", rules, {})?.command, "c");
});

test("conflicts are only rules that can apply at the same time", () => {
  const rules = effectiveRules(
    [
      { layer: "default", rules: defaults },
      { layer: "studio", rules: studio },
    ],
    "other",
  );
  assert.deepEqual(
    conflictsOf({ key: "Mod+B", command: "other" }, rules).map(
      (r) => r.command,
    ),
    ["view.toggleSidebar"],
  );
  assert.deepEqual(
    conflictsOf(
      { key: "Mod+Enter", command: "x", when: "focus == 'list'" },
      rules,
    ).map((r) => r.command),
    ["video.render"],
  );
});

test("the registry refuses a command declared twice and finds slash names", () => {
  const registry = new CommandRegistry();
  const run = () => {};
  const remove = registry.register({
    id: "models.open",
    title: "Open models",
    category: "Models",
    slash: ["/model", "/models"],
    keys: [{ key: "Mod+Shift+M" }],
    run,
  });
  assert.throws(
    () =>
      registry.register({ id: "models.open", title: "x", category: "x", run }),
    DuplicateCommand,
  );
  assert.equal(registry.bySlash("/MODEL")?.id, "models.open");
  assert.deepEqual(registry.defaultRules(), [
    { key: "Mod+Shift+M", command: "models.open" },
  ]);
  remove();
  assert.equal(registry.get("models.open"), undefined);
});
