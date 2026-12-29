// One watch per conversation somebody follows, and what clients read through it: the stream, pages, items and images.
import type {
  ExportedConversation,
  Item,
  Page,
  ServerEvent,
} from "@workstation/protocol";
import { redactKeys } from "../../base/logging/redact.ts";
import { maskSecrets } from "../../base/secrets/store.ts";
import { inBackground } from "../../base/shared/in-background.ts";
import { WorkspaceError } from "../../base/shared/workspace-error.ts";
import type { ConversationId } from "../../models/engine/durable.ts";
import { context, HostPart } from "../host/part.ts";
import { titleOf } from "../workspace/workspace.ts";
import { Channel, IDLE_CHANNEL_MS } from "./channel.ts";
import { conversationMarkdown } from "./export.ts";
import type { AskWatch } from "./waiting-questions.ts";

export type Client = (event: ServerEvent) => void;

export class Channels extends HostPart {
  /** The watches open now, by conversation. */
  readonly open = new Map<number, Promise<Channel>>();

  async channel(id: number): Promise<Channel> {
    this.store.stored(this.store.state, id);
    return this.openChannel(id, {
      changed: (waiting) => {
        void this.host.questions
          .syncQuestions(id, waiting)
          .catch((error: unknown) =>
            this.env.log.warn("could not update the questions", { error }),
          );
      },
      held: (callId) => this.host.questions.held(id, callId),
    });
  }

  openChannel(id: number, asks?: AskWatch): Promise<Channel> {
    const open = this.open.get(id);
    if (open !== undefined) return open;
    const channel = (async () => {
      const conversation = await this.env.harness.conversation(
        id as ConversationId,
        context,
      );
      if (conversation === undefined)
        throw new WorkspaceError(404, "No such conversation.");
      const opened = new Channel(conversation, this.env.log, asks);
      await opened.open();
      return opened;
    })();
    this.open.set(id, channel);
    channel.catch(() => this.open.delete(id));
    return channel;
  }

  /**
   * Streams one conversation to `send`: a snapshot, then every change. `gone` is called if it is deleted meanwhile.
   * Returns the unsubscribe function.
   */
  async subscribe(
    id: number,
    send: Client,
    gone: () => void = () => {},
  ): Promise<() => void> {
    const channel = await this.channel(id);
    clearTimeout(channel.idleTimer);
    const unsubscribe = await channel.subscribe(send);
    const ungone = channel.onGone(gone);
    return () => {
      unsubscribe();
      ungone();
      this.releaseChannel(id, channel);
    };
  }

  /** Closes a channel nobody streams after a while, unless it waits on a question, which the index follows. */
  releaseChannel(id: number, channel: Channel): void {
    if (channel.clientCount > 0 || channel.waitingCount > 0) return;
    clearTimeout(channel.idleTimer);
    channel.idleTimer = setTimeout(() => {
      if (
        channel.clientCount > 0 ||
        channel.waitingCount > 0 ||
        this.open.get(id) === undefined
      )
        return;
      this.open.delete(id);
      inBackground(channel.close(), this.env.log, `close conversation ${id}`);
    }, IDLE_CHANNEL_MS);
    channel.idleTimer.unref?.();
  }

  async page(
    id: number,
    before: number | undefined,
    limit: number,
  ): Promise<Page> {
    const channel = await this.channel(id);
    try {
      return await channel.stored.page(before, limit);
    } finally {
      // The page reads conversations ahead that are then not opened: nobody else would close their watch.
      this.releaseChannel(id, channel);
    }
  }

  /** The newest items, oldest first, with as many before them as it takes until `enough`, or until the start. */
  async back(
    id: number,
    enough: (items: readonly Item[]) => boolean,
  ): Promise<Item[]> {
    let { items, before } = await this.page(id, undefined, 100);
    while (before !== undefined && !enough(items)) {
      const older = await this.page(id, before, 100);
      items = [...older.items, ...items];
      before = older.before;
    }
    return items;
  }

  async item(id: number, itemId: number): Promise<Item | undefined> {
    return (await this.channel(id)).stored.item(itemId);
  }

  /** The conversation as a document, with every secret's value and whatever looks like a key taken out. */
  async exported(id: number): Promise<ExportedConversation> {
    const stored = this.store.stored(this.store.state, id);
    const athena = id === this.store.coordinatorId;
    const clean = (text: string) =>
      redactKeys(maskSecrets(text, this.env.secrets?.allValues() ?? {}));
    const title = clean(
      athena ? this.host.workspace().profile.name : titleOf(stored),
    );
    const channel = await this.channel(id);
    try {
      return {
        title,
        name:
          title
            .replace(/[^\p{L}\p{N}]+/gu, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 80) || `conversation-${id}`,
        markdown: clean(
          conversationMarkdown(
            title,
            athena ? title : "Agent",
            await channel.stored.everything(),
          ),
        ),
      };
    } finally {
      this.releaseChannel(id, channel);
    }
  }

  /** An image sent in a message, as stored after fitting. */
  async image(
    id: number,
    itemId: number,
    n: number,
  ): Promise<{ mimeType: string; bytes: Buffer } | undefined> {
    return (await this.channel(id)).stored.image(itemId, n);
  }

  async closeAll(): Promise<void> {
    for (const channel of this.open.values())
      await (await channel.catch(() => undefined))?.close();
    this.open.clear();
  }
}
