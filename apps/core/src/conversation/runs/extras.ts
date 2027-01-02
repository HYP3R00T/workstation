// What a conversation used that only one program has, such as a connector of the Claude account. The model picker says it
// before the program is changed, and the agent is told of it afterwards.
import { defineExtension, section } from "../../models/engine/durable.ts";
import type { Program } from "../../models/programs/program.ts";
import { othersThan, programOf } from "../../models/programs/programs.ts";
import { HostPart } from "../host/part.ts";
import type { HostParts } from "../host/parts.ts";

export class Extras extends HostPart {
  /** What a conversation used, or its agent's file names, that only this program has. */
  async #of(id: number, program: Program): Promise<string[]> {
    const { record } = this.env;
    const { only = [] } =
      this.store.find(id)?.agent === undefined
        ? {}
        : await this.host.activeAgent.services(id);
    return program.extras(
      {
        tools: (names) => record.usedTools(id, names),
        steps: (tool) => record.usedWith(id, tool),
      },
      only,
    );
  }

  /** What a conversation is without here, program by program. */
  async missingOn(
    id: number,
    here: Program,
  ): Promise<{ program: Program; names: string[] }[]> {
    const all = await Promise.all(
      othersThan(here).map(async (program) => ({
        program,
        names: await this.#of(id, program),
      })),
    );
    return all.filter(({ names }) => names.length > 0);
  }

  /** What a conversation would be without, answered with a model of this provider, and the program that has it. */
  async onlyHere(
    id: number,
    provider: string,
  ): Promise<{ names: string[]; program: string }> {
    const { state } = this.store;
    const now = this.host.models.program(state, this.store.stored(state, id));
    const names =
      programOf({ provider }) === now ? [] : await this.#of(id, now);
    return { names, program: now.name };
  }
}

/** Tells the agent what it, or the program before it, had here and it has not. */
export const extrasNote = (host: () => HostParts | undefined) =>
  defineExtension({
    name: "workstation-extras",
    sections: [
      section("used_elsewhere", async (input) => {
        const here = programOf(input.agent.model);
        const missing =
          (await host()?.extras.missingOn(
            Number(input.conversationId),
            here,
          )) ?? [];
        if (missing.length === 0) return undefined;
        return missing
          .map(
            ({ program: { answers }, names }) =>
              `Only on ${answers}, and not here, as this conversation now runs on ${here.answers}: ${names.join(", ")}. What was done with it stays done. If the task needs it, say so: the person can choose a model of ${answers} again, or connect the service for both under Preferences, MCPs.`,
          )
          .join("\n");
      }),
    ],
  });
