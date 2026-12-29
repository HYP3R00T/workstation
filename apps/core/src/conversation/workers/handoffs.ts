import type { Provenance, WorkItem } from "@workstation/protocol";
import type { ProjectReport } from "../../agent/builtins/kernel.ts";
import { envelope } from "../../base/provenance/envelope.ts";
import { given } from "../../base/shared/given.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import {
  PROJECT_UPDATE_ENTRY,
  USER_ENTRY,
  type UserEntryData,
} from "../../models/engine/mapping.ts";
import { context, HostPart } from "../host/part.ts";
import {
  store,
  WorkspaceDoc,
  type WorkspaceState,
} from "../workspace/workspace.ts";
import { finished, putWork, settled } from "./work.ts";

/** What Athena reads when a project's coordinator reports. */
function updateText(
  project: string,
  lead: number,
  {
    outcome,
    task,
    summary,
    handoff,
  }: Pick<ProjectReport, "outcome" | "task" | "summary"> & {
    handoff: string | undefined;
  },
): string {
  return envelope(
    {
      source: {
        kind: "agent",
        name: `${project} Lead`,
        conversationId: lead,
      },
      trust: "peer",
      wake: "worker_report",
      ...(handoff === undefined ? {} : { handoff }),
    },
    `Project update from ${project}, ${outcome}: ${task}. ${summary}\n${outcome === "done" ? "The owner sees this card, not the details. If what the owner asked for has a next step that is yours (a merge, a follow-up handoff), take it now. Otherwise tell the owner the result in a few sentences, with what they can try, and check the coordinator's conversation when the summary is not enough." : "The owner sees this card. Work around the blocker if you can (another route, a follow-up handoff with what was missing); tell the owner only what you cannot settle yourself."}`,
  );
}

export class Handoffs extends HostPart {
  /**
   * A project coordinator went idle with Athena's handoff still open and no report: wakes the conversation that handed
   * it out with how it ended (failed, stopped by the owner, or quiet), and moves the row to match. A coordinator whose
   * background worker still runs is not idle (the worker's reporter task is its own, not a background one), so it is
   * checked when the worker's answer has been handled; one waiting on a question to the owner is left alone, since the
   * question's card is the update. A settled row is no longer open, so each end wakes once.
   */
  async tellDelegators(
    ended: Map<number, { reason: string; detail?: string } | undefined>,
  ): Promise<void> {
    for (const [id, failure] of ended) {
      try {
        await this.#tellDelegator(id, failure);
      } catch (error) {
        this.env.log.warn("could not tell the delegator how work ended", {
          error,
        });
      }
    }
  }

