// Pi as a program that answers, with the models of the providers.
import type { Program } from "./program.ts";

/** What it has alone, as a person knows it. */
const EXTRAS: Readonly<Record<string, string>> = {
  codemode: "Code mode",
  commands: "Commands in the background",
};

export const PI: Program = {
  ...{ id: "pi", name: "pi", answers: "a provider's model" },
  ...{ finder: "`abilities`", finds: false, sumsUp: false },
  ownHabits: false,
  // Another program finds its tools, runs its commands and sums up by itself.
  owns: (tool, { id }) =>
    id === "codemode" ||
    ["abilities", "commands", "start_afresh"].includes(tool),
  brings: () => false,
  extras: ({ tools }) =>
    tools(Object.keys(EXTRAS)).map((tool) => EXTRAS[tool] ?? tool),
};
