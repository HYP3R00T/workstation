// Preferences › Skills: the folders Core looks in and the skills found there, for every new conversation.
// Each folder can be hidden or shown; a folder added by path can be removed. A skill's row opens its files, read-only:
// the tree on the left, the chosen file on the right. Project switches live on the project's settings page.

import type {
  SkillCatalog,
  SkillFile,
  SkillFileContent,
  SkillState,
} from "@workstation/protocol";
import {
  Badge,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ErrorLine,
  FilterBox,
  Hint,
  IconButton,
  onePerPath,
  Section,
} from "@workstation/ui";
import { cn } from "cn";
import {
  ChevronRightIcon,
  FileIcon,
  FileTextIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareArrowOutUpRightIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AppFolders } from "@/components/AppFolders.tsx";
import { Markdown, MarkdownCode } from "@/features/chat/Markdown.tsx";
import { skillItems } from "@/features/switches/groups.tsx";
import {
  type SwitchItem,
  SwitchList,
} from "@/features/switches/SwitchList.tsx";
import { tally } from "@/features/switches/skill-groups.ts";
import { call, read } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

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

/** A folder or a file in a skill's tree. */
type Node = { name: string; path: string; children?: Node[] };

/** The files as a tree: `SKILL.md` first, then folders, then files, by name. */
function treeOf(files: readonly string[]): Node[] {
  const root: Node = { name: "", path: "", children: [] };
  for (const file of files) {
    let at = root;
    const parts = file.split("/");
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join("/");
      const leaf = index === parts.length - 1;
      let next = at.children?.find((child) => child.name === part);
      if (next === undefined) {
        next = leaf ? { name: part, path } : { name: part, path, children: [] };
        at.children?.push(next);
      }
      at = next;
    });
  }
  const rank = (node: Node) =>
    node.path === "SKILL.md" ? 0 : node.children === undefined ? 2 : 1;
  const sort = (nodes: Node[]): Node[] =>
    nodes
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
      .map((node) =>
        node.children === undefined
          ? node
          : { ...node, children: sort(node.children) },
      );
  return sort(root.children ?? []);
}

const LANGUAGES: Record<string, string> = {
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  html: "html",
  css: "css",
  rb: "ruby",
  go: "go",
  rs: "rust",
};

const size = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;

/** `SKILL.md` without its frontmatter, which the viewer shows as its header. */
const body = (text: string) =>
  text.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\s*(\r?\n|$)/, "");

function SkillViewer({
  skill,
  onError,
}: {
  skill: SkillState;
  onError: (error: string) => void;
}) {
  const [file, setFile] = useState<SkillFile>();
  const [chosen, setChosen] = useState("SKILL.md");
  const [content, setContent] = useState<SkillFileContent>();
  const [failed, setFailed] = useState<string>();
  const query = `path=${encodeURIComponent(skill.path)}`;

  useEffect(() => {
    void read<SkillFile>(`/api/skills/file?${query}`).then((body) =>
      body === undefined
        ? setFailed("Core cannot show this skill.")
        : setFile(body),
    );
  }, [query]);

  useEffect(() => {
    setContent(undefined);
    if (chosen === "SKILL.md") return;
    void read<SkillFileContent>(
      `/api/skills/file?${query}&file=${encodeURIComponent(chosen)}`,
    ).then(setContent);
  }, [query, chosen]);

  const tree = useMemo(() => treeOf(file?.files ?? []), [file]);
  const reveal = async (target?: string) => {
    const problem = await call("POST", "/api/skills/open", {
      path: skill.path,
      ...(target === undefined ? {} : { file: target }),
    });
    if (problem !== undefined) onError(problem);
  };

  if (failed !== undefined)
    return <p className="px-8 pb-3 text-xs text-destructive">{failed}</p>;
  if (file === undefined) return null;
  return (
    <div className="mx-2 mb-2 flex h-[30rem] overflow-hidden rounded-md border bg-background">
      <nav
        aria-label={`${skill.name} files`}
        className="flex w-56 shrink-0 flex-col border-r"
      >
        <div className="flex h-9 shrink-0 items-center gap-1 border-b pr-1 pl-2">
          <Hint
            label={file.dir}
            render={
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" />
            }
          >
            {file.dir}
          </Hint>
          <IconButton label="Open the folder" onClick={() => void reveal()}>
            <FolderOpenIcon />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          <Tree nodes={tree} chosen={chosen} onChoose={setChosen} depth={0} />
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center gap-2 border-b pr-1 pl-3">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">
            {chosen}
          </span>
          {content === undefined ? null : (
            <span className="text-xs text-muted-foreground tabular-nums">
              {size(content.bytes)}
            </span>
          )}
          <IconButton
            label="Open this file"
            onClick={() => void reveal(chosen)}
          >
            <SquareArrowOutUpRightIcon />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3 text-sm">
          {chosen === "SKILL.md" ? (
            <>
              <header className="mb-4 flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2">
                <span className="font-semibold">{file.name}</span>
                <p className="text-foreground/80">{file.description}</p>
              </header>
              <Markdown text={body(file.text)} />
            </>
          ) : (
            <FileView content={content} />
          )}
        </div>
      </div>
    </div>
  );
}

function FileView({ content }: { content: SkillFileContent | undefined }) {
  if (content === undefined) return null;
  if (content.kind === "image" && content.dataUrl !== undefined)
    return (
      <img
        src={content.dataUrl}
        alt={content.file}
        className="max-w-full rounded-md"
      />
    );
  if (content.kind !== "text" || content.text === undefined)
    return (
      <p className="text-xs text-muted-foreground">
        {content.kind === "large" ? "Too large to show." : "Not a text file."}
      </p>
    );
  const extension = content.file.split(".").pop()?.toLowerCase() ?? "";
  if (extension === "md" || extension === "markdown")
    return <Markdown text={content.text} />;
  return (
    <MarkdownCode code={content.text} lang={LANGUAGES[extension] ?? "text"} />
  );
}

function Tree({
  nodes,
  chosen,
  onChoose,
  depth,
}: {
  nodes: readonly Node[];
  chosen: string;
  onChoose: (path: string) => void;
  depth: number;
}) {
  const indent = { paddingLeft: `${0.5 + depth * 0.75}rem` };
  return (
    <ul>
      {nodes.map((node) =>
        node.children === undefined ? (
          <li key={node.path}>
            <button
              type="button"
              style={indent}
              aria-current={chosen === node.path ? "true" : undefined}
              onClick={() => onChoose(node.path)}
              className={cn(
                "flex h-7 w-full items-center gap-1.5 pr-2 text-left text-xs hover:bg-muted/60",
                chosen === node.path && "bg-muted font-medium text-foreground",
              )}
            >
              {node.name.endsWith(".md") ? (
                <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
              ) : (
                <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
          </li>
        ) : (
          <li key={node.path}>
            <Collapsible defaultOpen>
              <CollapsibleTrigger
                style={indent}
                className="group/folder flex h-7 w-full items-center gap-1.5 pr-2 text-left text-xs hover:bg-muted/60"
              >
                <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/folder:rotate-90" />
                <span className="truncate">{node.name}</span>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <Tree
                  nodes={node.children}
                  chosen={chosen}
                  onChoose={onChoose}
                  depth={depth + 1}
                />
              </CollapsibleContent>
            </Collapsible>
          </li>
        ),
      )}
    </ul>
  );
}
