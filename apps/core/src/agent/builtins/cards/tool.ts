// The `show_card` tool: a table, a chart, a list to tick, buttons or a small page in the chat. The card is drawn from
// the call itself (features/conversation/cards in the web app), so nothing is kept beside it. What the person ticks or presses comes
// back as a message of theirs with the ids they chose.
import { CARD_TOOL, Card } from "@workstation/protocol";
import {
  defineExtension,
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import {
  arr,
  bool,
  int,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  str,
  union,
} from "../../../models/engine/schema.ts";
import type { ToolGroupEntry } from "../../../models/engine/tool-group.ts";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});

const showCard = defineTool({
  name: CARD_TOOL,
  deferred: true,
  description:
    "Show a card in the chat. table: columns and rows, sortable. chart: labels with one value of each series per label, all in one unit. checklist and buttons: items with ids; what the person picks comes back later as their message, so end your turn if you need it. html: one self-contained page (inline styles and scripts, no network) for anything else. A short table or list belongs in your answer instead; a decision you cannot go on without is a question.",
  parameters: obj({
    kind: oneOf(["table", "chart", "checklist", "buttons", "html"]),
    title: str(),
    columns: opt(arr(str())),
    rows: opt(arr(arr(union([str(), num()])))),
    chart: opt(oneOf(["bar", "line"])),
    labels: opt(arr(str())),
    series: opt(arr(obj({ name: str(), values: arr(nullable(num())) }))),
    unit: opt(str()),
    items: opt(
      arr(
        obj({
          id: str(),
          label: str(),
          note: opt(str()),
          checked: opt(bool()),
        }),
      ),
    ),
    html: opt(str()),
    height: opt(int({ description: "html: 80 to 900 pixels." })),
  }),
  replay: "safe",
  execute: async (args) => {
    const card = Card.safeParse(args);
    if (!card.success)
      return {
        ...text(
          `The card was not shown. ${card.error.issues
            .slice(0, 3)
            .map(({ path, message }) =>
              path.length === 0 ? message : `${path.join(".")}: ${message}`,
            )
            .join(" ")}`,
        ),
        isError: true as const,
      };
    return text(
      card.data.kind === "checklist" || card.data.kind === "buttons"
        ? "Shown. What the person chooses reaches you as their message."
        : "Shown.",
    );
  },
});

export function cardsGroup(): ToolGroupEntry {
  return {
    id: "cards",
    name: "Cards",
    description:
      "Show tables, charts, lists to tick, buttons and small pages in the chat.",
    kind: "builtin",
    needsFolder: false,
    tools: [
      {
        name: CARD_TOOL,
        label: "Show a card",
        description: "Show something to look at or to choose from in the chat.",
        enabledByDefault: true,
        card: {
          use: "Numbers to compare or sort, and choices that need not stop the work.",
          avoid:
            "What a sentence says as well. A decision you wait for: ask_human.",
          with: ["ask_human"],
        },
      },
    ],
    extension: defineExtension({
      name: "workstation-cards",
      tools: [showCard],
    }),
    registrations: [showCard],
  };
}
