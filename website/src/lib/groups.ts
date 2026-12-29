// The parts of the documentation: the folders of docs/ that the website shows. docs/README.md says what goes where.

/** Folders of docs/ that are not on the website. Agents and everybody with the repository still read them. */
export const HIDDEN: readonly string[] = ["designs"];

/** The others in the order of the menu, each with its name and what it is for. */
export const GROUPS: Readonly<Record<string, { name: string; about: string }>> =
  {
    start: {
      name: "Start",
      about: "From nothing to your first finished task.",
    },
    use: {
      name: "Use",
      about:
        "Day to day: asking, answering, checking and leaving things running.",
    },
    build: {
      name: "Build",
      about: "Teach agents your way of working, and give yourself new screens.",
    },
    "look-up": {
      name: "Look up",
      about: "Every command, folder, setting and limit.",
    },
    develop: {
      name: "Develop",
      about: "How Workstation is built, for people and agents who change it.",
    },
  };

/** The folder of docs/ that a page is in, from its path there: `start/install.md`. */
export const folderOf = (path: string) => path.split("/")[0] ?? "";

/** Whether the website has the page at this path in docs/. One in no known folder stops the build. */
export const isShown = (path: string): boolean => {
  const folder = folderOf(path);
  // docs/README.md is for whoever opens the folder.
  if (!path.includes("/") || HIDDEN.includes(folder)) return false;
  if (folder in GROUPS) return true;
  throw new Error(
    `docs/${folder} is new to the website. Give it a name and a line in GROUPS, or put it into HIDDEN: website/src/lib/groups.ts`,
  );
};
