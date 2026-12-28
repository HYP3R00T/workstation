// The `ask_secret` tool: an agent asks for a password or an API key on a card of its own kind. What the person types goes
// to the secret store and nowhere else (conversation/questions/questions.ts); the agent learns that it is saved, and its name.
import type { AskQuestion } from "@workstation/protocol";
import { SECRET_NAME } from "../../../base/secrets/store.ts";
import { given } from "../../../base/shared/given.ts";
import {
  defineTool,
  type ToolExecutionResult,
} from "../../../models/engine/durable.ts";
import { obj, oneOf, opt, str } from "../../../models/engine/schema.ts";
import { admin } from "../admin/ops.ts";
import { askPerson, projectHere, WAITING } from "../agree.ts";
import { studioTools } from "../studios/lent.ts";

const text = (value: string): ToolExecutionResult<never> => ({
  output: [{ type: "text" as const, text: value }],
});
const refusal = (value: string): ToolExecutionResult<never> => ({
  ...text(value),
  isError: true as const,
});

export const SECRET_TOOL = "ask_secret";

export const secretTool = defineTool({
  name: SECRET_TOOL,
  deferred: true,
  description:
    "Ask the person for a password, API key or token, on a card that keeps it on this computer, encrypted. You never see it: you learn that it is saved, and bash has it as an environment variable. Never ask for one in ask_human or in the chat.",
  parameters: obj({
    name: str({
      description:
        "In capitals, such as GITHUB_TOKEN. With studio: the setting's key.",
      maxLength: 64,
    }),
    why: str({
      description:
        "What it is needed for, and where the person gets one, in a sentence or two.",
      maxLength: 500,
    }),
    where: opt(
      oneOf(["project", "machine"], {
        description:
          "Who may use it: this project's conversations, which is the default in a project, or every one.",
      }),
    ),
    studio: opt(
      str({ description: "A studio's id: for a secret setting of its own." }),
    ),
  }),
  replay: "unsafe",
  execute: async ({ name, why, where, studio: studioId }, api, context) => {
    const host = admin.ops?.host;
    if (host?.env.secrets === undefined)
      return refusal("Nothing keeps secrets here.");
    try {
      const project = projectHere(Number(api.conversationId));
      let secret: NonNullable<AskQuestion["secret"]>;
      if (studioId !== undefined) {
        const studio = studioTools.host?.get(studioId);
        const setting = studio?.settings?.find(
          ({ key, type }) => key === name && type === "secret",
        );
        if (studio === undefined || setting === undefined)
          return refusal(`${studioId} has no secret setting ${name}.`);
        secret = {
          name,
          studioId,
          place: `the studio ${studio.name}`,
          ...(setting.value === true ? { replaces: true } : {}),
        };
      } else {
        if (!SECRET_NAME.test(name))
          return refusal("Give a name in capitals, such as GITHUB_TOKEN.");
        if (where === "project" && project === undefined)
          return refusal("This conversation is in no project.");
        const own = where === "machine" ? undefined : project;
        secret = {
          name,
          ...given({ projectId: own?.id }),
          place:
            own === undefined
              ? "every conversation"
              : `the project ${own.name}`,
          ...(host.env.secrets.list(own?.id).some((item) => item.name === name)
            ? { replaces: true }
            : {}),
        };
      }
      const said = await askPerson(
        { title: name, message: why, kind: "secret", secret },
        "Preferences, Secrets",
        api,
        context,
      );
      if (said.kind === "wait") return WAITING;
      if (said.kind === "no") return refusal(said.why);
      return text(
        studioId === undefined
          ? `Saved for ${secret.place}. Use it by name in bash, as $${name}; never print or write its value.`
          : `Saved for ${secret.place}, which reads it as its setting ${name}.`,
      );
    } catch (error) {
      return refusal(error instanceof Error ? error.message : String(error));
    }
  },
});
