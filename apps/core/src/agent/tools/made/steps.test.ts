import assert from "node:assert/strict";
import { test } from "vitest";
import { commandWith, fillJson, fillText } from "./step-values.ts";
import { parseSteps } from "./steps.ts";

const problem = (text: string, input: string[] = []) => {
  const steps = parseSteps(text, input);
  return "problem" in steps ? steps.problem : undefined;
};

test("steps with their fields and texts", () => {
  const steps = parseSteps(
    `## draft
as: writer

Write about {{topic}}.

### Tone
Calm.

## check
do: command
back: draft
most: 2

test -n "$STEP_DRAFT"

## publish
do: post_it
ask: Publish it?

{"text": "{{draft}}"}
`,
    ["topic"],
  );
  assert.ok(!("problem" in steps));
  assert.deepEqual(
    steps.map(({ name, kind, tool, as, back, most, ask }) => [
      name,
      kind,
      tool ?? as,
      back,
      most,
      ask,
    ]),
    [
      ["draft", "agent", "writer", undefined, 3, undefined],
      ["check", "command", undefined, "draft", 2, undefined],
      ["publish", "tool", "post_it", undefined, 3, "Publish it?"],
    ],
  );
  assert.match(steps[0]?.body ?? "", /^Write about[\s\S]*Calm\.$/);
});

test("fields may follow an empty line, and a text may look like one", () => {
  const steps = parseSteps(
    "## a\n\ndo: command\n\ndate\n\n## b\n\nnote: be brief",
    [],
  );
  assert.ok(!("problem" in steps));
  assert.deepEqual(
    steps.map(({ kind, body }) => [kind, body]),
    [
      ["command", "date"],
      ["agent", "note: be brief"],
    ],
  );
});

test("what is wrong with a step is said", () => {
  const cases: [string, RegExp][] = [
    ["Write it.", /start with "## name"/],
    ["## Draft it\n\nWrite.", /not a step's name/],
    ["## draft\nas: writer\nWrite it.", /leave an empty line/],
    ["## draft\nnote: x\n\nWrite.", /"note" is not a field of an agent's step/],
    ["## draft\n\nWrite about {{topic}}.", /\{\{topic\}\} is neither/],
    ["## a\n\nx\n\n## a\n\ny", /taken/],
    ["## a\nback: b\n\nx\n\n## b\n\ny", /names an earlier step/],
    ["## a\ndo: command\n\necho {{feedback}}", /\$INPUT_NAME/],
    ["## a\ndo: post\n\n{text: 1}", /JSON/],
    ["## a\ndo: post\n\n[1]", /JSON object/],
    ["## a\nmost: 0\n\nx", /"most"/],
    ["## a\ndo: command\n", /no text/],
  ];
  for (const [text, expected] of cases)
    assert.match(problem(text) ?? "", expected, text);
});

const known = {
  input: { who: "Asha", days: 3 },
  gave: {
    draft: { text: 'It\'s "$(rm x)"', value: 'It\'s "$(rm x)"' },
    facts: {
      text: "",
      value: '```json\n{"title": "Rain", "tags": ["a", "b"]}\n```',
    },
  },
  feedback: "",
};

test("places get what came before, also parts of JSON", () => {
  assert.equal(
    fillText("{{who}}, {{days}}: {{facts.title}} {{ facts.tags.1 }}", known),
    "Asha, 3: Rain b",
  );
  assert.deepEqual(
    fillJson(
      { a: "{{days}}", b: ["{{facts.tags}}"], c: "x {{days}}", d: true },
      known,
    ),
    { a: 3, b: [["a", "b"]], c: "x 3", d: true },
  );
  // What a step gave stays one string, whatever quotes are in it.
  assert.deepEqual(fillJson({ text: "{{draft}}" }, known), {
    text: known.gave.draft.text,
  });
  assert.throws(() => fillText("{{facts.none}}", known), /has no "none"/);
  assert.throws(() => fillText("{{draft.x}}", known), /is not JSON/);
});

test("a command gets the values it names, quoted", () => {
  assert.equal(commandWith("date", known), "date");
  assert.equal(
    commandWith('echo "$STEP_DRAFT" $INPUT_DAYS', known),
    `export INPUT_DAYS='3' STEP_DRAFT='It'\\''s "$(rm x)"'\necho "$STEP_DRAFT" $INPUT_DAYS`,
  );
  assert.throws(
    () =>
      commandWith('echo "$STEP_DRAFT"', {
        ...known,
        gave: { draft: { text: "x".repeat(200_000), value: "" } },
      }),
    /too long/,
  );
});
