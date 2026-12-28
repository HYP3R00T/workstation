// First step: this Core's folders are its own, and what is kept in them is open: settings, secrets, the log.
import { heldLog } from "../base/logging/held.ts";
import { createLogger, type LogLevel } from "../base/logging/logger.ts";
import { PreferencesStore } from "../base/preferences/store.ts";
import { SecretStore } from "../base/secrets/store.ts";
import {
  dataUserHome,
  emptyStaging,
  prepareHome,
  removeFile,
  resolveDataFolder,
  resolveHome,
} from "../base/storage/home.ts";
import { openDataFolder } from "../base/storage/layout.ts";
import { acquireLock } from "../base/storage/lock.ts";
import { ActivityLog } from "../conversation/usage/activity-log.ts";
import type { CoreOptions } from "../core-types.ts";
import type { Closing } from "./closing.ts";

export type Stores = Awaited<ReturnType<typeof openStores>>;

export async function openStores(options: CoreOptions, closing: Closing) {
  const home = resolveHome(options.home);
  // Everything Core creates, Durable's storage included, is owner-only.
  process.umask(0o077);
  await prepareHome(home);
  const userHome = options.userHome ?? dataUserHome(home);
  const wanted = options.data ?? process.env.WORKSTATION_DATA;
  /** Where the owner's folder is by the settings of now: the one a next start uses. */
  const dataFolder = () => resolveDataFolder(home, userHome, wanted);
  const data = await dataFolder();

  const lock = acquireLock(home.lock);
  closing.add("let go of the machine folder", () => lock.release());
  // What a Core that was ended left there. Only one runs, and no agent does yet.
  await emptyStaging(home);
  // Until all else has ended, others see that this Core runs.
  closing.add("remove the file that says where Core is", () =>
    removeFile(home.running),
  );
  closing.add("remove the file for older programs", () =>
    removeFile(home.discovery),
  );

  // How much is logged is a setting, so what is said before the settings are read waits.
  const early = heldLog();
  // One Core per owner's folder too: two machine folders may name the same one.
  const opened = await openDataFolder(home, data, early);
  closing.add("let go of your folder", () => opened.lock.release());
  const preferences = await PreferencesStore.open(
    data.preferences,
    home.localPreferences,
    early,
  );
  const level = () => preferences.value("logging.level") as LogLevel;
  const log =
    options.log ??
    createLogger({
      dir: home.logs,
      level: level(),
      console: options.logToConsole !== false,
    });
  closing.log = log;
  early.passTo(log);
  closing.add(
    "stop following the log's level",
    preferences.subscribe(() => log.setLevel(level())),
  );
  log.info("starting", { home: home.root, data: data.root });
  if (opened.moved !== undefined)
    log.info("moved parts of your folder to their new names", {
      ...opened.moved,
    });

  const activity = await ActivityLog.open(home.activity, log);
  closing.add("save the activity", () => activity.close());
  const secrets = await SecretStore.open(home.secrets, home.secretsKey);
  return {
    home,
    data,
    dataFolder,
    newComputer: opened.newComputer,
    preferences,
    log,
    activity,
    secrets,
  };
}
