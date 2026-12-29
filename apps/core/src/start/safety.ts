// Second step: who may use Core, what agents may reach, and how much of the computer they may use.
import { inBackground } from "../base/shared/in-background.ts";
import { guardedOf } from "../base/storage/home.ts";
import type { CoreOptions } from "../core-types.ts";
import { Auth } from "../safety/auth/auth.ts";
import { openFence } from "../safety/fence/fence.ts";
import { guard } from "../safety/fence/guard.ts";
import { room } from "../safety/fence/room.ts";
import { Shares } from "../safety/fence/shares.ts";
import type { Closing } from "./closing.ts";
import type { Stores } from "./stores.ts";

export async function openSafety(
  options: CoreOptions,
  { home, data, preferences, log }: Stores,
  closing: Closing,
): Promise<Auth> {
  closing.add("stop guarding Core's folders", guard(guardedOf(home, data)));
  const auth = await Auth.open({
    tokenPath: home.token,
    sessionsPath: home.sessions,
    log,
  });
  closing.add("save the sign-ins", () => auth.flush());
  // Workstation Dev signs every browser in by itself, so there is nothing to ask in another window.
  if (options.webOrigin !== undefined)
    auth.watch(() => {
      for (const { id } of auth.waiting())
        inBackground(auth.allow(id), log, "let a browser in");
    });

  const fence = await openFence();
  if (fence.on) log.info("agents run inside the fence");
  else
    log.warn("agents run without a fence, so they could answer for you", {
      why: fence.why,
    });
  await room.open({
    root: home.root,
    limits: () => ({
      on: preferences.value("limits.on") === true,
      memory: Number(preferences.value("limits.memory")),
      threads: Number(preferences.value("limits.threads")),
      studio: Number(preferences.value("studios.memory")),
    }),
    shares: new Shares(home.limits, log),
    log,
  });
  closing.add("end what holds programs to their limits", () => room.close());
  closing.add(
    "stop following the limits",
    preferences.subscribe(() => room.changed()),
  );
  return auth;
}