  async #tellDelegator(
    id: number,
    failure: { reason: string; detail?: string } | undefined,
  ): Promise<void> {
    const project = this.store.state.projects.find(
      (item) => item.coordinator === id,
    );
    if (project === undefined || this.host.runs.unfinished.has(id)) return;
    const rows = (this.store.state.work ?? []).filter(
      (row) =>
        row.owner === "lead" &&
        row.conversationId === id &&
        row.requestedBy !== undefined &&
        (row.handoffs?.length ?? 0) > 0 &&
        (row.state === "running" || row.state === "queued"),
    );
    if (rows.length === 0) return;
    if (this.#waitsOnOwner(id)) return;
    const how =
      failure === undefined
        ? "went idle without reporting"
        : failure.reason === "aborted"
          ? "stopped by the owner"
          : "failed";
    const detail = failure?.detail?.replace(/\s+/g, " ");
    const why =
      failure === undefined
        ? "Its turn ended with this handoff still open and no report."
        : failure.reason === "aborted"
          ? "The owner stopped it. That is their decision: know it, and do not restart or resend this work unless they ask."
          : `Its run failed (${failure.reason}${detail === undefined ? "" : `: ${detail.length > 300 ? `${detail.slice(0, 300)}…` : detail}`}).`;
    const words = failure === undefined ? await this.#lastWords(id) : "";
    const next =
      failure?.reason === "aborted"
        ? ""
        : words !== ""
          ? ` It answered in its own conversation instead, which says how it went:\n\n${words}\n\nTell the owner the result if that settles it. If not, read [conversation:${id}], or send a follow-up handoff.`
          : ` Read [conversation:${id}] for where it stands, then route around it (a follow-up handoff) or tell the owner what you cannot settle.`;
    for (const row of rows) {
      const handoff = row.handoffs?.at(-1) ?? row.id;
      const origin = row.requestedBy as number;
      const delegator = (await this.host.channels.channel(origin)).conversation;
      const summary = `${how}. ${why}`;
      // One wake per handoff: a row reopened by hand that goes quiet again is left as it is.
      const requestId = `project-ended:${id}:${handoff}`;
      const woken = await delegator.commit(async (tx) => {
        if (
          (await tx.submissionByRequest(
            origin as ConversationId,
            requestId,
          )) !== undefined
        )
          return false;
        await delegator.admit(tx, {
          type: "input",
          requestId,
          whenBusy: "followUp",
          onAbort: "keep",
          entry: {
            kind: PROJECT_UPDATE_ENTRY,
            data: {
              project: project.name,
              conversationId: id,
              outcome: "blocked",
              task: row.title,
              summary,
              handoff,
            },
          },
          content: envelope(
            {
              source: { kind: "system", id: "work-ended" },
              trust: "system",
              wake: "notice",
              handoff,
            },
            `Project work in ${project.name} ${how}: ${row.title} [work:${row.id}]. ${why}${next}`,
          ),
        });
        return true;
      }, context);
      if (woken)
        await this.host.work.settleWork(
          (item) => item.id === row.id,
          failure !== undefined && failure.reason !== "aborted"
            ? "failed"
            : "blocked",
          `Lead ${summary}`,
        );
    }
  }

  /** What a coordinator said last, for one that answered there instead of reporting. */
  async #lastWords(id: number): Promise<string> {
    const { items } = await this.host.channels.page(id, undefined, 20);
    const last = items.findLast((item) => item.kind !== "note");
    if (last?.kind !== "assistant") return "";
    const said = last.blocks
      .flatMap((block) => (block.type === "text" ? [block.text.text] : []))
      .join("\n")
      .trim();
    return said.length > 2000 ? `${said.slice(0, 2000)}…` : said;
  }

  /** Whether a question for the owner waits on this coordinator or one of its workers: its card is the update. */
  #waitsOnOwner(id: number): boolean {
    const workers = new Set(
      this.store.state.conversations
        .filter((item) => item.workerOf === id)
        .map((item) => item.id),
    );
    return (this.store.state.questions ?? []).some(
      (item) =>
        item.resolution === undefined &&
        (item.conversationId === id ||
          (item.worker !== undefined &&
            workers.has(item.worker.conversationId))),
    );
  }

  /** A report as it is told to Athena, or an error that says why it cannot be. */
  async #checked(
    id: number,
    report: ProjectReport,
  ): Promise<{ task: string; summary: string; named: string | undefined }> {
    const oneLine = (value: string, limit: number) =>
      value.trim().replace(/\s+/g, " ").slice(0, limit);
    const task = oneLine(report.task, 100);
    const summary = oneLine(report.summary, 280);
    if (task === "" || summary === "")
      throw new WorkspaceError(400, "Give the task and a short update.");
    const named = report.handoff?.trim() || undefined;
    if (named !== undefined && !(await this.isHandoff(id, named)))
      throw new WorkspaceError(
        400,
        "That Athena handoff does not belong to this coordinator.",
      );
    // A question waiting on the owner is already the blocked update: its card shows in Athena.
    if (report.outcome === "blocked" && this.#waitsOnOwner(id))
      throw new WorkspaceError(
        409,
        "A question for the owner is waiting: its card in Athena is the update. Report again when the work is done or blocked on something else.",
      );
    return { task, summary, named };
  }

  /**
   * Posts a project coordinator's milestone to Athena's chat as an update entry and wakes her, without writing an owner
   * message. One update per request and outcome: a retry or a repeat finds the first, and a blocked update after the
   * request's completion is refused. A request is Athena's handoff, or the owner's own message to the coordinator.
   */
  async reportProject(id: number, report: ProjectReport): Promise<void> {
    const project = this.store.state.projects.find(
      (item) => item.coordinator === id,
    );
    if (project === undefined)
      throw new WorkspaceError(
        403,
        "Only the current project coordinator can report.",
      );
    const { task, summary, named } = await this.#checked(id, report);
    const request =
      named === undefined ? await this.#currentRequest(id) : undefined;
    const handoff = named ?? request?.handoff;
    const key =
      handoff ??
      (request === undefined
        ? JSON.stringify([task.toLowerCase(), summary.toLowerCase()])
        : `input:${request.entry}`);
    const origin = this.store.coordinatorId;
    const athena = (await this.host.channels.channel(origin)).conversation;
    // The owner's request the handoff quoted travels back with the update, so Athena can carry it into the next step
    // (a merge after a commit) without asking the owner again.
    const reference =
      handoff === undefined
        ? undefined
        : (await this.#handoffFrom(id, handoff))?.reference;
    const matches = (row: WorkItem) =>
      !finished(row.state) &&
      (handoff !== undefined
        ? row.handoffs?.includes(handoff) === true
        : row.owner === "lead" && row.conversationId === id);
    const found = (this.store.state.work ?? []).find(matches);
    const spent =
      report.outcome === "done" && found?.conversationId !== undefined
        ? await this.host.work.doneBy(found.conversationId)
        : {};
    const admission = this.store.queue.then(async () => {
      let changed: WorkspaceState | undefined;
      await athena.commit(async (tx) => {
        const doc = await tx.doc(WorkspaceDoc);
        const requestId = `project-update:${id}:${report.outcome}:${key}`;
        const previous = await tx.submissionByRequest(
          origin as ConversationId,
          requestId,
        );
        if (
          report.outcome === "blocked" &&
          (await tx.submissionByRequest(
            origin as ConversationId,
            `project-update:${id}:done:${key}`,
          )) !== undefined
        )
          throw new WorkspaceError(
            409,
            "That request already has a completion update.",
          );
        // The update wakes Athena: she follows the work on (the next step the owner asked for, or the result told in her
        // own words), rather than leaving it for the owner to notice. Busy, it waits for her current turn to end.
        await athena.admit(tx, {
          type: "input",
          requestId,
          whenBusy: "followUp",
          onAbort: "keep",
          entry: {
            kind: PROJECT_UPDATE_ENTRY,
            data: {
              project: project.name,
              conversationId: id,
              outcome: report.outcome,
              task,
              summary,
              ...given({ handoff, reference }),
            },
          },
          content: updateText(project.name, id, {
            ...{ outcome: report.outcome, task, summary, handoff },
          }),
        });
        // Duplicate reports do not settle a row reopened since the first admission.
        const row =
          previous === undefined
            ? (this.store.state.work ?? []).find(matches)
            : undefined;
        if (row !== undefined) {
          const next = report.outcome === "done" ? "done" : "blocked";
          const item = settled(
            row,
            next,
            `${task}: ${summary}`,
            row.id === found?.id ? spent : {},
          );
          changed = {
            ...this.store.state,
            work: putWork(this.store.state.work ?? [], item),
          };
          store(doc, changed);
        }
      }, context);
      if (changed !== undefined) {
        this.store.state = changed;
        this.store.publish();
      }
    });
    this.store.queue = admission.catch(() => {});
    await admission;
  }

  /**
   * The Athena handoff the work in conversation `id` answers now: the newest delegation from Athena since the owner last
   * wrote there. Worker reports and notices in between keep it.
   */
  async currentHandoff(id: number): Promise<string | undefined> {
    return (await this.#currentRequest(id))?.handoff;
  }

  /**
   * The request conversation `id` works on now: the newest input from the owner or from Athena, with Athena's handoff
   * ID when it came from her. Worker reports and notices in between keep it.
   */
  async #currentRequest(
    id: number,
  ): Promise<{ entry: number; handoff?: string } | undefined> {
    const athena = this.store.coordinatorId;
    return this.env.harness.commit(async (tx) => {
      const { items } = await tx.scanEntries(
        { conversationId: id as ConversationId, order: "descending" },
        200,
      );
      for (const entry of items) {
        if (entry.kind !== USER_ENTRY) continue;
        const data = entry.data as UserEntryData | undefined;
        const from = data?.from;
        if (from === undefined || from.wake === "owner_message")
          return { entry: entry.id };
        if (
          from.wake === "delegation" &&
          from.source.kind === "agent" &&
          from.source.conversationId === athena &&
          id !== athena
        ) {
          const handoff = from.handoff ?? data?.clientId;
          return handoff === undefined
            ? { entry: entry.id }
            : { entry: entry.id, handoff };
        }
      }
      return undefined;
    }, context);
  }

  /** Where the message sent to conversation `id` as `handoff` came from, if there is one. */
  #handoffFrom(id: number, handoff: string): Promise<Provenance | undefined> {
    return this.env.harness.commit(async (tx) => {
      const submission = await tx.submissionByRequest(
        id as ConversationId,
        handoff,
      );
      const entry =
        submission?.entry === undefined
          ? undefined
          : await tx.entry(submission.entry);
      return entry?.kind === USER_ENTRY
        ? (entry.data as UserEntryData | undefined)?.from
        : undefined;
    }, context);
  }

  /** Whether `handoff` is a delegation Athena sent to conversation `id`. */
  async isHandoff(id: number, handoff: string): Promise<boolean> {
    const from = await this.#handoffFrom(id, handoff);
    return (
      from?.source.kind === "agent" &&
      from.source.conversationId === this.store.coordinatorId &&
      from.wake === "delegation"
    );
  }
}
