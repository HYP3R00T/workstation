// The question about files that were attached and not sent, when the owner closes or reloads the page they are in. The
// page asks to stay; whether to listen to it depends on who makes it go.
import { type BrowserWindow, dialog } from "electron";

export class Leaving {
  /** Set while the app is told to end, by `workstation desktop close` or the computer: nobody may be there to ask. */
  static mustEnd = false;
  /** The owner chose to stay. */
  onStay: () => void = () => {};
  readonly #window: BrowserWindow;
  /** What the owner is doing to the page, when it is not the app that opens another in its place. */
  #how: "close" | "reload" | undefined;
  #asking = false;
  /** They said to leave: the page asks once more as it goes, and is not listened to. */
  #isAnswered = false;

  constructor(window: BrowserWindow) {
    this.#window = window;
    const page = window.webContents;
    page.on("did-navigate", () => {
      this.#how = undefined;
      this.#isAnswered = false;
    });
    page.on("will-prevent-unload", (event) => {
      const how = this.#how;
      this.#how = undefined;
      if (how !== undefined && !Leaving.mustEnd) void this.#ask(how);
      else event.preventDefault();
    });
    window.on("close", () => {
      if (!this.#isAnswered) this.#how = "close";
    });
  }

  /** Reloads the page, as the owner asked. */
  reload(): void {
    this.#how = "reload";
    this.#window.webContents.reload();
  }

  async #ask(how: "close" | "reload"): Promise<void> {
    if (this.#asking) return;
    this.#asking = true;
    const { response } = await dialog.showMessageBox(this.#window, {
      type: "question",
      message: "Leave without sending your files?",
      detail:
        "You attached files to a message and did not send it. The files will be lost. The text is kept.",
      buttons: ["Stay", "Leave"],
      ...{ defaultId: 0, cancelId: 0, noLink: true },
    });
    this.#asking = false;
    if (this.#window.isDestroyed()) return;
    if (response === 0) return this.onStay();
    this.#isAnswered = true;
    if (how === "reload") this.#window.webContents.reload();
    else this.#window.close();
  }
}
