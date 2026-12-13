// Delegated runs, kept in Core's memory for the Agents panel: running ones and the last finished ones per
// conversation. A restart forgets them; the tool calls' own results stay in each transcript.

import type { DelegateRunInfo } from "@workstation/protocol";

const KEEP_PER_CONVERSATION = 50;
const runs: DelegateRunInfo[] = [];

/** How to open a run's session again: kept in Core, never sent to clients, so a client cannot choose what runs. */
export type Launch = {
  program: string;
  args: readonly string[];
  cwd: string;
  account: Readonly<Record<string, string>>;
};
const launches = new Map<string, Launch>();

export function setLaunch(id: string, launch: Launch): void {
  launches.set(id, launch);
}

export function launchOf(id: string): Launch | undefined {
  return launches.get(id);
}

export function runById(id: string): DelegateRunInfo | undefined {
  const run = runs.find((item) => item.id === id);
  return run === undefined ? undefined : { ...run };
}

export function runByCall(callId: string): DelegateRunInfo | undefined {
  const run = runs.findLast((item) => item.callId === callId);
  return run === undefined ? undefined : { ...run };
}

export function addRun(run: DelegateRunInfo): void {
  runs.push(run);
  const mine = runs.filter(
    (item) => item.conversationId === run.conversationId,
  );
  for (const old of mine.slice(
    0,
    Math.max(0, mine.length - KEEP_PER_CONVERSATION),
  )) {
    runs.splice(runs.indexOf(old), 1);
    launches.delete(old.id);
  }
}

export function updateRun(id: string, change: Partial<DelegateRunInfo>): void {
  const run = runs.find((item) => item.id === id);
  if (run !== undefined) Object.assign(run, change);
}

/** A conversation's runs, newest first. */
export function runsOf(conversationId: number): DelegateRunInfo[] {
  return runs
    .filter((run) => run.conversationId === conversationId)
    .reverse()
    .map((run) => ({ ...run }));
}
