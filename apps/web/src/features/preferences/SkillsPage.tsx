// Preferences › Skills: the folders Core looks in and the skills found there, for every new conversation.
// Each folder can be hidden or shown; a folder added by path can be removed. A skill's row opens its files, read-only:
// the tree on the left, the chosen file on the right. Project switches live on the project's settings page.

import type { SkillCatalog, SkillState } from "@workstation/protocol";
import {
  Badge,
  ErrorLine,
  FilterBox,
  Hint,
  IconButton,
  onePerPath,
  Section,
} from "@workstation/ui";
import { RefreshCwIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { skillItems } from "@/features/switches/groups.tsx";
import {
  type SwitchItem,
  SwitchList,
} from "@/features/switches/SwitchList.tsx";
import { tally } from "@/features/switches/skill-groups.ts";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { SkillViewer } from "./SkillViewer.tsx";

export function SkillsPage() {
  const {
    value: catalog,
    failed: unread,
    reload,
  } = useFetched<SkillCatalog>("/api/skills");
  const [error, setError] = useState<string>();

  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setError(failed);
    reload();
  };
  const setRoots = (body: unknown) => run("PUT", "/api/skills/roots", body);

  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const skills = (catalog?.skills ?? []).filter(
    (skill) =>
      needle === "" ||
      skill.name.toLowerCase().includes(needle) ||
      skill.description.toLowerCase().includes(needle),
  );
  const all = tally(skills);
  // A vendor folder that is not on this computer has nothing to switch on.
  const roots = (catalog?.roots ?? []).filter(
    (root) => root.exists || root.scope !== "other",
  );
  const addRoot = async (path: string) => {
    setError(undefined);
    const failed = await call("PUT", "/api/skills/roots", { add: path });
    reload();
    return failed;
  };
  return (
    <div className="flex flex-col gap-6 py-2">
      <div className="flex h-9 items-center justify-end gap-1 pb-1">
        <FilterBox label="Filter skills" value={filter} onChange={setFilter} />
      </div>
      {unread && error === undefined ? (
        <ErrorLine className="px-2">Core did not answer.</ErrorLine>
      ) : null}
      <ErrorLine className="px-2">{error}</ErrorLine>
      <Section
        foldId="skills-list"
        title="Skills"
        count={`${all.on}/${all.of}`}
        countLabel="skills switched on"
      >
        {catalog !== undefined && skills.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">No skills found.</p>
        ) : null}
        <SwitchList
          id="skills"
          noun="skills"
          groups={skillItems(skills, (skill) => ({
            on: skill.enabled && skill.status === "ok",
            switchLabel: `${skill.name} in new conversations`,
            row: skillRow(skill, setError),
          }))}
          onChange={(change) =>
            void run("PUT", "/api/skills", { skills: change })
          }
        />
      </Section>
      <Section
        foldId="skills"
        title="Folders"
        count={`${roots.filter((root) => root.active).length}/${roots.length}`}
        countLabel="Folders that are read"
        actions={
          <>
            {(catalog?.removedRoots ?? 0) > 0 ? (
              <IconButton
                label="Restore removed"
                onClick={() => void setRoots({ restore: true })}
              >
                <RotateCcwIcon />
              </IconButton>
            ) : null}
            <IconButton
              label="Look for skills again"
              onClick={() => void run("POST", "/api/skills/refresh")}
            >
              <RefreshCwIcon />
            </IconButton>
          </>
        }
      >
        <AppFolders
          folders={roots.map((root) => ({
            path: root.path,
            label: root.label,
            exists: root.exists,
            count: root.count,
            active: root.active,
          }))}
          onSwitch={(path, on) => void setRoots({ roots: { [path]: on } })}
          onAdd={onePerPath(addRoot)}
          onRemove={(path) => void setRoots({ remove: path })}
          countLabel="skills found"
        />
      </Section>
    </div>
  );
}

/** What a skill's row shows beside its name and switch: why it is not offered, and its files when it opens. */
function skillRow(
  skill: SkillState,
  onError: (error: string) => void,
): NonNullable<SwitchItem["row"]> {
  const mark =
    skill.status === "problem"
      ? { word: "Problem", why: skill.problem }
      : skill.status === "shadowed"
        ? { word: "Shadowed", why: `Shadowed by ${skill.shadowedBy}` }
        : !skill.modelInvocable
          ? { word: "Manual", why: `Only with $${skill.name}` }
          : undefined;
  return {
    ...(skill.studio === undefined ? {} : { meta: skill.studio }),
    hint: skill.description,
    label: `${skill.name} files`,
    muted: skill.status !== "ok",
    status:
      mark === undefined ? undefined : (
        <Hint
          label={mark.why}
          render={
            <Badge
              variant={skill.status === "problem" ? "destructive" : "secondary"}
            />
          }
        >
          {mark.word}
        </Hint>
      ),
    children: <SkillViewer skill={skill} onError={onError} />,
  };
}
