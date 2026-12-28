// Versions of the owner's folder: with the setting on, what agents change there is committed when their turn ends. A
// turn that starts while another runs shares its start, so work done side by side goes in with whichever ends first.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { maskSecrets } from "../../base/secrets/store.ts";
import { type Unsaved, Versions } from "../../computer/files/versions.ts";
import { HostPart } from "../host/part.ts";
import { titleOf } from "../workspace/workspace.ts";

/** What agents make for the owner, and would be missed. */
const MADE = [
  ...["studio", "skills", "agents", "widgets"],
  ...["hooks", "tools", "mcp"],
];

export class FolderVersions extends HostPart {
  /** What was unsaved before the running turns changed anything. */
  #before: Unsaved | undefined;
  /** When each running turn used its first tool. */
  readonly #began = new Map<number, number>();
  #queue: Promise<unknown> = Promise.resolve();

  #folder(): Versions {
    const values = this.env.secrets?.allValues() ?? {};
    return new Versions(
      this.store.root(),
      (text) => maskSecrets(text, values) === text,
    );
  }

  #then(work: () => Promise<void>): void {
    this.#queue = this.#queue.then(work).catch((error: unknown) => {
      this.env.log.warn("could not keep a version of the owner's folder", {
        error,
      });
    });
  }

  /** Called before an agent's change: how the folder was before it is known. */
  async ready(id: number): Promise<void> {
    if (!this.#began.has(id)) this.#began.set(id, Date.now());
    if (this.#on()) this.#begin();
    await this.#queue;
  }

  #on(): boolean {
    return this.env.workstationFolder !== undefined && this.env.versions();
  }

  #begin(): void {
    this.#then(async () => {
      if (this.#before !== undefined) return;
      const folder = this.#folder();
      if (!(await folder.there())) await folder.begin();
      this.#before = await folder.unsaved();
    });
  }

  /** Conversations ended their work; `running` is how many still do. */
  ended(stopped: readonly number[], running: number): void {
    if (stopped.length === 0) return;
    for (const id of stopped) this.#began.delete(id);
    if (!this.#on()) {
      this.#before = undefined;
      return;
    }
    const about = stopped
      .map((id) => `Conversation: ${this.#title(id)}`)
      .join("\n");
    this.#then(async () => {
      if (this.#before === undefined) return;
      const folder = this.#folder();
      await folder.save(this.#before, about);
      this.#before = running === 0 ? undefined : await folder.unsaved();
    });
  }

  #title(id: number): string {
    const stored = this.store.find(id);
    return stored === undefined ? String(id) : titleOf(stored);
  }

  /** Whether something was made in the folder in a conversation's running turn with no versions kept, and no offer made yet. */
  async unkept(id: number): Promise<boolean> {
    const since = this.#began.get(id);
    return (
      since !== undefined &&
      this.env.workstationFolder !== undefined &&
      !this.env.versions() &&
      this.store.state.versionsOffered !== true &&
      (await madeSince(this.store.root(), since))
    );
  }

  /** What an agent is told, once, to offer versions. */
  async offer(): Promise<string> {
    await this.store.update(async (state) => ({
      ...state,
      versionsOffered: true,
    }));
    return 'You made something in the person\'s own folder, and no versions of that folder are kept. In a sentence, without repeating your answer, offer it: what agents change there would be saved with git, on this computer only, so there is always a way back. It is "Keep versions" in Preferences, System. If they say yes and you have `admin_settings`, set `workstation.versions` to true yourself.';
  }
}

/** Whether something new came into the folders of what agents make since `at`; the disk's clock is a little behind. */
async function madeSince(root: string, at: number): Promise<boolean> {
  for (const kind of MADE)
    for (const name of await readdir(join(root, kind)).catch(() => [])) {
      const found = await stat(join(root, kind, name)).catch(() => undefined);
      // A widget's data is written again and again.
      const data = kind === "widgets" && name.endsWith(".json");
      if (!data && (found?.birthtimeMs ?? 0) >= at - 10) return true;
    }
  return false;
}
