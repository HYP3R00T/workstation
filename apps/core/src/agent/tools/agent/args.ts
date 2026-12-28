// What the `agent` tool takes.
import {
  bool,
  num,
  obj,
  oneOf,
  opt,
  type Static,
  str,
} from "../../../models/engine/schema.ts";

export const AGENT_PARAMETERS = obj({
  action: opt(oneOf(["start", "message", "wait", "stop", "list"])),
  task: opt(
    str({ description: "start: the whole task, with everything needed." }),
  ),
  agent: opt(
    str({
      description:
        "start: who does it, by an agent's name to play its role. Leave out for a fresh worker.",
    }),
  ),
  model: opt(
    str({
      description:
        "start: the model it runs on, by a name list_models (chat) gives, such as a cheaper one for routine work. Leave out for its role's own, else yours.",
    }),
  ),
  effort: opt(
    oneOf(["off", "minimal", "low", "medium", "high", "xhigh", "max"], {
      description:
        "start: how hard its model thinks. Leave out for its role's own, else yours.",
    }),
  ),
  background: opt(
    bool({
      description:
        "start: go on while it works; its answer comes back as a message.",
    }),
  ),
  id: opt(
    num({ description: "message, wait, stop: the background agent's ID." }),
  ),
  text: opt(str({ description: "message: what to send." })),
  steer: opt(bool({ description: "message: change what it is doing now." })),
  forwardOwnerRequest: opt(
    bool({
      description:
        "start or message: include the current direct owner request when it authorizes this agent's task.",
    }),
  ),
});

export type AgentArgs = Static<typeof AGENT_PARAMETERS>;
