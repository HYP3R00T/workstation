// The page Connect a device: the ways in, a code for a phone, and where a signed-in device finds this computer.
import { ConnectSwitch } from "@workstation/protocol";
import { RequestError } from "../../base/shared/errors.ts";
import { givenIn } from "../../conversation/runs/recording.ts";
import { signedInAs } from "../../safety/auth/auth.ts";
import { type Api, type Call, ownersYes } from "../router.ts";

export function connectRoutes({ on, options }: Api): void {
  const { connect, conversation, log } = options;
  const note = (c: Call, text: string) => {
    conversation.env.record.add({
      kind: "yes",
      who: "You",
      text: `${text}\n${givenIn(signedInAs(ownersYes(c)))}`,
    });
    log.info(text);
  };
  on("GET", "/api/connect", () => connect.state());
  on("GET", "/api/connect/addresses", () => connect.addresses());
  on("PUT", "/api/connect/open", async (c) => {
    ownersYes(c);
    connect.setPageOpen((await c.body(ConnectSwitch)).on);
  });
  on("PUT", "/api/connect/home", async (c) => {
    const to = await c.body(ConnectSwitch);
    note(c, `Turn ${to.on ? "on" : "off"} the home network`);
    await connect.turnHome(to.on);
    return connect.state();
  });
  on("PUT", "/api/connect/away", async (c) => {
    const to = await c.body(ConnectSwitch);
    note(c, `Turn ${to.on ? "on" : "off"} the way in by Tailscale`);
    return connect.state(await connect.turnAway(to.on));
  });
  on("POST", "/api/connect/code", (c) => {
    ownersYes(c);
    const code = connect.code("given");
    if (code === undefined)
      throw new RequestError(
        409,
        "Turn on the home network or Tailscale first.",
      );
    note(c, "Connect a phone: made a code that signs it in once");
    return code;
  });
}
