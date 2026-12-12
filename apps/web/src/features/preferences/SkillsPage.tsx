// Preferences › Skills: the folders Core looks in and the skills found there, for every new conversation.
// Each folder can be hidden or shown; a folder added by path can be removed. A skill's row opens its files, read-only:
// the tree on the left, the chosen file on the right. Project switches live on the project's settings page.
import type {
  SkillCatalog,
  SkillFile,
  SkillFileContent,
  SkillRoot,
  SkillState,
} from "@workstation/protocol";
import { cn } from "cn";
import {
  ChevronRightIcon,
  FileIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  FolderXIcon,
  RefreshCwIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SwitchGroup } from "@/components/SwitchGroup.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip.tsx";
import { Markdown, MarkdownCode } from "@/features/chat/Markdown.tsx";
import { FolderPicker } from "@/features/conversations/FolderPicker.tsx";
import { groupSkills, switchable, tally } from "@/features/skills/groups.ts";
import { call } from "@/lib/api.ts";

export function SkillsPage() {
  const [catalog, setCatalog] = useState<SkillCatalog>();
  const [error, setError] = useState<string>();
  const [reads, setReads] = useState(0);
  const [picking, setPicking] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reads is the reason to read again
  useEffect(() => {
    let current = true;
    void fetch("/api/skills")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SkillCatalog | undefined) => {
        if (current && body !== undefined) setCatalog(body);
      })
      .catch(() => setError("Core did not answer."));
    return () => {
      current = false;
    };
  }, [reads]);
  const reload = useCallback(() => setReads((count) => count + 1), []);

  const run = async (method: string, path: string, body?: unknown) => {
    setError(undefined);
    const failed = await call(method, path, body);
    if (failed !== undefined) setError(failed);
    reload();
  };
  const setRoots = (body: unknown) => run("PUT", "/api/skills/roots", body);

  const skills = catalog?.skills ?? [];
  // A vendor folder that is not on this computer has nothing to switch on.
  const roots = (catalog?.roots ?? []).filter(
    (root) => root.exists || root.scope !== "other",
  );
  return (
    <div className="flex flex-col gap-6 py-2">
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <section aria-label="Skill folders" className="flex flex-col gap-1">
        <div className="flex h-8 items-center gap-1">
          <h2 className="flex-1 text-sm font-semibold">Folders</h2>
          <ControlButton label="Add a folder" onClick={() => setPicking(true)}>
            <FolderPlusIcon />
          </ControlButton>
          <ControlButton
            label="Look for skills again"
            onClick={() => void run("POST", "/api/skills/refresh")}
          >
            <RefreshCwIcon />
          </ControlButton>
        </div>
        {roots.map((root) => (
          <RootRow
            key={root.path}
            root={root}
            onSet={(on) => void setRoots({ roots: { [root.path]: on } })}
            onRemove={() => void setRoots({ remove: root.path })}
          />
        ))}
      </section>
      <section aria-label="Skills" className="flex flex-col gap-1">
        <div className="flex h-8 items-center gap-2">
          <h2 className="text-sm font-semibold">Skills</h2>
          <span className="text-xs text-muted-foreground tabular-nums">
            {skills.filter((skill) => skill.enabled).length} of {skills.length}{" "}
            on
          </span>
        </div>
        {catalog !== undefined && skills.length === 0 ? (
          <p className="text-xs text-muted-foreground">No skills found.</p>
        ) : null}
        {groupSkills(skills).map((group) => {
          const { on, of } = tally(group.skills);
          return (
            <SwitchGroup
              key={group.id}
              id={`skills:${group.id}`}
              title={group.title}
              on={on}
              of={of}
              label={`${group.title} skills`}
              switchLabel={`All ${group.title} skills`}
              onToggle={(value) =>
                void run("PUT", "/api/skills", {
                  skills: Object.fromEntries(
                    group.skills
                      .filter(switchable)
                      .map((skill) => [skill.name, value]),
                  ),
                })
              }
            >
              {group.skills.map((skill) => (
                <li key={skill.path} className="-ml-[2.375rem]">
                  <SkillRow
                    skill={skill}
                    onToggle={(value) =>
                      void run("PUT", "/api/skills", {
                        skills: { [skill.name]: value },
                      })
                    }
                    onError={setError}
                  />
                </li>
              ))}
            </SwitchGroup>
          );
        })}
      </section>
      <FolderPicker
        open={picking}
        onClose={() => setPicking(false)}
        onChoose={(paths) => {
          setPicking(false);
          const path = paths[0];
          if (path !== undefined) void setRoots({ add: path });
        }}
      />
    </div>
  );
}

