// The review of past work: what the owner said and corrected and which calls keep failing go to the learning model, which
// proposes changes to notes, skills, personas and instructions. It runs by itself only when the owner switched it on, and
// changes nothing: each proposal waits in the Inbox. Everything it may change is in the owner's own folder or Core's, never
// in a project's, so nothing private can end up there. docs/designs/learning.md.
import { join } from "node:path";
import type { Learning, Proposal } from "@workstation/protocol";
import { prompts } from "../../prompts/registry.ts";
import { maskSecrets } from "../../secrets/store.ts";
import { given } from "../../shared/given.ts";
import { WorkspaceError } from "../../shared/workspace-error.ts";
import { coordinatorFile, readText } from "../coordinator-files.ts";
import { isCorrection } from "../habits.ts";
import { countOf, type Moment, type Signal, signalsIn } from "../learning.ts";
import { athenaNotesFile, notesFile } from "../notes-file.ts";
import { parseSuggestions } from "../proposals.ts";
import { byOwner } from "./habits.ts";
import { problemOf } from "./making.ts";
import { HostPart } from "./part.ts";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const EVERY = { daily: DAY, weekly: 7 * DAY };
/** How far back the counting goes, and what was said. */
const COUNTED = 30 * DAY;
const READ = 7 * DAY;
/** How much of each the model reads, in characters. */
const SAID_CHARS = 30_000;
const FILES_CHARS = 40_000;
/** The most one review proposes. */
const MOST = 3;

type Change = Pick<Proposal, "target" | "note" | "edit">;
/** A text a review may change. */
type Text = {
  kind: "skill" | "persona" | "instructions";
  name: string;
  target: string;
  text: string;
};

export class WorkReview extends HostPart {
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<Proposal[]> | undefined;

