// Other computers of the owner's, where heavy work can run.
import { AddComputer, SwitchComputer } from "@workstation/protocol";
import { changed } from "../../conversation/runs/recording.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { type Api, created } from "../router.ts";

export function computersRoutes({
  on,
  options: {
    conversation: {
      env: { computers, record },
    },
  },
}: Api): void {
  on("GET", "/api/computers", () => computers.list());
  on(
    "POST",
    "/api/computers",
    async (c) => computers.add(await c.body(AddComputer)),
    created,
  );
  on("PATCH", "/api/computers/:id", async (c, id) => {
    const computer = await computers.switch(
      id,
      (await c.body(SwitchComputer)).on,
    );
    changed(
      record,
      `work on ${computer.name}, ${computer.to},`,
      computer.on ? "on" : "off",
      signedInAs(c.session),
    );
    return computer;
  });
  on("DELETE", "/api/computers/:id", (_, id) => computers.remove(id));
  on("POST", "/api/computers/:id/check", (_, id) => computers.check(id));
}
