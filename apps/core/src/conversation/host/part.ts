// What every piece of the host has: the shared environment (the store's engine, the log, the models), the workspace
// store, and the other pieces.
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "../../models/engine/chord-context.ts";
import type { HostEnv } from "./env.ts";
import type { HostParts } from "./parts.ts";
import type { WorkspaceStore } from "./store.ts";

/** Work Core does for itself runs in Durable's background context. */
export const context: Context = BACKGROUND_CONTEXT;

export abstract class HostPart {
  protected readonly host: HostParts;

  constructor(host: HostParts) {
    this.host = host;
  }

  protected get env(): HostEnv {
    return this.host.env;
  }

  protected get store(): WorkspaceStore {
    return this.host.store;
  }
}
