// What one of Claude Code's helpers did, for the owner to read while it works and afterwards. Claude Code writes each
// helper's session to a file of its own beside the conversation's, step by step; this finds it, and helper-items.ts reads it.
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { HelperPage } from "@workstation/protocol";
import { AGENT_ID } from "../session/names.ts";
import { helperItems } from "./helper-items.ts";

type Found = { path: string; agent: string; title: string };

type About = { toolUseId?: string; description?: string };

const aboutIn = async (path: string): Promise<About> =>
  JSON.parse(
    await readFile(path.replace(/\.jsonl$/, ".meta.json"), "utf8").catch(
      () => "{}",
    ),
  ) as About;

/** The file of the helper `id` names: its own id, or the step that started it. */
async function findIn(folder: string, id: string): Promise<Found | undefined> {
  const names = await readdir(folder, { recursive: true }).catch(() => []);
  for (const name of names) {
    const agent = /^agent-(.+)\.jsonl$/.exec(basename(name))?.[1];
    if (agent === undefined) continue;
    const path = join(folder, name);
    if (AGENT_ID.test(id) && agent !== id) continue;
    const about = await aboutIn(path).catch((): About => ({}));
    if (agent !== id && about.toolUseId !== id) continue;
    return { path, agent, title: about.description ?? "Helper" };
  }
  return undefined;
}

export class HelperViews {
  /** Where each was found: a helper's file stays where it is. */
  readonly #found = new Map<string, Found>();

  async #find(transcript: string, id: string): Promise<Found | undefined> {
    const known = this.#found.get(id);
    if (known !== undefined) return known;
    // A conversation that began again has its older helpers beside its older session.
    const all = dirname(transcript);
    const own = basename(transcript, ".jsonl");
    const others = await readdir(all, { withFileTypes: true }).catch(() => []);
    const sessions = [
      own,
      ...others.flatMap((entry) =>
        entry.isDirectory() && entry.name !== own ? [entry.name] : [],
      ),
    ];
    for (const session of sessions) {
      const found = await findIn(join(all, session, "subagents"), id);
      if (found === undefined) continue;
      this.#found.set(id, found);
      return found;
    }
    return undefined;
  }

  /** What it did so far; undefined when Claude Code kept nothing of it. `runs`: whether an agent works now. */
  async page(
    transcript: string,
    id: string,
    whole: ReadonlySet<number>,
    runs: (agent: string) => boolean,
    mask: (text: string) => string,
  ): Promise<HelperPage | undefined> {
    const found = await this.#find(transcript, id);
    if (found === undefined) return undefined;
    // Asked first: one that ends meanwhile is read once more.
    const running = runs(found.agent);
    const saved = await readFile(found.path, "utf8").catch(() => undefined);
    if (saved === undefined) return undefined;
    const began = await stat(found.path).then(({ birthtimeMs }) => birthtimeMs);
    const items = helperItems(saved, mask, whole);
    const first = items.find((item) => item.kind === "assistant");
    return {
      id: found.agent,
      title: mask(found.title),
      running,
      since: first?.workStartedAt ?? Math.round(began),
      items,
    };
  }
}
