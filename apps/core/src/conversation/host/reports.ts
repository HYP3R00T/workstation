// Durable's reports (`onReport`): failures it handled without failing a call, such as a hook that threw, a task that
// crashed too often, or a task whose code was uninstalled. Core keeps the newest few for the web app, besides logging
// them, until the owner clears them.

import type { CoreReport } from "@workstation/protocol";
import type { Report } from "../../models/engine/durable.ts";

const KEEP = 20;

/** What the owner reads, from one report. */
export function toCoreReport(
  report: Report,
  id: number,
  at: number,
): CoreReport {
  const error = report.error;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : JSON.stringify(error ?? null);
  const task = "task" in report ? report.task : undefined;
  const conversationId =
    task?.conversationId ??
    (report.kind === "extension_error" ? report.conversationId : undefined);
  return {
    id,
    at,
    kind: report.kind,
    message: message.slice(0, 2000),
    ...(conversationId === undefined
      ? {}
      : { conversationId: Number(conversationId) }),
    ...(task === undefined ? {} : { task: task.kind }),
    ...("extension" in report && report.extension !== undefined
      ? { extension: report.extension }
      : {}),
    ...("reason" in report ? { reason: report.reason } : {}),
    ...(report.kind === "host_error" ? { reason: report.callback } : {}),
  };
}

/** The newest reports, newest first. */
export class Reports {
  #items: CoreReport[] = [];
  #next = 1;

  add(report: Report, at = Date.now()): CoreReport {
    const item = toCoreReport(report, this.#next++, at);
    this.#items = [item, ...this.#items].slice(0, KEEP);
    return item;
  }

  get items(): readonly CoreReport[] {
    return this.#items;
  }

  clear(): void {
    this.#items = [];
  }
}
