// Says when skills were added to the folders that programs share, such as by an app that was just installed: agents here
// read them too.
import type { SkillCatalog } from "@workstation/protocol";
import { useEffect, useRef } from "react";
import { useFetched } from "@/lib/use-fetched.ts";
import { tell, useWays } from "@/state/news/notifications.ts";
import { useShell } from "@/state/window/shell.ts";
import { newSkillsText, sharedSkills } from "./new-skills.ts";

const EVERY_MS = 5 * 60_000;
/** The names this browser knows. One that went and comes back is not told again. */
const KNOWN = "workstation.known-skills";

function known(): string[] | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KNOWN) ?? "null");
    return Array.isArray(value) ? (value as string[]) : undefined;
  } catch {
    return undefined;
  }
}

export function SkillNews() {
  const ways = useWays();
  const now = useShell();
  const shell = useRef(now);
  shell.current = now;
  const { value } = useFetched<SkillCatalog>("/api/skills", EVERY_MS);
  useEffect(() => {
    if (ways === undefined || value === undefined) return;
    const before = known();
    const { all, seen } = sharedSkills(value);
    localStorage.setItem(
      KNOWN,
      JSON.stringify([...new Set([...(before ?? []), ...all])]),
    );
    // The first look: all of them were there already.
    if (before === undefined) return;
    const added = seen.filter((name) => !before.includes(name));
    if (added.length === 0) return;
    const open = () => shell.current.openPreferences("skills");
    tell(
      ways,
      {
        ...{ id: `skills ${added[0]}`, ...newSkillsText(added), icon: "info" },
        opens: "skills",
        action: { label: "Skills", run: open },
      },
      { open },
    );
  }, [value, ways]);
  return null;
}
