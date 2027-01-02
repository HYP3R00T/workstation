// What changes while a conversation goes on, as its prompt gets it: each part is a section of its own, which Durable
// sends again only when it changed, and takes back when it is gone. They are read once for each message, as the
// instructions are, and stay as they are while the answer runs.
import {
  defineExtension,
  GenerationTask,
  hook,
} from "../../models/engine/durable.ts";
import {
  STATE_SECTIONS,
  type StateSection,
  stateLast,
} from "../../models/engine/state-sections.ts";

export type StateParts = Partial<Record<StateSection, string>>;

/** The parts there are, in order. */
export const statePartsIn = (parts: StateParts): [StateSection, string][] =>
  STATE_SECTIONS.flatMap((name) => {
    // In one piece: Claude Code is told of a change paragraph by paragraph, and a part is replaced whole.
    const text = parts[name]?.trim().replace(/\n(?:[ \t]*\n)+/g, "\n");
    return text ? [[name, text] as [StateSection, string]] : [];
  });

/** Gives each conversation its parts as `of` has them; where it has none, as after a restart, they stay as sent. */
export const stateExtension = (of: (id: number) => StateParts | undefined) =>
  defineExtension({
    name: "workstation-state",
    sections: STATE_SECTIONS.map((key) => ({
      key,
      tag: false,
      render: ({ conversationId, shown }) => {
        const parts = of(Number(conversationId));
        if (parts === undefined) return shown[key];
        const text = new Map(statePartsIn(parts)).get(key);
        return text === undefined ? undefined : `<${key}>\n${text}\n</${key}>`;
      },
    })),
    hooks: [
      hook(GenerationTask, {
        beforeRequest: ({ messages }) => {
          const ordered = stateLast(messages);
          return ordered && { messages: ordered };
        },
      }),
    ],
  });
