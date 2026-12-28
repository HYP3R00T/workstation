// The hooks people add: the list with what each did last, its switch, and a try on something that happened before.
import {
  HookEvent,
  SaveHook,
  SwitchHook,
  TryHook,
} from "@workstation/protocol";
import { given } from "../../base/shared/given.ts";
import type { Api } from "../router.ts";

export function hooksRoutes({ on, options }: Api): void {
  const { hooks, env } = options.conversation;
  on("GET", "/api/hooks", (c) => hooks.list(c.query("project")));
  on("PUT", "/api/hooks", async (c) => {
    const { name, text } = await c.body(SaveHook);
    await env.hooks.save(name, text);
    return hooks.list();
  });
  on("DELETE", "/api/hooks", async (c) => {
    await env.hooks.remove(await hooks.find(c.query("key") ?? ""));
    return hooks.list();
  });
  on("PUT", "/api/hooks/switch", async (c) => {
    const { key, on: wanted, hash, project } = await c.body(SwitchHook);
    await hooks.switch(key, wanted, hash, given({ project }));
    return hooks.list(project);
  });
  on("GET", "/api/hooks/samples", async (c) => ({
    samples: await hooks.samples(HookEvent.parse(c.query("event"))),
  }));
  on("POST", "/api/hooks/try", async (c) => hooks.try(await c.body(TryHook)));
}