function RootRow({
  root,
  onSet,
  onRemove,
}: {
  root: SkillRoot;
  onSet: (on: boolean) => void;
  onRemove: () => void;
}) {
  const Icon = root.exists ? FolderIcon : FolderXIcon;
  return (
    <div
      className={cn(
        "flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/40",
        !root.active && "text-muted-foreground",
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="w-28 shrink-0 truncate text-sm">{root.label}</span>
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" />
          }
        >
          {root.path}
        </TooltipTrigger>
        <TooltipContent>
          {root.exists ? root.path : `${root.path} is not on this computer`}
        </TooltipContent>
      </Tooltip>
      <span className="w-8 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {root.exists ? root.count : "–"}
      </span>
      {root.scope === "custom" ? (
        <ControlButton label="Remove this folder" onClick={onRemove}>
          <Trash2Icon />
        </ControlButton>
      ) : (
        <span className="size-7 shrink-0" />
      )}
      <Switch
        size="sm"
        aria-label={`Look in ${root.label}`}
        checked={root.active}
        onCheckedChange={(checked) => onSet(checked)}
      />
    </div>
  );
}

function SkillRow({
  skill,
  onToggle,
  onError,
}: {
  skill: SkillState;
  onToggle: (value: boolean | null) => void;
  onError: (error: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const usable = skill.status === "ok";
  const why =
    skill.status === "problem"
      ? skill.problem
      : skill.status === "shadowed"
        ? `Shadowed by ${skill.shadowedBy}`
        : !skill.modelInvocable
          ? `Only with $${skill.name}`
          : undefined;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-md has-data-[panel-open]:bg-muted/30"
    >
      <div className="flex h-9 items-center gap-2 rounded-md px-2 hover:bg-muted/40">
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-label={`${skill.name} files`}
          title={skill.description}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          <span
            className={cn(
              "truncate text-sm",
              !usable && "text-muted-foreground",
            )}
          >
            {skill.name}
          </span>
          {why === undefined ? null : (
            <Badge
              variant={skill.status === "problem" ? "destructive" : "outline"}
              title={why}
            >
              {skill.status === "problem"
                ? "Problem"
                : skill.status === "shadowed"
                  ? "Shadowed"
                  : "Manual"}
            </Badge>
          )}
        </CollapsibleTrigger>
        <Switch
          size="sm"
          aria-label={`${skill.name} in new conversations`}
          disabled={!usable || !skill.modelInvocable}
          checked={skill.enabled && usable}
          onCheckedChange={(checked) => onToggle(checked)}
        />
      </div>
      <CollapsibleContent>
        {open ? <SkillViewer skill={skill} onError={onError} /> : null}
      </CollapsibleContent>
    </Collapsible>
  );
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
    void fetch(`/api/skills/file?${query}`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SkillFile | undefined) =>
        body === undefined
          ? setFailed("Core cannot show this skill.")
          : setFile(body),
      )
      .catch(() => setFailed("Core did not answer."));
  }, [query]);

  useEffect(() => {
    setContent(undefined);
    if (chosen === "SKILL.md") return;
    void fetch(`/api/skills/file?${query}&file=${encodeURIComponent(chosen)}`)
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: SkillFileContent | undefined) => setContent(body))
      .catch(() => undefined);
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
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" />
              }
            >
              {file.dir}
            </TooltipTrigger>
            <TooltipContent>{file.dir}</TooltipContent>
          </Tooltip>
          <ControlButton label="Open the folder" onClick={() => void reveal()}>
            <FolderOpenIcon />
          </ControlButton>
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
          <ControlButton
            label="Open this file"
            onClick={() => void reveal(chosen)}
          >
            <SquareArrowOutUpRightIcon />
          </ControlButton>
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
