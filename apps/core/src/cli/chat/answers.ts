// The agent's answers as they are written, and the tools it uses, in the terminal.
import { stdout } from "node:process";
import type { Item, Live, ServerEvent } from "@workstation/protocol";
import { dim } from "./screen.ts";

type Text = Extract<ServerEvent, { type: "text" }>["text"];

export class Answers {
  // What is printed of the answer being written, so each `text` event adds only what is new.
  #generation = "";
  #printed = 0;
  #streamed = false;
  readonly #shownTools = new Set<string>();

  tools(live: Live): void {
    for (const tool of live.tools)
      if (!this.#shownTools.has(tool.callId) && tool.status === "running") {
        this.#shownTools.add(tool.callId);
        stdout.write(`\n${dim(`▸ ${tool.name}`)}\n`);
      }
  }

  text(text: Text): void {
    if (text.generation !== this.#generation) {
      this.#generation = text.generation;
      this.#printed = 0;
    }
    const end = text.offset + text.text.length;
    if (end <= this.#printed) return;
    stdout.write(text.text.slice(Math.max(0, this.#printed - text.offset)));
    this.#printed = end;
    this.#streamed = true;
  }

  /** Prints what did not stream of an answer that is whole. */
  whole(item: Extract<Item, { kind: "assistant" }>): void {
    const text = item.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n")
      .trim();
    // What streamed is already on screen: only the rest of the answer is printed.
    const rest = this.#streamed ? text.slice(this.#printed) : text;
    if (rest !== "") stdout.write(rest);
    if (this.#streamed || rest !== "") stdout.write("\n");
    this.#streamed = false;
  }
}
