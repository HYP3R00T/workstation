// Backups as Core sees them: the ones there are, making one now or every day, and starting a restore. The work itself
// is cli/backup.ts, apart from Core.
import { spawn } from "node:child_process";
import { openSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BackupState } from "@workstation/protocol";
import type { PreferencesStore } from "../../base/preferences/store.ts";
import { messageOf, RequestError } from "../../base/shared/errors.ts";
import { given } from "../../base/shared/given.ts";
import type { Home } from "../../base/storage/home.ts";
import {
  checkBackup,
  lastLine,
  listBackups,
} from "../../install/lifecycle/backup.ts";
import { lockHeld } from "../../install/lifecycle/lock.ts";

const SCRIPT = fileURLToPath(new URL("../../cli/backup.ts", import.meta.url));
const DAY = 86_400_000;
const LOOK_EVERY = 60 * 60_000;

export class Backups {
  readonly #home: Home;
  readonly #data: string;
  readonly #preferences: Pick<PreferencesStore, "value">;
  #timer: NodeJS.Timeout | undefined;

  constructor(
    home: Home,
    /** The owner's folder. */
    data: string,
    preferences: Pick<PreferencesStore, "value">,
  ) {
    this.#home = home;
    this.#data = data;
    this.#preferences = preferences;
  }

  /** Makes the daily backup when one is due: looked at now and every hour, so a computer that slept catches up. */
  start(): void {
    const look = () => void this.#daily().catch(() => undefined);
    look();
    this.#timer = setInterval(look, LOOK_EVERY);
    this.#timer.unref();
  }

  close(): void {
    clearInterval(this.#timer);
  }

  folder(): string {
    const chosen = String(this.#preferences.value("backup.folder") ?? "")
      .trim()
      .replace(/^~(?=\/|$)/, homedir());
    return isAbsolute(chosen)
      ? resolve(chosen)
      : join(this.#home.root, "backups");
  }

  async #daily(): Promise<void> {
    const keep = Number(this.#preferences.value("backup.daily")) || 0;
    if (keep === 0 || this.#running()) return;
    const last = (await listBackups(this.folder())).find((item) => item.daily);
    // A little early rather than an hour later each day.
    if (last !== undefined && Date.now() - last.at < DAY - LOOK_EVERY / 2)
      return;
    await this.#run(["--daily", "--keep", String(keep)]);
  }

  #running(): boolean {
    return lockHeld(join(this.#home.core, "backup.lock"));
  }

  async #run(args: readonly string[]): Promise<void> {
    if (this.#running())
      throw new RequestError(409, "A backup or a restore is running.");
    await mkdir(this.#home.logs, { recursive: true });
    const log = openSync(join(this.#home.logs, "backup.log"), "a", 0o600);
    const child = spawn(
      process.execPath,
      [
        SCRIPT,
        ...["--home", this.#home.root],
        ...["--data", this.#data],
        ...["--into", this.folder()],
        ...args,
      ],
      { detached: true, stdio: ["ignore", log, log] },
    );
    child.on("error", () => undefined);
    child.unref();
  }

  async state(): Promise<BackupState> {
    const last = await lastLine<NonNullable<BackupState["last"]>>(
      join(this.#home.core, "backups.jsonl"),
    );
    return {
      folder: this.folder(),
      backups: await listBackups(this.folder()),
      running: this.#running(),
      ...given({ last }),
    };
  }

  async make(): Promise<BackupState> {
    await this.#run([]);
    return { ...(await this.state()), running: true };
  }

  async #file(name: string): Promise<string> {
    const found = (await listBackups(this.folder())).find(
      (item) => item.name === name,
    );
    if (found === undefined) throw new RequestError(404, "No such backup.");
    return join(this.folder(), found.name);
  }

  /** Reads a whole backup to see that it can be restored. */
  async check(name: string): Promise<{ at: number; files: number }> {
    const file = await this.#file(name);
    try {
      return await checkBackup(file);
    } catch (error) {
      throw new RequestError(422, messageOf(error));
    }
  }

  async restore(name: string): Promise<BackupState> {
    await this.#run(["--restore", await this.#file(name)]);
    return { ...(await this.state()), running: true };
  }
}
