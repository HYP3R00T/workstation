// The machines this browser talks to: each is a Core. For now the only one is the Core that served this page,
// reached through the same origin. Later a client keeps a list of Cores on other machines, each with its own
// sign-in, and switches between them; this is the shape that list will take.

export type Machine = {
  id: string;
  name: string;
  /** Where its API is; "" means this page's own origin. */
  url: string;
  kind: "local" | "remote";
};

export const LOCAL_MACHINE: Machine = {
  id: "local",
  name: "This computer",
  url: "",
  kind: "local",
};

/** Every machine this browser knows, the one that served the page first. */
export function knownMachines(): Machine[] {
  return [LOCAL_MACHINE];
}
