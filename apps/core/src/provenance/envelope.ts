// How a message's provenance reaches the model: Core wraps every message it places in a conversation in one envelope,
//
//   <message from="agent" name="Athena" conversation="3" trust="peer" wake="delegation">
//   …the body…
//   </message>
//
// Core writes the attributes from the provenance it decided, never from the body. Text in a body that looks like an
// envelope tag is neutralised, so neither an agent nor pasted text can open or close an envelope of its own.

import type { Provenance } from "@workstation/protocol";

/** The envelope's tag name. */
export const ENVELOPE_TAG = "message";

const ATTRIBUTE_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  '"': "&quot;",
  "<": "&lt;",
  ">": "&gt;",
  "\n": " ",
  "\r": " ",
};

/** An attribute value made safe to put between double quotes. */
export function escapeAttribute(value: string): string {
  return value.replace(/[&"<>\r\n]/g, (char) => ATTRIBUTE_ESCAPES[char] ?? "");
}

/** `<message`, `</message`, `< / message`, any case: anything a model might read as an envelope tag. */
const TAG_LIKE = new RegExp(`<(\\s*/?\\s*${ENVELOPE_TAG})(?![\\w-])`, "gi");

/** The body with every envelope-like tag turned into plain text (`&lt;message`), so it cannot open or close one. */
export function neutralise(body: string): string {
  return body.replace(TAG_LIKE, "&lt;$1");
}

/** The opening tag for a provenance. */
export function envelopeOpen(from: Provenance): string {
  const { source } = from;
  const attributes: [string, string | undefined][] = [
    ["from", source.kind],
    ["name", source.name],
    ["id", source.id],
    [
      "conversation",
      source.conversationId === undefined
        ? undefined
        : String(source.conversationId),
    ],
    ["trust", from.trust],
    ["wake", from.wake],
  ];
  const text = attributes
    .filter((pair): pair is [string, string] => pair[1] !== undefined)
    .map(([key, value]) => `${key}="${escapeAttribute(value)}"`)
    .join(" ");
  return `<${ENVELOPE_TAG} ${text}>`;
}

/** The body as the model gets it: wrapped in the envelope its provenance names, with lookalike tags neutralised. */
export function envelope(from: Provenance, body: string): string {
  return `${envelopeOpen(from)}\n${neutralise(body)}\n</${ENVELOPE_TAG}>`;
}

const WHOLE = new RegExp(
  `^<${ENVELOPE_TAG} [^>]*>\\n([\\s\\S]*)\\n</${ENVELOPE_TAG}>$`,
);

/** The body of a text that is exactly one envelope, else the text as it is. For the echo model, which repeats the body. */
export function unwrap(text: string): string {
  return WHOLE.exec(text)?.[1] ?? text;
}
