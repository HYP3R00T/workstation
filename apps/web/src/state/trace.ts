// The run whose steps are open in the trace dialog; a turn's or an Activity row's button sets it.
import { createStore } from "@/lib/store.ts";

export type TraceAsked = {
  conversationId: number;
  /** A message of the run, else a time while it went on. */
  entry?: number;
  at?: number;
};

export const askedTrace = createStore<TraceAsked | undefined>(undefined);
