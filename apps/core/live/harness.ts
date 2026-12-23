// The behaviour tests' harness: a Core of its own in a throwaway home, answering with a real model, driven as the web
// app drives it. Run with `mise run behaviour` (run.ts), which shows the cost and asks first; never part of `pnpm test`.
//
// The model is WORKSTATION_LIVE_MODEL, `provider/model` (default `opencode/hy4-flash-free`), split at the first slash:
// a model whose ID has its own slash keeps it, as in `nvidia/nvidia/nemotron-3-ultra-550b-a55b`. Its provider's credential
// is copied from the owner's Core (`~/.workstation/core/credentials.json`, or WORKSTATION_LIVE_CREDENTIALS) into the
// throwaway home. A key is copied as it is; a sign-in (OAuth) only with WORKSTATION_LIVE_OAUTH=1, since refreshing a
// copy can sign the owner's own Core out of that provider.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ConversationInfo,
  Item,
  Project,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../src/core.ts";
import { silentLogger } from "../src/logging/logger.ts";
import { allItems, assistantText, signIn } from "../src/testing/helpers.ts";

export const MODEL =
  process.env.WORKSTATION_LIVE_MODEL ?? "opencode/hy4-flash-free";
/** How long one scenario's turn may take. */
export const TURN_MS = Number(process.env.WORKSTATION_LIVE_TURN_MS ?? 240_000);

/** What one file of tests may spend, in dollars: no turn starts past it. */
const MOST = Number(process.env.WORKSTATION_LIVE_MOST ?? Infinity);

export type Turn = {
  /** Everything the conversation holds after the turn, oldest first. */
  items: Item[];
  /** The last answer's text. */
  answer: string;
  /** Every tool call made, by name, with its arguments as text. */
  calls: { name: string; args: string }[];
  /** It stopped on a question for the owner (`ask_human`). */
  waiting: boolean;
  info: ConversationInfo;
};

export class LiveCore {
  readonly base: string;
  readonly core: RunningCore;
  readonly #cookie: string;

  private constructor(base: string, core: RunningCore, cookie: string) {
    this.base = base;
    this.core = core;
    this.#cookie = cookie;
  }

