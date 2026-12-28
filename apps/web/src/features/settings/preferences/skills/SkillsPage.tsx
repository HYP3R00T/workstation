// Preferences › Skills, for every new conversation: Claude Code's, those of plugins, the owner's own and the shared ones, a
// section each, and the folders Core looks in. Each folder can be hidden or shown; a folder added by path can be removed.
// A skill's row opens its files, read-only: the tree on the left, the chosen file on the right. A plugin's has no switch
// (docs/designs/abilities.md). A project's switches are on the project's page.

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
import {
  type SwitchItem,
  SwitchRows,
} from "@/features/agent/switches/SwitchList.tsx";
import { switchable, tally } from "@/features/agent/switches/skill-groups.ts";
import { byPlace } from "@/features/settings/preferences/by-place.ts";
import {
  PlaceSection,
  PluginFolds,
} from "@/features/settings/preferences/PlaceSection.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { SkillViewer } from "./SkillViewer.tsx";

const PLACES = [
  {
    id: "claude",
    title: "Claude Code",
    path: "~/.claude/skills",
    info: "Skills any Claude Code on this computer has.",
  },
  {
    id: "plugins",
    title: "From plugins",
    info: "On and off with their plugin.",
  },
  {
    id: "workstation",
    title: "Workstation",
    path: "~/Workstation/skills",
    info: "Yours, for both programs. Two come with Workstation, and a studio can bring some.",
  },
  {
    id: "shared",
    title: "Shared",
    path: "~/.agents/skills",
    info: "Other agent programs read these too.",
  },
] as const;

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
  const places = byPlace(
    skills,
    (skill) => catalog?.roots.find((root) => root.path === skill.root),
    PLACES,
    needle === "" ? ["workstation"] : [],
  );
  const item = (skill: SkillState): SwitchItem => ({
    name: skill.name,
    key: skill.path,
    label: skill.name,
    on: skill.enabled && skill.status === "ok",
    fixed: !switchable(skill),
    bare: skill.plugin !== undefined,
    switchLabel: `${skill.name} in new conversations`,
    row: skillRow(skill, setError),
  });
  const rows = (some: readonly SkillState[]) => (
    <SwitchRows
      items={some.map(item)}
      onChange={(change) => void run("PUT", "/api/skills", { skills: change })}
    />
  );
  // A vendor folder that is not on this computer has nothing to switch on.
  const roots = (catalog?.roots ?? []).filter(
    (root) =>
      root.scope !== "plugin" && (root.exists || root.scope !== "other"),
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
      {catalog !== undefined && needle !== "" && skills.length === 0 ? (
        <p className="px-2 text-xs text-muted-foreground">No skills found.</p>
      ) : null}
      {catalog === undefined
        ? null
        : places.map((place) => {
            const { on, of } = tally(place.items);
            return (
              <PlaceSection
                key={`${place.id}${needle === "" ? "" : ":looking"}`}
                id="skills"
                place={place}
                looking={needle !== ""}
                {...(of === 0
                  ? {}
                  : {
                      count: `${on}/${of}`,
                      countLabel: "skills switched on",
                    })}
              >
                {place.id === "plugins" ? (
                  <PluginFolds
                    items={place.items}
                    one="skill"
                    isOff={(skill) => !skill.enabled}
                    looking={needle !== ""}
                  >
                    {rows}
                  </PluginFolds>
                ) : (
                  rows(place.items)
                )}
              </PlaceSection>
            );
          })}
      <Section
        foldId="skills"
        startOpen={false}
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
        ? { word: "Replaced", why: `Replaced by ${skill.shadowedBy}` }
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
