// The web page an agent has open, for the person who watches it beside the conversation, uses it and points at things.
import { PageAct, PagePoint } from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { type Api, SENT } from "../router.ts";

const refused = (error: unknown): never => {
  throw new RequestError(
    409,
    error instanceof Error ? error.message : String(error),
  );
};

export function pagesRoutes({ on, streams, options }: Api): void {
  const { conversation } = options;
  const { pages } = conversation;
  on("GET", "/api/conversations/:n/page/live", (c, id) => {
    conversation.store.stored(conversation.store.state, id);
    const stream = streams.open(c.req, c.res, c.session.id);
    stream.onClose(pages.watch(id, (event) => stream.send(event.type, event)));
    return SENT;
  });
  on("POST", "/api/conversations/:n/page", async (c, id) => {
    const act = await c.body(PageAct);
    const { state } = conversation.store;
    const folder = conversation.folders.folderOf(
      state,
      conversation.store.stored(state, id),
    );
    await pages.act(id, act, folder).catch(refused);
  });
  on("POST", "/api/conversations/:n/page/at", async (c, id) => {
    const at = await c.body(PagePoint);
    const found = await pages.point(id, at).catch(refused);
    if (found?.picture === undefined) return { part: found?.part };
    const { part, picture } = found;
    const [kept] = await conversation.folders.keepFiles(id, [
      { name: "pointed-at.png", data: picture },
    ]);
    return { part: { ...part, detail: `${part.detail}\nPicture: ${kept}` } };
  });
}