  static async start(): Promise<LiveCore> {
    if (process.env.WORKSTATION_LIVE_YES !== "1")
      throw new Error("Start these with `mise run behaviour`: it asks first.");
    const slash = MODEL.indexOf("/");
    if (slash < 1)
      throw new Error(
        `WORKSTATION_LIVE_MODEL is provider/model, not "${MODEL}".`,
      );
    const provider = MODEL.slice(0, slash);
    const source =
      process.env.WORKSTATION_LIVE_CREDENTIALS ??
      join(homedir(), ".workstation", "core", "credentials.json");
    const all = JSON.parse(await readFile(source, "utf8")) as {
      credentials: Record<string, { type: string }>;
    };
    const credential = all.credentials[provider];
    if (credential === undefined)
      throw new Error(
        `No credential for ${provider} in ${source}. Sign in to it in Workstation first.`,
      );
    if (
      credential.type === "oauth" &&
      process.env.WORKSTATION_LIVE_OAUTH !== "1"
    )
      throw new Error(
        `${provider} is a sign-in, not a key: a copy that refreshes can sign your own Core out. Set WORKSTATION_LIVE_OAUTH=1 to use it anyway, or pick a provider with a key.`,
      );
    const base = await mkdtemp(join(tmpdir(), "ws-live-"));
    const home = join(base, "data");
    await mkdir(join(home, "core"), { recursive: true });
    await writeFile(
      join(home, "core", "credentials.json"),
      JSON.stringify({ version: 1, credentials: { [provider]: credential } }),
      { mode: 0o600 },
    );
    const core = await startCore({
      home,
      port: 0,
      log: silentLogger,
      picker: null,
      opener: null,
      userHome: join(base, "home"),
    });
    return new LiveCore(base, core, await signIn(core.url, core.home.token));
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.core.url}${path}`, {
      method,
      headers: {
        cookie: this.#cookie,
        origin: this.core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${text}`);
    return (text === "" ? undefined : JSON.parse(text)) as T;
  }

  /** A folder in the throwaway home with these files in it. */
  async folder(name: string, files: Record<string, string>): Promise<string> {
    const path = join(this.base, "work", name);
    await mkdir(path, { recursive: true });
    for (const [file, content] of Object.entries(files))
      await writeFile(join(path, file), content);
    return path;
  }

  async project(
    input: { name: string; folders: string[] },
    patch: Record<string, unknown> = {},
  ): Promise<Project> {
    const project = await this.request<Project>("POST", "/api/projects", input);
    // A fresh Core starts with the coding tools off; the scenarios are about how the agent uses them.
    await this.request("PUT", `/api/projects/${project.id}/tools`, {
      tools: {
        read: true,
        write: true,
        edit: true,
        bash: true,
        ask_human: true,
      },
    });
    const slash = MODEL.indexOf("/");
    return this.request<Project>("PATCH", `/api/projects/${project.id}`, {
      ...patch,
      model: {
        provider: MODEL.slice(0, slash),
        modelId: MODEL.slice(slash + 1),
      },
    });
  }

  /** A new conversation in the project, with these tools switched on or off over the defaults. */
  async conversation(
    project: Project,
    tools: Record<string, boolean> = {},
  ): Promise<number> {
    const workspace = await this.request<Workspace>("GET", "/api/workspace");
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    const made = await this.request<ConversationInfo>(
      "POST",
      "/api/conversations",
      {
        sectionId: section?.id,
      },
    );
    if (Object.keys(tools).length > 0)
      await this.request("PUT", `/api/conversations/${made.id}/tools`, {
        tools,
      });
    return made.id;
  }

  /** Sends `text` and waits until the conversation is done answering or stops on a question. */
  async turn(id: number, text: string): Promise<Turn> {
    const { total } = await this.request<UsageSummary>("GET", "/api/usage");
    if (total.cost > MOST)
      throw new Error(
        `Stopped: $${total.cost.toFixed(2)} spent, over $${MOST.toFixed(2)}.`,
      );
    await this.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    const deadline = Date.now() + TURN_MS;
    let info: ConversationInfo | undefined;
    // Give the run a moment to start before reading "not busy" as done.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    for (;;) {
      const workspace = await this.request<Workspace>("GET", "/api/workspace");
      info = workspace.conversations.find((item) => item.id === id);
      if (info !== undefined && (!info.busy || info.waiting === true)) break;
      if (Date.now() > deadline) {
        await this.request("POST", `/api/conversations/${id}/stop`).catch(
          () => undefined,
        );
        // Say what it was doing, so a slow model and a stuck run read differently.
        const items = await allItems(
          this.core.url,
          this.#cookie,
          100,
          id,
        ).catch(() => []);
        const tail = items
          .slice(-6)
          .map((item) =>
            item.kind === "assistant"
              ? `assistant: ${item.blocks.map((block) => (block.type === "text" ? block.text.text.slice(0, 80) : block.type === "toolCall" ? `call ${block.name}` : block.type)).join(" | ")}`
              : item.kind,
          )
          .join("; ");
        throw new Error(
          `The turn took longer than ${TURN_MS / 1000}s. Last: ${tail || "nothing"}.${info?.failure === undefined ? "" : ` Failure: ${JSON.stringify(info.failure).slice(0, 300)}`}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const items = await allItems(this.core.url, this.#cookie, 100, id);
    const calls = items.flatMap((item) =>
      item.kind === "assistant"
        ? item.blocks.flatMap((block) =>
            block.type === "toolCall"
              ? [{ name: block.name, args: block.arguments.text }]
              : [],
          )
        : [],
    );
    const answer = assistantText(
      items.filter((item) => item.kind === "assistant").at(-1),
    );
    return { items, answer, calls, waiting: info.waiting === true, info };
  }

  async close(): Promise<void> {
    const { total } = await this.request<UsageSummary>("GET", "/api/usage");
    console.log(
      `Used ${total.totalTokens} tokens, $${total.cost.toFixed(2)} at the price per token.`,
    );
    await this.core.close();
    await rm(this.base, { recursive: true, force: true });
  }
}

/** What the turn did, for a failing assertion's message. */
export function told(turn: Turn): string {
  return `\ncalls: ${turn.calls.map((call) => `${call.name} ${call.args.slice(0, 120)}`).join("\n       ") || "none"}\nanswer: ${turn.answer.slice(0, 800)}${turn.info.failure === undefined ? "" : `\nfailure: ${turn.info.failure}`}${turn.items
    .flatMap((item) =>
      item.kind === "assistant" && item.error !== undefined
        ? [`\nerror: ${item.error}`]
        : [],
    )
    .join("")}`;
}
