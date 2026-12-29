// The person's shells on Core's machine. Each is an item on the right side of a tab, or beside a page. Shells go on while
// they are out of view or the page reloads, until they are closed here or Core stops.
import type { TerminalInfo } from "@workstation/protocol";
import { call, read, request } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";
import { notify } from "@/state/news/notice.ts";
import {
  BESIDE_PAGES,
  drop,
  type Item,
  itemOn,
  keyOf,
  put,
  type Space,
  spaceIn,
  spaceKey,
} from "@/state/window/tab-moves.ts";
import { changeSpace, tabsNow } from "@/state/window/tabs.ts";

const shells = createStore<readonly TerminalInfo[]>([]);
export const useShells = shells.use;

/** A shell that fails this soon after it began never worked: it stays, to say why. */
const NEVER_WORKED_MS = 2000;

const folderName = (path: string): string =>
  path.split("/").filter(Boolean).at(-1) ?? path;

export const nameOf = ({ title, cwd }: TerminalInfo): string =>
  title ?? folderName(cwd);

const itemOf = (shell: TerminalInfo): Item => ({
  type: "terminal",
  shell: shell.id,
  title: nameOf(shell),
});

/** Where a terminal opens now: in the space in view, or beside the page. */
const here = (): string => spaceKey(tabsNow()) ?? BESIDE_PAGES;

const forget = (id: string) => void call("DELETE", `/api/terminals/${id}`);

/** Every space that has this shell loses it. The right side closes with the last thing in it. */
function leave(id: string): void {
  for (const [key, space] of Object.entries(tabsNow().spaces))
    if (
      space.items.some((item) => item.type === "terminal" && item.shell === id)
    )
      changeSpace(key, (now) => {
        const next = drop(now, `terminal:${id}`);
        return next.items.length === 0 ? { ...next, right: false } : next;
      });
}

export function closeTerminal(id: string) {
  forget(id);
  shells.set(shells.get().filter((item) => item.id !== id));
  leave(id);
}

/** The shell ended, as with `exit`. */
export function terminalEnded(id: string, exitCode: number): void {
  const shell = shells.get().find((item) => item.id === id);
  if (
    shell === undefined ||
    exitCode === 0 ||
    Date.now() - shell.createdAt > NEVER_WORKED_MS
  )
    closeTerminal(id);
}

/** A saved command to run in a terminal of its own. */
export type Run = { command: string; title: string; cwd: string | undefined };

/** Opens a new shell in a folder, or in the person's home. */
export async function openTerminal(
  cwd: string | undefined,
  run?: Run,
): Promise<void> {
  const answer = await request<TerminalInfo>("POST", "/api/terminals", {
    ...(cwd === undefined ? {} : { cwd }),
    cols: 100,
    rows: 24,
    ...(run === undefined
      ? {}
      : { run: { command: run.command, title: run.title } }),
  });
  if (!answer.ok) return notify({ text: answer.problem, isError: true });
  shells.set([...shells.get(), answer.value]);
  showTerminal(answer.value);
}

export const runInTerminal = (run: Run): void =>
  void openTerminal(run.cwd, run);

export const showTerminal = (shell: TerminalInfo): void =>
  changeSpace(here(), (space) => put(space, itemOf(shell)));

/** Hides the terminal in view, brings up the one that is open here, or opens one. */
export function toggleTerminal(cwd: string | undefined) {
  const key = here();
  const space = spaceIn(tabsNow(), key);
  if (space.right && itemOn(space)?.type === "terminal")
    return changeSpace(key, (now) => ({ ...now, right: false }));
  const open = space.items.findLast((item) => item.type === "terminal");
  if (open === undefined) return void openTerminal(cwd);
  changeSpace(key, (now) => put(now, open));
}

/** The shells Core runs: those that ended meanwhile are forgotten, and what stood for them here goes. */
export async function readTerminals(): Promise<void> {
  const body = await read<{ terminals: TerminalInfo[] }>("/api/terminals");
  if (body === undefined) return;
  const running = body.terminals.filter((item) => item.exitCode === undefined);
  for (const item of body.terminals)
    if (item.exitCode !== undefined) forget(item.id);
  shells.set(running);
  const gone = (space: Space) =>
    space.items.flatMap((item) =>
      item.type === "terminal" &&
      !running.some((shell) => shell.id === item.shell)
        ? [item.shell]
        : [],
    );
  for (const space of Object.values(tabsNow().spaces))
    for (const id of gone(space)) leave(id);
}

/** The running shells that no tab shows. */
export function looseShells(
  all: readonly TerminalInfo[],
  spaces: Readonly<Record<string, Space>>,
): TerminalInfo[] {
  const held = new Set(
    Object.values(spaces).flatMap((space) => space.items.map(keyOf)),
  );
  return all.filter((shell) => !held.has(`terminal:${shell.id}`));
}