  /** Looks now and then whether a review is due. */
  start(): void {
    const look = () =>
      void this.#due().catch((error: unknown) =>
        this.env.log.warn("could not review past work", { error }),
      );
    this.#timer = setInterval(look, HOUR).unref();
    look();
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  async #due(): Promise<void> {
    const every = this.env.reviews();
    if (every === "off" || "missing" in this.env.learner()) return;
    const last = this.store.state.workReviewedAt ?? 0;
    if (Date.now() - last >= EVERY[every] && !this.host.runs.draining)
      await this.review();
  }

  /** Reviews now; one that is going on already is the one. */
  review(): Promise<Proposal[]> {
    this.#running ??= this.#review().finally(() => {
      this.#running = undefined;
    });
    return this.#running;
  }

  async #review(): Promise<Proposal[]> {
    const index = this.env.search;
    if (index === undefined) return [];
    const now = Date.now();
    await this.host.search.searchConversations("", {});
    const { state } = this.store;
    const titles = new Map(
      state.conversations.map((item) => [item.id, item.title]),
    );
    const lines = index.recent(
      Math.max(state.workReviewedAt ?? 0, now - READ),
      new Set(titles.keys()),
      SAID_CHARS,
    );
    if (lines.length === 0) return [];
    const since = now - COUNTED;
    const signals = this.#open(
      await this.#corrections(since),
      this.#failures(since),
    );
    const texts = await this.#texts();
    await this.host.notes.readNotes("global");
    for (const project of state.projects)
      await this.host.notes.readNotes(project.id);
    const scopeName = (scope: string) =>
      state.projects.find((item) => item.id === scope)?.name ?? "global";
    const secrets = this.env.secrets?.allValues() ?? {};
    const answer = await this.host.background
      .askBackground(
        "learning",
        undefined,
        prompts.text("review.work"),
        maskSecrets(
          [
            "What came up again and again:",
            ...signals.map(
              (signal, at) =>
                `S${at + 1} ${signal.kind}${signal.tool === undefined ? "" : ` of ${signal.tool}`}, ${signal.times} times in ${signal.conversations} conversations: ${signal.text}`,
            ),
            "",
            `Projects: ${state.projects.map((item) => item.name).join(", ") || "(none)"}`,
            "",
            "Notes now:",
            ...(this.store.state.notes ?? []).map(
              (note) => `- [${scopeName(note.scope)}] ${note.text}`,
            ),
            "",
            "Turned down before, not to be proposed again:",
            ...(state.proposals ?? [])
              .filter((item) => item.state === "rejected")
              .slice(0, 20)
              .map(
                (item) =>
                  `- ${(item.edit?.after ?? item.note?.text)?.slice(0, 300)}`,
              ),
            "",
            "Texts you may change:",
            ...texts.map(
              (item, at) =>
                `F${at + 1} ${item.kind} ${item.name}\n<<<\n${item.text}\n>>>`,
            ),
            "",
            "What was said since the last review:",
            ...lines.map(
              (line) =>
                `[${titles.get(line.conversationId) ?? line.conversationId}] ${line.role === "user" ? "Message" : "Agent"}: ${line.text}`,
            ),
          ].join("\n"),
          secrets,
        ),
        { maxTokens: 6000, timeout: 5 * 60_000 },
      )
      .finally(() =>
        this.store.update(async (current) => ({
          ...current,
          workReviewedAt: now,
        })),
      );
    const made: Proposal[] = [];
    for (const item of parseSuggestions(answer)) {
      if (made.length === MOST) break;
      const change = this.#change(item, texts);
      if (
        change === undefined ||
        maskSecrets(JSON.stringify(change), secrets) !== JSON.stringify(change)
      )
        continue;
      const signal =
        signals[Number(/^S(\d+)$/.exec(item.signal ?? "")?.[1]) - 1];
      const proposal = await this.host.proposals.propose({
        ...change,
        reason:
          item.reason?.trim().slice(0, 300) || "From a review of past work.",
        ...given({ because: signal && evidenceOf(signal) }),
      });
      if (proposal !== undefined) made.push(proposal);
    }
    return made;
  }

  /** What a suggestion would change, or undefined when it cannot be done as it is written. */
  #change(
    item: ReturnType<typeof parseSuggestions>[number],
    texts: readonly Text[],
  ): Change | undefined {
    const text = item.text?.trim() ?? "";
    switch (item.do) {
      case "note": {
        const { projects } = this.store.state;
        const project = projects.find(
          ({ name }) => name.toLowerCase() === item.scope?.trim().toLowerCase(),
        );
        if (text === "" || text.length > 600) return undefined;
        const root = this.store.root();
        return {
          target:
            project === undefined
              ? athenaNotesFile(root)
              : notesFile(root, project.name),
          note: { scope: project?.id ?? "global", action: "add", text },
        };
      }
      case "instruct":
        return text === "" || text.length > 600
          ? undefined
          : {
              target: EVERYONE,
              edit: { kind: "instructions", name: EVERYONE, after: text },
            };
      case "skill": {
        const name = item.name ?? "";
        if (
          problemOf("skill", name, text) !== undefined ||
          texts.some((one) => one.kind === "skill" && one.name === name)
        )
          return undefined;
        return {
          target: join(this.store.root(), "skills", name, "SKILL.md"),
          edit: { kind: "skill", name, after: `${text}\n` },
        };
      }
      case "change": {
        const one = texts[Number(/^F(\d+)$/.exec(item.file ?? "")?.[1]) - 1];
        const { replace: before = "", with: after = "" } = item;
        if (
          one === undefined ||
          after.trim() === "" ||
          before === after ||
          one.text.split(before).length !== 2
        )
          return undefined;
        const { kind, name, target } = one;
        return { target, edit: { kind, name, before, after } };
      }
      default:
        return undefined;
    }
  }

  /** What agents work by that is the owner's own: their instructions, Athena's, and their skills and personas. */
  async #texts(): Promise<Text[]> {
    const root = this.store.root();
    const { coordinatorId, state } = this.store;
    const operating = coordinatorFile(root, "operating");
    const made = [
      ...(await this.host.making.list("skill", coordinatorId)),
      ...(await this.host.making.list("persona", coordinatorId)),
    ];
    const all: Text[] = [
      {
        kind: "instructions",
        name: EVERYONE,
        target: EVERYONE,
        text: state.instructions ?? "",
      },
      {
        kind: "instructions",
        name: state.profile.name,
        target: operating,
        text: (await readText(operating)) ?? "",
      },
      ...made
        .filter(({ path }) => path.startsWith(`${root}/`))
        .map(({ kind, name, path, text }) => ({
          kind: kind as "skill" | "persona",
          name,
          target: path,
          text,
        })),
    ];
    let left = FILES_CHARS;
    return all.filter(({ text }) => {
      if (text.trim() === "" || text.length > left) return false;
      left -= text.length;
      return true;
    });
  }

  /** What came up again and again and was not settled yet. */
  #open(said: readonly Moment[], failed: readonly Moment[]): Signal[] {
    const earlier = (this.store.state.proposals ?? []).flatMap(
      ({ because, state, decidedAt, createdAt }) =>
        because === undefined
          ? []
          : [{ because, state, at: decidedAt ?? createdAt }],
    );
    return signalsIn(said, failed)
      .filter((signal) => {
        const same = earlier.find(
          ({ because }) =>
            because.kind === signal.kind &&
            countOf(because, [{ ...signal, at: 0, conversation: 0 }]) > 0,
        );
        // A change that was made and did not help is worth another look; one that was turned down is not.
        return (
          same === undefined ||
          (same.state === "applied" &&
            signalsIn(
              said.filter(({ at }) => at > same.at),
              failed.filter(({ at }) => at > same.at),
            ).some(({ text }) => text === signal.text))
        );
      })
      .slice(0, 12);
  }

  /** The owner's messages since then that correct an agent. */
  async #corrections(since: number): Promise<Moment[]> {
    const found: Moment[] = [];
    for (const line of this.env.search?.said(since) ?? []) {
      if (!isCorrection(line.text)) continue;
      if (this.store.find(line.conversation) === undefined) continue;
      const channel = await this.host.channels.channel(line.conversation);
      try {
        if (byOwner(await channel.item(line.entry))) found.push(line);
      } finally {
        this.host.channels.releaseChannel(line.conversation, channel);
      }
    }
    return found;
  }

  #failures(since: number): Moment[] {
    return this.env.record.failed(since);
  }

  /** What was learned, with whether it helped. */
  async learning(): Promise<Learning> {
    const now = Date.now();
    const learned = (this.store.state.proposals ?? []).filter(
      ({ state }) => state === "applied",
    );
    const counted = learned.some(({ because }) => because !== undefined);
    if (counted) await this.host.search.searchConversations("", {});
    const since = now - 2 * COUNTED;
    const [said, failed] = counted
      ? [await this.#corrections(since), this.#failures(since)]
      : [[], []];
    const learner = this.env.learner();
    return {
      ...("model" in learner
        ? { using: `${learner.model.provider}/${learner.model.id}` }
        : learner),
      ...given({ reviewedAt: this.store.state.workReviewedAt }),
      learned: learned.map((proposal) => {
        const { because, createdAt } = proposal;
        if (because === undefined) return { proposal };
        const at = proposal.decidedAt ?? createdAt;
        const long = Math.min(COUNTED, Math.max(DAY, now - at));
        const moments = because.kind === "failure" ? failed : said;
        const between = (from: number, to: number) =>
          countOf(
            because,
            moments.filter((moment) => moment.at >= from && moment.at < to),
          );
        return {
          proposal,
          effect: {
            before: between(at - long, at),
            since: between(at, at + long),
            days: Math.floor(Math.min(long, now - at) / DAY),
          },
        };
      }),
    };
  }

  /** Makes an approved edit, or takes it back. */
  async apply(edit: NonNullable<Proposal["edit"]>, undo: boolean) {
    const { kind, name, before, after } = edit;
    const { coordinatorId, state } = this.store;
    const [from, to] = undo ? [after, before] : [before, after];
    if (kind === "instructions") {
      if (name !== EVERYONE) {
        await this.host.coordinatorFiles.editCoordinatorFile("operating", {
          replace: from ?? "",
          with: to ?? "",
        });
        return;
      }
      const text = state.instructions ?? "";
      await this.host.instructions.setInstructions(
        from === undefined
          ? `${text.trimEnd()}\n\n${to}`.trim()
          : swap(text, from, to ?? "").trim(),
      );
      return;
    }
    const { making } = this.host;
    if (before === undefined && !undo) {
      await making.create(kind, name, after, coordinatorId, "everywhere");
      return;
    }
    const made = await making.find(kind, name, coordinatorId, "everywhere");
    if (before === undefined) {
      if (made.text.trim() !== after.trim())
        throw new WorkspaceError(409, "It was changed since, so it stays.");
      await making.remove(made, coordinatorId);
    } else
      await making.update(
        made,
        swap(made.text, from ?? "", to ?? ""),
        coordinatorId,
      );
  }
}

/** The instructions every conversation has; Athena's own are named by her. */
const EVERYONE = "every agent";

const evidenceOf = ({ conversations: _, ...evidence }: Signal) => evidence;

/** A text with the one place that says `from` saying `to`. */
function swap(text: string, from: string, to: string): string {
  const parts = text.split(from);
  if (from === "" || parts.length !== 2)
    throw new WorkspaceError(
      409,
      "The text was changed since, so this no longer fits.",
    );
  return parts.join(to);
}
