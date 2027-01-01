// What a conversation used that only one program has, such as a connector of the Claude account. The model picker says it
// before the program is changed, and the agent is told of it afterwards.
import { namedPlainly } from "../../models/claude-code/connections/services.ts";
import { onClaude } from "../../models/claude-code/runs-on.ts";
import { OTHER_STEP } from "../../models/claude-code/session/names.ts";
import { defineExtension, section } from "../../models/engine/durable.ts";
import { HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

/** Pi's own, as a person knows them. What else it has alone, Claude Code does in its own way. */
const OF_PI: Readonly<Record<string, string>> = {
  codemode: "Code mode",
  commands: "Commands in the background",
};

/** A step with a tool of a service Claude Code is connected to. A plugin's server is there on both. */
const SERVICE = /^tool: (mcp__(?!plugin_)[^\s]+?)__/;

const serviceOf = (tool: string) =>
  namedPlainly(tool).replace(/ \([^(]*\)$/, "");

export class Extras extends HostPart {
  /** What a conversation used, or its agent's file names, that is not there on the program named. */
  async missingOn(
    id: number,
    program: "claude-code" | "pi",
  ): Promise<string[]> {
    const { record } = this.env;
    if (program === "claude-code")
      return record
        .usedTools(id, Object.keys(OF_PI))
        .map((tool) => OF_PI[tool] ?? tool);
    const named = this.store.find(id)?.agent;
    const { only = [] } =
      named === undefined ? {} : await this.host.activeAgent.services(id);
    const used = record
      .usedWith(id, OTHER_STEP)
      .flatMap((text) => SERVICE.exec(text)?.[1] ?? []);
    return [...new Set([...used, ...only].map(serviceOf))].sort();
  }

  /** What a conversation would be without on the program that it does not run on now. */
  onlyHere(id: number): Promise<string[]> {
    const { state } = this.store;
    const stored = this.store.stored(state, id);
    return this.missingOn(
      id,
      this.host.models.onClaude(state, stored) ? "pi" : "claude-code",
    );
  }
}

/** Tells the agent what it, or the program before it, had here and it has not. */
export const extrasNote = (host: () => HostParts | undefined) =>
  defineExtension({
    name: "workstation-extras",
    sections: [
      section("used_elsewhere", async (input) => {
        const here = onClaude(input.agent.model) ? "claude-code" : "pi";
        const missing =
          (await host()?.extras.missingOn(
            Number(input.conversationId),
            here,
          )) ?? [];
        if (missing.length === 0) return undefined;
        const [there, now] =
          here === "pi"
            ? ["Claude Code", "a provider's model"]
            : ["a provider's model", "Claude Code"];
        return `Only on ${there}, and not here, as this conversation now runs on ${now}: ${missing.join(", ")}. What was done with it stays done. If the task needs it, say so: the person can choose a model of ${there} again, or connect the service for both under Preferences, MCPs.`;
      }),
    ],
  });
