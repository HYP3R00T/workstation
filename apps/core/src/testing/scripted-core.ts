// A scripted Core for tests that drive the admin tools through the stub model ("admin <tool> <json>"), as a client
// sees it: sign in, call the API, run a tool in a conversation and read its result.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Item, Workspace } from "@workstation/protocol";
import { type CoreOptions, type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "./helpers.ts";

export type ScriptedCore = {
  core: RunningCore;
  base: string;
  request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }>;
  workspace(): Promise<Workspace>;
  /** Runs one tool in a conversation through the stub model and returns that call's result. */
  tool(
    conversation: number,
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ text: string; isError: boolean }>;
  close(): Promise<void>;
};

export async function scriptedCore(
  options: Partial<CoreOptions> & { adminMode?: string } = {},
): Promise<ScriptedCore> {
  const base = await mkdtemp(join(tmpdir(), "ws-scripted-"));
  const core = await startCore({
    scripted: true,
    home: join(base, "data"),
    port: 0,
    stubTokensPerSecond: 0,
    stubToolLineDelayMs: 0,
    log: silentLogger,
    picker: null,
    opener: null,
    ...options,
  });
  const cookie = await signIn(core.url, core.home.token);
  const request = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  if (options.adminMode !== undefined) {
    const current = await request<{ revision: string }>(
      "GET",
      "/api/preferences",
    );
    await request("PATCH", "/api/preferences", {
      revision: current.body.revision,
      set: { "coordinator.adminMode": options.adminMode },
    });
  }
  const seen = new Map<string, number>();
  return {
    core,
    base,
    request,
    workspace: async () =>
      (await request<Workspace>("GET", "/api/workspace")).body,
    tool: async (conversation, name, args) => {
      const key = `${conversation}:${name}`;
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      await request("POST", `/api/conversations/${conversation}/messages`, {
        clientId: randomUUID(),
        text: `${name.startsWith("admin_") ? "admin" : "call the tool"} ${name} ${JSON.stringify(args)}`,
      });
      const result = await until(
        async () => {
          const found = (
            await allItems(core.url, cookie, 100, conversation)
          ).filter(
            (item): item is Extract<Item, { kind: "toolResult" }> =>
              item.kind === "toolResult" && item.name === name,
          );
          return found.length >= count ? found.at(-1) : undefined;
        },
        30_000,
        `${name} result`,
      );
      const full = result.output.truncated
        ? (
            await request<Extract<Item, { kind: "toolResult" }>>(
              "GET",
              `/api/conversations/${conversation}/messages/${result.id}`,
            )
          ).body.output.text
        : result.output.text;
      // Why Core refused or cut a call, which the model reads after the output.
      const remarks = (result.diagnostics ?? []).map((item) => item.message);
      return {
        text: [full, ...remarks].filter(Boolean).join("\n"),
        isError: result.isError === true,
      };
    },
    close: async () => {
      await core.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}
