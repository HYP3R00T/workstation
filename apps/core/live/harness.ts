// The behaviour tests' harness: a Core of its own in a throwaway home, answering with a real model, driven as the web
// app drives it. Run with `pnpm --filter @workstation/core test:live` (run.ts), which shows the cost and asks first; never part of an ordinary test run.
//
// The model is WORKSTATION_LIVE_MODEL, `provider/model` (default `opencode/hy4-flash-free`), split at the first slash:
// a model whose ID has its own slash keeps it, as in `nvidia/nvidia/nemotron-3-ultra-550b-a55b`. Its provider's credential
// is copied from the owner's Core (`~/.workstation/core/credentials.json`, or WORKSTATION_LIVE_CREDENTIALS) into the
// throwaway home. A key is copied as it is; a sign-in (OAuth) only with WORKSTATION_LIVE_OAUTH=1, since refreshing a
// copy can sign the owner's own Core out of that provider.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ConversationInfo,
  Item,
  Project,
  UsageSummary,
  Workspace,
} from "@workstation/protocol";
import { silentLogger } from "../src/base/logging/logger.ts";
import { NoBrowser, withPage } from "../src/computer/machine/chromium.ts";
import { type RunningCore, startCore } from "../src/core.ts";
import type { Provider } from "../src/models/engine/ai.ts";
import { allItems, assistantText, signIn } from "../src/testing/helpers.ts";
import { keysFor } from "../src/testing/paid-provider.ts";

export const MODEL =
  process.env.WORKSTATION_LIVE_MODEL ?? "opencode/hy4-flash-free";
/** How long one scenario's turn may take. */
export const TURN_MS = Number(process.env.WORKSTATION_LIVE_TURN_MS ?? 240_000);

const WEB = fileURLToPath(new URL("../../web/dist", import.meta.url));

/** What one file of tests may spend, in dollars: no turn starts past it. */
const MOST = Number(process.env.WORKSTATION_LIVE_MOST ?? Infinity);

export type Turn = {
  /** Everything the conversation holds after the turn, oldest first. */
  items: Item[];
  /** The last answer's text. */
  answer: string;
  /** Every tool call made, by name, with its arguments as text; one written in a script has the script. */
  calls: { name: string; args: string }[];
  /** It stopped on a question for the owner (`ask_human`). */
  waiting: boolean;
  info: ConversationInfo;
};

export class LiveCore {
  readonly base: string;
  readonly core: RunningCore;
  readonly #cookie: string;

  /** Whether an agent in it can look at a screen: with the web app built, and a browser. */
  readonly looks: boolean;
  /** How long a background model may take to read a turn that ended. */
  readonly readingMs: number;
  /** `provider/model`, as everything in this Core answers with. */
  readonly model: string;

  private constructor(
    base: string,
    core: RunningCore,
    cookie: string,
    model: string,
    looks: boolean,
  ) {
    this.model = model;
    this.readingMs = model === MODEL ? 20_000 : 500;
    this.looks = looks;
    this.base = base;
    this.core = core;
    this.#cookie = cookie;
  }

