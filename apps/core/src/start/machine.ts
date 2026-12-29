// Sixth step: what Core does for this computer and for itself: its load, terminals, updates, backups, start at login.
import { inBackground } from "../base/shared/in-background.ts";
import { Terminals } from "../computer/files/terminals.ts";
import { LoadHistory } from "../computer/machine/load.ts";
import type { ConversationHost } from "../conversation/host.ts";
import type { CoreOptions } from "../core-types.ts";
import { Backups } from "../install/running/backups.ts";
import { ownLoginStart } from "../install/running/login-start.ts";
import { Updates } from "../install/running/updates.ts";
import { room } from "../safety/fence/room.ts";
import type { Closing } from "./closing.ts";
import type { Stores } from "./stores.ts";

export type Machine = ReturnType<typeof openMachine>;

export function openMachine(
  options: CoreOptions,
  { home, data, preferences, activity, log }: Stores,
  conversations: ConversationHost,
  closing: Closing,
) {
  room.tidies(() => conversations.pages.tidy());
  room.finds((whose) => conversations.projects.whose(whose));
  room.onEnded = () =>
    activity.add({
      at: Date.now(),
      kind: "memory",
      title: "A program was ended",
      text: "Agents and studios had used all the memory they may. The rest goes on.",
    });
  const terminals = new Terminals();
  closing.add("close the terminals", () => terminals.closeAll());
  const updates = new Updates(home, log);
  closing.add("stop looking for updates", () => updates.close());
  const backups = new Backups(home, data.root, preferences);
  closing.add("stop making backups", () => backups.close());
  const load = new LoadHistory();
  closing.add("stop measuring the load", () => load.close());

  // The owner's own Core; tests and Workstation Dev have a machine folder of their own.
  const own =
    options.home === undefined && process.env.WORKSTATION_HOME === undefined;
  const loginStart = ownLoginStart(own);
  inBackground(loginStart.refresh(), log, "renew the login service");
  load.start();
  if (own) {
    updates.start();
    updates.follow(preferences);
  }
  backups.start();
  return { terminals, updates, backups, load, loginStart };
}
