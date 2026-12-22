// The owner's secrets: `?project=` names a project's own; without it, the machine's.

import { RenameSecret, SetSecret } from "@workstation/protocol";
import { type Api, type Call, have } from "../router.ts";

export function secretsRoutes({ on, projectOf, options }: Api): void {
  const secrets = (c: Call) => {
    const store = have(options.secrets, "Secrets");
    const scope = c.query("project");
    if (scope !== undefined) projectOf(scope);
    return { store, scope };
  };
  on("GET", "/api/secrets", (c) => {
    const { store, scope } = secrets(c);
    return { secrets: store.list(scope) };
  });
  on("PUT", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    return store.set(name, (await c.body(SetSecret)).value, scope);
  });
  on("PATCH", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    return store.rename(name, (await c.body(RenameSecret)).name, scope);
  });
  on("DELETE", "/api/secrets/:name", async (c, name) => {
    const { store, scope } = secrets(c);
    await store.remove(name, scope);
  });
}
