// The widgets as Core knows them: where each sits on Home and on the projects' pages, kept in the owner's folder, and the
// ones made for the owner (own.ts). The design is docs/designs/widgets.md.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  type OwnWidget,
  type Placed,
  provenance,
  type ServerEvent,
  START_LAYOUTS,
  type Surface,
  Surfaces,
  type WidgetInfo,
  type WidgetState,
  widgetId,
} from "@workstation/protocol";
import type { ConversationHost } from "../conversation/host.ts";
import type { Logger } from "../logging/logger.ts";
import { RequestError } from "../shared/errors.ts";
import { given } from "../shared/given.ts";
import { writePrivateFile } from "../storage/home.ts";
import { OwnWidgets } from "./own.ts";

type Listener = (
  event: Extract<ServerEvent, { type: "widgets" | "widget" }>,
) => void;

type Options = {
  /** Where the layouts are kept, and the owner's own widgets. */
  data: { surfaces: string; widgets: string };
  /** Where the yeses to their commands are kept. */
  yeses: string;
  conversations: ConversationHost;
  /** The widgets of the studios that are on. */
  fromStudios: () => readonly WidgetInfo[];
  log: Logger;
  watch?: boolean;
};

/** The most a person's answer in a widget may be, as JSON. */
const MOST_ANSWER = 10_000;

export class WidgetHost {
  readonly #options: Options;
  #surfaces: Surfaces;
  #own!: OwnWidgets;
  readonly #listeners = new Set<Listener>();
  readonly #previews = new Set<() => void>();

  private constructor(options: Options, surfaces: Surfaces) {
    this.#options = options;
    this.#surfaces = surfaces;
  }

  static async open(options: Options): Promise<WidgetHost> {
    const stored = await readFile(options.data.surfaces, "utf8")
      .then((text) => withNames(Surfaces.parse(JSON.parse(text))))
      .catch((): Surfaces => ({}));
    const host = new WidgetHost(options, stored);
    host.#own = await OwnWidgets.open({
      folder: options.data.widgets,
      yeses: options.yeses,
      log: options.log,
      record: options.conversations.env.record,
      watch: options.watch !== false,
      onList: () => host.#sendState(),
      onData: (id, data) =>
        host.#send({ type: "widget", id, data: data as never }),
    });
    return host;
  }

  /** The ones made for the owner. */
  get own(): OwnWidgets {
    return this.#own;
  }

  /** Every widget there is now, whoever made it. */
  all(): WidgetInfo[] {
    return [...this.#own.list, ...this.#options.fromStudios()];
  }

  /** The projects, whose pages hold widgets too. */
  projects(): { id: string; name: string }[] {
    return this.#options.conversations.workspace().projects;
  }

  state(): WidgetState {
    return { own: this.#own.list, surfaces: this.#surfaces };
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
    this.#sendState();
    await writePrivateFile(
      this.#options.data.surfaces,
      `${JSON.stringify(this.#surfaces, null, 2)}\n`,
    );
  }

  /** Takes what the person did in one of their own widgets to the conversation it names, as information. */
  async answer(name: string, value: unknown): Promise<void> {
    const { info } = this.#own.get(name);
    const said = JSON.stringify(value);
    if (said.length > MOST_ANSWER)
      throw new RequestError(400, "That is too much for one answer.");
    const conversation = this.#options.conversations
      .workspace()
      .conversations.find(({ id }) => id === info.conversation);
    if (conversation === undefined || conversation.archived === true)
      throw new RequestError(409, "It has no conversation to answer to.");
    await this.#options.conversations.messages.send(
      conversation.id,
      {
        clientId: randomUUID(),
        text: `From the widget "${info.title}" (${info.id}), which the person used:\n\n\`\`\`json\n${said}\n\`\`\``,
        mode: "followUp",
      },
      provenance(
        { kind: "studio", id: info.id, name: info.title },
        "studio_event",
      ),
    );
  }

  /** Sends the state and the data now, and again on each change. While someone listens, the widgets' commands run. */
  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    listener({ type: "widgets", state: this.state() });
    for (const [id, data] of this.#own.data)
      listener({ type: "widget", id, data: data as never });
    this.#own.wake();
    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size === 0) this.#own.rest();
    };
  }

  /** The same for a preview, which gets no more than what draws them, never their data, and runs no command. */
  subscribePreview(listener: Listener): () => void {
    const say = () =>
      listener({
        type: "widgets",
        state: {
          surfaces: this.#surfaces,
          own: this.#own.list.map((info) => this.#forPreview(info)),
        },
      });
    this.#previews.add(say);
    say();
    return () => this.#previews.delete(say);
  }

  #forPreview({ id, title, icon, size, version, refresh }: OwnWidget) {
    const hasData = refresh !== undefined || this.#own.data.has(id);
    return {
      ...{ id, title, size, version, path: "" },
      ...given({
        icon,
        withheld: hasData ? "A preview does not get its data." : undefined,
      }),
    };
  }

  close(): void {
    this.#own.close();
  }

  #sendState(): void {
    this.#send({ type: "widgets", state: this.state() });
  }

  #send(event: Parameters<Listener>[0]): void {
    for (const listener of this.#listeners) listener(event);
    for (const say of this.#previews) say();
  }
}

const withNames = (surfaces: Surfaces): Surfaces =>
  Object.fromEntries(
    Object.entries(surfaces).map(([surface, layout]) => [
      surface,
      layout.map((item) => ({ ...item, widget: widgetId(item.widget) })),
    ]),
  );
