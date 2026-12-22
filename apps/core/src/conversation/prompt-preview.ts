// How the prompt preview (Preferences, and a coordinator's page) shows each part of the system prompt: its size, and
// where the owner can change it.
import {
  type InstructionLayer,
  type PromptSegment,
  promptLabel,
} from "@workstation/protocol";
import { PROFILES, profileFile } from "../profiles/profiles.ts";
import { coordinatorFile, leadFile } from "./coordinator-files.ts";

/** A rough token estimate: four characters a token. */
export const tokens = (chars: number) => Math.ceil(chars / 4);

type Place = { label?: string; path?: string };

/** One part of the prompt; none when it is empty. */
export function segment(
  level: string,
  text: string | undefined,
  source: string,
  { label = promptLabel(level), path }: Place = {},
): PromptSegment[] {
  const said = text?.trim() ?? "";
  if (said === "") return [];
  return [
    {
      level,
      label,
      source,
      ...(path === undefined ? {} : { path }),
      text: said,
      tokens: tokens(said.length),
    },
  ];
}

/** Where a layer of the instructions comes from. */
export function layerSource(
  { level, name = "" }: InstructionLayer,
  at: {
    /** The Workstation folder, when there is one. */
    root: string | undefined;
    /** The project's name. */
    project: string | undefined;
    /** Whether Athena's operating.md is the owner's own copy. */
    ownOperating: boolean;
  },
): Place & { source: string } {
  const { root, project, ownOperating } = at;
  const file = (path: string, label?: string) => ({
    source: path,
    path,
    ...(label === undefined ? {} : { label }),
  });
  switch (level) {
    case "personal":
      return { source: "Personalization" };
    case "everyone":
      return { source: "Preferences, Instructions" };
    case "coordinator":
      return root === undefined
        ? { source: "Her page" }
        : file(coordinatorFile(root, "persona"));
    case "profile": {
      if (name === "lead" && root !== undefined)
        return project === undefined
          ? { source: "lead.md", label: "Lead (lead.md)" }
          : file(leadFile(root, project), "Lead (lead.md)");
      if (name === "role") return { source: "code", label: "Role" };
      const label = `Profile: ${name}`;
      if (root !== undefined && ownOperating)
        return file(coordinatorFile(root, "operating"), label);
      return {
        source:
          name in PROFILES
            ? profileFile(name as keyof typeof PROFILES)
            : "code",
        label,
      };
    }
    case "project":
      return { source: "Project settings", label: `Project: ${name}` };
    case "section":
      return { source: "Section settings", label: `Section: ${name}` };
    case "conversation":
      return { source: "The conversation's instructions" };
    case "state":
      return { source: "live" };
    default:
      return { source: "code" };
  }
}
