// The owner's tasks and parked ideas (agent/tasks/tasks.ts). The list comes with the app's stream.

import { AnswerSuggestion, ChangeTask, NewTask } from "@workstation/protocol";
import { type Api, created } from "../router.ts";

export function tasksRoutes({ on, options }: Api): void {
  const { tasks } = options.conversation.env;
  on("GET", "/api/tasks", () => tasks.state());
  on(
    "POST",
    "/api/tasks",
    async (c) => tasks.add(await c.body(NewTask)),
    created,
  );
  on("POST", "/api/tasks/suggestions/:id", async (c, id) =>
    tasks.answer(id, (await c.body(AnswerSuggestion)).add),
  );
  on("PATCH", "/api/tasks/:id", async (c, id) =>
    tasks.change(id, await c.body(ChangeTask)),
  );
  on("DELETE", "/api/tasks/:id", (_, id) => tasks.remove(id));
}
