// What single projects and studios may use of this computer. The whole computer's numbers are settings.
import { SetOwnLimit } from "@workstation/protocol";
import { messageOf, RequestError } from "../../base/shared/errors.ts";
import { changed } from "../../conversation/host/recording.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { room } from "../../safety/fence/room.ts";
import type { Kind } from "../../safety/fence/shares.ts";
import type { Api, Call } from "../router.ts";

export function limitsRoutes({ on, options, projectOf }: Api): void {
  const { conversation, studios } = options;
  const info = () =>
    room.info(
      conversation.workspace().projects.map(({ id }) => id),
      studios?.list().studios.map(({ id }) => id) ?? [],
    );
  const set = async (c: Call, kind: Kind, id: string, name: string) => {
    const change = await c.body(SetOwnLimit);
    await room.change(kind, id, change, "owner").catch((error: unknown) => {
      throw new RequestError(400, messageOf(error));
    });
    changed(
      conversation.env.record,
      `limits of the ${kind} ${name}`,
      change,
      signedInAs(c.session),
    );
    return info();
  };
  on("GET", "/api/limits", info);
  on("PUT", "/api/limits/project/:id", (c, id) =>
    set(c, "project", id, projectOf(id).name),
  );
  on("PUT", "/api/limits/studio/:id", (c, id) => {
    if (studios === undefined) throw new RequestError(404, "No such studio.");
    return set(c, "studio", id, studios.get(id).name);
  });
}
