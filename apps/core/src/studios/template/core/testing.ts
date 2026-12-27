// For the tests only: the Core part without Workstation. Its database is in memory, and its tools and routes are called
// here as an agent and the screens call them. What it lacks of `ctx`, such as jobs or conversations, add when you need it.
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  RouteHandler,
  StudioContext,
  StudioTool,
} from "@workstation/studio-api";

export type Database = Pick<StudioContext["db"], "all" | "get" | "run">;

export function testDatabase(): Database & { memory: DatabaseSync } {
  const memory = new DatabaseSync(":memory:");
  return {
    memory,
    all: <T>(sql: string, ...values: unknown[]) =>
      memory.prepare(sql).all(...(values as SQLInputValue[])) as T[],
    get: <T>(sql: string, ...values: unknown[]) =>
      memory.prepare(sql).get(...(values as SQLInputValue[])) as T | undefined,
    run: (sql, ...values) => {
      const done = memory.prepare(sql).run(...(values as SQLInputValue[]));
      return {
        changes: Number(done.changes),
        id: Number(done.lastInsertRowid),
      };
    },
  };
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function testStudio(
  activate: (ctx: StudioContext) => unknown,
  settings: Record<string, unknown> = {},
) {
  const { memory, ...db } = testDatabase();
  const tools = new Map<string, StudioTool<never>>();
  const routes = new Map<string, RouteHandler>();
  const on = (method: Method) => (path: string, handler: RouteHandler) =>
    void routes.set(`${method} ${path}`, handler);
  const nothing = () => undefined;
  await activate({
    id: "test",
    db: {
      ...db,
      migrate: (changes: string[]) => {
        for (const change of changes) memory.exec(change);
      },
      transaction: <T>(work: () => T) => work(),
    },
    tools: {
      register: (tool: StudioTool<never>) => tools.set(tool.name, tool),
    },
    routes: {
      get: on("GET"),
      post: on("POST"),
      put: on("PUT"),
      patch: on("PATCH"),
      delete: on("DELETE"),
    },
    settings: { get: (key: string) => settings[key], onChange: nothing },
    events: { emit: nothing },
    dates: { set: nothing },
    onStop: nothing,
    every: nothing,
    log: nothing,
  } as unknown as StudioContext);
  return {
    tools,
    /** As an agent, or as the person who presses the action's button. */
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const tool = tools.get(name);
      if (tool === undefined) throw new Error(`There is no tool ${name}.`);
      return tool.run(args as never, {
        signal: undefined,
        conversationId: undefined,
      });
    },
    /** As a screen: `path` as the route is written, its named parts in `params`. */
    ask: async (
      method: Method,
      path: string,
      body?: unknown,
      params: Record<string, string> = {},
    ) => {
      const handler = routes.get(`${method} ${path}`);
      if (handler === undefined)
        throw new Error(`There is no route ${method} ${path}.`);
      return handler({ method, path, params, query: {}, body });
    },
  };
}
