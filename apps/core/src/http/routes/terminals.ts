// The owner's shells, for the terminal panel.

import {
  CreateTerminal,
  TerminalInput,
  TerminalResize,
} from "@workstation/protocol";
import { type Api, created, have, SENT } from "../router.ts";

export function terminalsRoutes({ on, streams, options }: Api): void {
  const shells = () => have(options.terminals, "Terminals");
  on("GET", "/api/terminals", () => ({ terminals: shells().list() }));
  on(
    "POST",
    "/api/terminals",
    async (c) => shells().create(await c.body(CreateTerminal)),
    created,
  );
  on("GET", "/api/terminals/:id/stream", (c, id) => {
    const terminals = shells();
    const stream = streams.open(c.req, c.res, c.session.id);
    stream.onClose(
      terminals.follow(id, (event) => stream.send(event.type, event)),
    );
    return SENT;
  });
  on("POST", "/api/terminals/:id/input", async (c, id) => {
    shells().write(id, (await c.body(TerminalInput)).data);
  });
  on("POST", "/api/terminals/:id/resize", async (c, id) => {
    const { cols, rows } = await c.body(TerminalResize);
    shells().resize(id, cols, rows);
  });
  on("DELETE", "/api/terminals/:id", (_, id) => {
    shells().close(id);
  });
}
