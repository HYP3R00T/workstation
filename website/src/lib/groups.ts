/** The parts of the documentation, in the order of the menu. */
export const GROUPS = ["Start", "Use", "Build", "Look up"] as const;

export type Group = (typeof GROUPS)[number];

/** What each part is for, on the first page of the documentation. */
export const ABOUT_GROUP: Record<Group, string> = {
  Start: "From nothing to your first finished task.",
  Use: "Day to day: asking, answering, checking and leaving things running.",
  Build: "Teach agents your way of working, and give yourself new screens.",
  "Look up": "Every command, folder, setting and limit.",
};
