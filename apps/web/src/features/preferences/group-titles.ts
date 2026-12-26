import { LOCAL_MACHINE } from "@/features/machines/machines.ts";

/** What each group is called in the nav and in front of its pages. */
export const GROUP_TITLES = {
  app: "App",
  computer: LOCAL_MACHINE.name,
  abilities: "Abilities",
  projects: "Projects",
} as const;
