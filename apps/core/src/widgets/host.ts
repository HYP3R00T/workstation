// The widgets as Core knows them: where each sits on Home and on the projects' pages, kept in the owner's folder. The
// design is docs/designs/widgets.md.
import { readFile } from "node:fs/promises";
import {
  type Placed,
  START_LAYOUTS,
  type Surface,
  Surfaces,
  type WidgetState,
} from "@workstation/protocol";
import { writePrivateFile } from "../storage/home.ts";

type Listener = (event: { type: "widgets"; state: WidgetState }) => void;

export class WidgetHost {
  readonly #file: string;
  #surfaces: Surfaces;
  readonly #listeners = new Set<Listener>();

  private constructor(file: string, surfaces: Surfaces) {
    this.#file = file;
    this.#surfaces = surfaces;
  }

  static async open({
    surfaces: file,
  }: {
    /** Where the layouts are kept. */
    surfaces: string;
  }): Promise<WidgetHost> {
    const stored = await readFile(file, "utf8")
      .then((text) => Surfaces.parse(JSON.parse(text)))
      .catch((): Surfaces => ({}));
    return new WidgetHost(file, stored);
  }

  state(): WidgetState {
    return { surfaces: this.#surfaces };
  }

  /** What sits on a surface, in order: as arranged, or as it starts. */
  layout(surface: Surface): readonly Placed[] {
    return this.#surfaces[surface] ?? START_LAYOUTS[surface] ?? [];
  }

  /** Arranges a surface; without a layout it goes back to how it starts. */
  async arrange(surface: Surface, layout?: readonly Placed[]): Promise<void> {
    const { [surface]: _was, ...others } = this.#surfaces;
    // Each widget sits on a surface once.
    const once = layout?.filter(
      (item, at) =>
        layout.findIndex(({ widget }) => widget === item.widget) === at,
    );
    this.#surfaces =
      once === undefined ? others : { ...others, [surface]: [...once] };
    this.#send();
    await writePrivateFile(
      this.#file,
      `${JSON.stringify(this.#surfaces, null, 2)}\n`,
    );
  }

  /** Sends the state now, and again on each change. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    listener({ type: "widgets", state: this.state() });
    return () => this.#listeners.delete(listener);
  }

  #send(): void {
    const event = { type: "widgets" as const, state: this.state() };
    for (const listener of this.#listeners) listener(event);
  }
}
