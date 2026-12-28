// The extension that keeps secrets out of what the model reads: every tool result's text has each secret's value
// replaced by `[secret NAME]` before it is committed. A command's output as it streams live is not masked.

import { maskSecrets } from "../../base/secrets/store.ts";
import {
  defineExtension,
  hook,
  ToolTask,
} from "../../models/engine/durable.ts";

export function createSecretsExtension(
  values: () => Readonly<Record<string, string>>,
) {
  return defineExtension({
    name: "workstation-secrets",
    hooks: [
      hook(ToolTask, {
        afterTool: (_call, result) => {
          const all = values();
          if (Object.keys(all).length === 0 || result.output === undefined)
            return undefined;
          let changed = false;
          const output = result.output.map((item) => {
            if (item.type !== "text") return item;
            const text = maskSecrets(item.text, all);
            if (text === item.text) return item;
            changed = true;
            return { ...item, text };
          });
          return changed ? { ...result, output } : undefined;
        },
      }),
    ],
  });
}