  /** With the scripted model of a test in place of a real one, for checking the checks. */
  static async scripted(provider: Provider): Promise<LiveCore> {
    const model = provider.getModels()[0];
    if (model === undefined) throw new Error("The scripted model is missing.");
    return LiveCore.#open(
      keysFor(provider),
      `${provider.id}/${model.id}`,
      false,
      [provider],
    );
  }

  static async start(): Promise<LiveCore> {
    if (process.env.WORKSTATION_LIVE_YES !== "1")
      throw new Error(
        "Start these with `pnpm --filter @workstation/core test:live`: it asks first.",
      );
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
    return LiveCore.#open(
      JSON.stringify({ version: 1, credentials: { [provider]: credential } }),
      MODEL,
      existsSync(WEB) &&
        (await withPage(
          { width: 100, height: 100, timeoutMs: 20_000 },
          async () => true,
        ).catch((error: unknown) => {
          if (error instanceof NoBrowser) return false;
          throw error;
        })),
    );
  }

  static async #open(
    credentials: string,
    model: string,
    looks: boolean,
    extraProviders: readonly Provider[] = [],
  ): Promise<LiveCore> {
    const base = await mkdtemp(join(tmpdir(), "ws-live-"));
    const home = join(base, "data");
    await mkdir(join(home, "core"), { recursive: true });
    await writeFile(join(home, "core", "credentials.json"), credentials, {
      mode: 0o600,
    });
    const core = await startCore({
      home,
      port: 0,
      log: silentLogger,
      picker: null,
      opener: null,
      userHome: join(base, "home"),
      extraProviders,
      ...(looks ? { webDist: WEB } : {}),
    });
    const live = new LiveCore(
      base,
      core,
      await signIn(core.url, core.home.token),
      model,
      looks,
    );
    const slash = model.indexOf("/");
    await live.request("PUT", "/api/model", {
      provider: model.slice(0, slash),
      modelId: model.slice(slash + 1),
    });
    return live;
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
    return Object.keys(patch).length === 0
      ? project
      : this.request("PATCH", `/api/projects/${project.id}`, patch);
  }

  workspace(): Promise<Workspace> {
    return this.request("GET", "/api/workspace");
  }

  /** Waits until nothing in this Core works any more, or something waits for the owner. */
  async settled(ms: number): Promise<Workspace> {
    const deadline = Date.now() + ms;
    for (let quiet = 0; ; ) {
      const now = await this.workspace();
      const busy = now.conversations.filter((item) => item.busy);
      if (busy.some((item) => item.waiting === true)) return now;
      quiet = busy.length === 0 ? quiet + 1 : 0;
      // A report is on its way for a moment between one conversation's end and the next one's start.
      if (quiet === 4) return now;
      if (Date.now() > deadline)
        throw new Error(
          `Still at work after ${ms / 1000}s: ${busy.map(({ title }) => title).join(", ")}.`,
        );
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
  }

  /** A new conversation in the project, with these tools switched on or off over the defaults. */
  async conversation(
    project: Project,
    tools: Record<string, boolean> = {},
  ): Promise<number> {
    const workspace = await this.workspace();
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
  async turn(id: number, text: string, ms = TURN_MS): Promise<Turn> {
    const { total } = await this.request<UsageSummary>("GET", "/api/usage");
    if (total.cost > MOST)
      throw new Error(
        `Stopped: $${total.cost.toFixed(2)} spent, over $${MOST.toFixed(2)}.`,
      );
    await this.request("POST", `/api/conversations/${id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    const deadline = Date.now() + ms;
    // Give the run a moment to start before reading "not busy" as done.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    for (;;) {
      const workspace = await this.workspace();
      const info = workspace.conversations.find((item) => item.id === id);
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
          `The turn took longer than ${ms / 1000}s. Last: ${tail || "nothing"}.${info?.failure === undefined ? "" : ` Failure: ${JSON.stringify(info.failure).slice(0, 300)}`}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return this.read(id);
  }

  /** What a conversation holds now, as `turn` gives it. */
  async read(id: number): Promise<Turn> {
    const info = (await this.workspace()).conversations.find(
      (item) => item.id === id,
    );
    if (info === undefined) throw new Error(`No conversation ${id}.`);
    const items = await allItems(this.core.url, this.#cookie, 100, id);
    const calls = items.flatMap((item) =>
      item.kind === "assistant"
        ? item.blocks.flatMap((block) =>
            block.type === "toolCall"
              ? madeBy(block.name, block.arguments.text)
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
    if (this.model === MODEL) await this.#say();
    await this.core.close();
    await rm(this.base, { recursive: true, force: true });
  }

  async #say(): Promise<void> {
    const { total } = await this.request<UsageSummary>("GET", "/api/usage");
    console.log(
      `Used ${total.totalTokens} tokens, $${total.cost.toFixed(2)} at the price per token.`,
    );
  }
}

/** A call, and after a script the ones written in it: most tools are called from scripts. */
function madeBy(name: string, args: string): Turn["calls"] {
  const inner = [...args.matchAll(/\btools\.(\w+)\s*\(/g)];
  return [
    { name, args },
    ...(name === "codemode"
      ? inner.map(([, tool = ""]) => ({ name: tool, args }))
      : []),
  ];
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
