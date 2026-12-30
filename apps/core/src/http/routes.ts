// Core's API: the routes of each topic are one file in routes/, each entry with its method, its path and what it
// answers. A handler's value is sent as JSON, nothing as `{ ok: true }`, and `SENT` says it wrote the answer itself. In
// a path, `:n` is a number and any other name is text.
import { RequestError } from "../base/shared/errors.ts";
import type { HttpOptions } from "./options.ts";
import { type Api, answer, type Call, routeList, type SENT } from "./router.ts";
import { artifactsRoutes } from "./routes/artifacts.ts";
import { branchesRoutes } from "./routes/branches.ts";
import { computersRoutes } from "./routes/computers.ts";
import { connectRoutes } from "./routes/connect.ts";
import { connectionsRoutes } from "./routes/connections.ts";
import { conversationsRoutes } from "./routes/conversations.ts";
import { filesRoutes } from "./routes/files.ts";
import { hooksRoutes } from "./routes/hooks.ts";
import { limitsRoutes } from "./routes/limits.ts";
import { machineRoutes } from "./routes/machine.ts";
import { mediaRoutes } from "./routes/media.ts";
import { modelsRoutes } from "./routes/models.ts";
import { pagesRoutes } from "./routes/pages.ts";
import { projectsRoutes } from "./routes/projects.ts";
import { repositoriesRoutes } from "./routes/repositories.ts";
import { schedulesRoutes } from "./routes/schedules.ts";
import { secretsRoutes } from "./routes/secrets.ts";
import { sessionsRoutes } from "./routes/sessions.ts";
import { studioCall, studiosRoutes } from "./routes/studios.ts";
import { switchesRoutes } from "./routes/switches.ts";
import { tasksRoutes } from "./routes/tasks.ts";
import { terminalsRoutes } from "./routes/terminals.ts";
import { usageRoutes } from "./routes/usage.ts";
import { widgetsRoutes } from "./routes/widgets.ts";
import { workspaceRoutes } from "./routes/workspace.ts";
import type { Streams } from "./wire.ts";

/** Every route of the API, and studios' own under `/api/studios/:id/api/`. */
export function apiRoutes(
  options: HttpOptions,
  streams: Streams,
  clearCookie: Api["clearCookie"],
) {
  const { routes, on } = routeList();
  const projectOf = (id: string) => {
    const found = options.conversation
      .workspace()
      .projects.find((item) => item.id === id);
    if (found === undefined) throw new RequestError(404, "No such project.");
    return found;
  };

  const api: Api = { on, options, streams, clearCookie, projectOf };
  for (const add of [
    sessionsRoutes,
    workspaceRoutes,
    filesRoutes,
    pagesRoutes,
    schedulesRoutes,
    tasksRoutes,
    switchesRoutes,
    connectRoutes,
    connectionsRoutes,
    hooksRoutes,
    projectsRoutes,
    repositoriesRoutes,
    branchesRoutes,
    conversationsRoutes,
    terminalsRoutes,
    secretsRoutes,
    studiosRoutes,
    widgetsRoutes,
    artifactsRoutes,
    machineRoutes,
    limitsRoutes,
    usageRoutes,
    modelsRoutes,
    mediaRoutes,
    computersRoutes,
  ])
    add(api);

  /** Answers one signed-in request: the status and body to send, or `SENT`. */
  return async (
    call: Call,
  ): Promise<{ status: number; body: unknown } | typeof SENT> => {
    const studio = /^\/api\/studios\/([^/]+)\/api(\/.*)$/.exec(
      call.url.pathname,
    );
    if (studio !== null) {
      return studioCall(
        options,
        call,
        studio[1] as string,
        studio[2] as string,
      );
    }
    const answered = await answer(routes, call);
    if (answered === undefined)
      throw new RequestError(404, "No such endpoint.");
    return answered;
  };
}
