// Saving a prompt: any part of the page asks for the dialog with a text, and the lists read again after a change.
import type { SavePrompt } from "@workstation/protocol";
import { call } from "@/lib/api.ts";
import { createStore } from "@/lib/store.ts";

/** What the dialog opens with: a text to keep, or with `was` the prompt to change. */
export const askedPrompt = createStore<
  { text: string; was?: string } | undefined
>(undefined);

/** Counts the changes made here. */
export const promptChanges = createStore(0);

const changed = (problem: string | undefined) => {
  if (problem === undefined) promptChanges.set(promptChanges.get() + 1);
  return problem;
};

export const savePrompt = async (prompt: SavePrompt) =>
  changed(await call("PUT", "/api/saved-prompts", prompt));

export const removePrompt = async (name: string) =>
  changed(await call("DELETE", `/api/saved-prompts/${name}`));
