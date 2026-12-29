import { createProvider, type Provider } from "../engine/ai.ts";
import { CLAUDE_CODE, claudeModels } from "./models.ts";

type Settings = Parameters<typeof createProvider>[0];

/** Claude Code as a provider of models, which answers with this. */
export function providerOf(stream: unknown): Provider {
  return createProvider({
    id: CLAUDE_CODE,
    name: "Claude Code",
    // It has a sign-in of its own, which Workstation neither sees nor keeps.
    auth: {
      apiKey: {
        name: "Claude Code's own sign-in",
        resolve: async () => ({
          auth: { apiKey: "none" },
          source: "Claude Code",
        }),
      },
    },
    models: claudeModels(),
    api: { stream, streamSimple: stream },
  } as Settings);
}
