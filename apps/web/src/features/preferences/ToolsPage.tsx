// Preferences › Tools: every tool Core offers, by group, each with a switch for whether it is on for the whole machine.
// That is the default every project and conversation inherits until it sets its own; the description the model gets
// (the owner's own replaces it everywhere), the JSON schema of its arguments, and where its code are on the row, which
// opens to show them. The code can be read but not edited.
import type {
  ToolCatalog,
  ToolGroup,
  ToolInfo,
  ToolRule,
  ToolSourceFile,
} from "@workstation/protocol";
import { ChevronRightIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { ToolDescription } from "./ToolDescriptions.tsx";
import { ToolRules } from "./ToolRules.tsx";

export function ToolsPage() {
  const [catalog, setCatalog] = useState<ToolCatalog>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => setCatalog(body))
      .catch(() => setError("Core did not answer. Is it running?"));
  }, []);

  const put = useCallback(async (path: string, body: unknown) => {
    setError(undefined);
    const response = await fetch(path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => undefined);
    if (!response?.ok) return setError("The change could not be saved.");
    // The answer leaves out schemas and origins: keep those from the first read.
    const next = (await response.json()) as ToolCatalog;
    setCatalog((current) =>
      current === undefined
        ? next
        : {
            ...current,
            defaults: next.defaults,
            descriptions: next.descriptions,
            rules: next.rules ?? {},
          },
    );
  }, []);

  return (
    <div className="flex flex-col gap-1 py-2">
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {catalog?.groups
        .filter((group) => group.scope === undefined)
        .map((group) => (
          <section
            key={group.id}
            aria-label={group.name}
            className="flex flex-col pt-3"
          >
            <div className="flex items-center gap-2 pr-1.5 pl-1.5">
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  {group.name}
                </h2>
                <p className="pb-1 text-xs text-muted-foreground">
                  {group.description}
                  {group.needsFolder ? " Needs a project folder." : ""}
                </p>
              </div>
              {group.scope === undefined ? (
                <Switch
                  size="sm"
                  aria-label={`All ${group.name} tools on the machine`}
                  checked={group.tools.every(
                    (tool) =>
                      (catalog.defaults[tool.name] ?? tool.enabledByDefault) ===
                      true,
                  )}
                  onCheckedChange={(checked) =>
                    void put("/api/tools", {
                      tools: Object.fromEntries(
                        group.tools.map((tool) => [tool.name, checked]),
                      ),
                    })
                  }
                />
              ) : null}
            </div>
            {group.tools.map((tool) => (
              <ToolRow
                key={tool.name}
                group={group}
                tool={tool}
                setDefault={catalog.defaults[tool.name]}
                onSwitch={(on) =>
                  put("/api/tools", { tools: { [tool.name]: on } })
                }
                own={catalog.descriptions[tool.name]}
                onDescription={(text) =>
                  put("/api/tools/descriptions", {
                    descriptions: { [tool.name]: text },
                  })
                }
                rule={catalog.rules?.[tool.name]}
                onRule={(rule) =>
                  put("/api/tools/rules", { rules: { [tool.name]: rule } })
                }
              />
            ))}
          </section>
        ))}
    </div>
  );
}

function ToolRow({
  group,
  tool,
  setDefault,
  onSwitch,
  own,
  onDescription,
  rule,
  onRule,
}: {
  group: ToolGroup;
  tool: ToolInfo;
  /** What the defaults say, when they say anything. */
  setDefault: boolean | undefined;
  onSwitch: (on: boolean) => Promise<void>;
  own: string | undefined;
  onDescription: (text: string | null) => Promise<void>;
  rule: ToolRule | undefined;
  onRule: (rule: ToolRule | null) => Promise<void>;
}) {
  const on = setDefault ?? tool.enabledByDefault;
  return (
    <Collapsible className="rounded-md hover:bg-muted/40 has-data-[panel-open]:bg-muted/40">
      <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-1.5">
        <CollapsibleTrigger
          className="group/trigger flex min-w-0 flex-1 items-center gap-1.5 text-left"
          aria-label={`${tool.label} details`}
        >
          <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]/trigger:rotate-90" />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="text-sm">{tool.label}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {tool.name}
              </span>
              {own === undefined ? null : (
                <span className="text-xs text-primary">Description edited</span>
              )}
              {rule === undefined ? null : (
                <span className="text-xs text-primary">Rules changed</span>
              )}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {tool.description}
            </span>
          </span>
        </CollapsibleTrigger>
        {group.scope === undefined ? (
          <Switch
            size="sm"
            aria-label={`${tool.label} on the machine`}
            checked={on}
            onCheckedChange={(checked) => void onSwitch(checked)}
          />
        ) : null}
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-3 pr-1.5 pb-3 pl-7">
          <Detail title="Description the model gets">
            <ToolDescription
              tool={tool}
              own={own}
              onSave={onDescription}
              inline
            />
          </Detail>
          <Detail title="Arguments (JSON schema)">
            <pre className="max-h-72 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-xs leading-relaxed">
              {JSON.stringify(tool.parameters ?? {}, null, 2)}
            </pre>
          </Detail>
          <ToolRules tool={tool} rule={rule} onChange={onRule} />
          <Source group={group} tool={tool} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Detail({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold text-foreground/80">{title}</h3>
      {children}
    </div>
  );
}

/** Where the code is, and its text on request, read-only. */
function Source({ group, tool }: { group: ToolGroup; tool: ToolInfo }) {
  const [file, setFile] = useState<ToolSourceFile>();
  const [error, setError] = useState<string>();
  const origin = tool.origin;
  const show = async () => {
    if (file !== undefined) return setFile(undefined);
    setError(undefined);
    const response = await fetch(
      `/api/tools/source?name=${encodeURIComponent(tool.name)}`,
    ).catch(() => undefined);
    if (response?.ok) setFile((await response.json()) as ToolSourceFile);
    else setError("Core cannot show this tool's code.");
  };
  return (
    <Detail title="Code">
      <div className="flex items-center gap-2 text-xs">
        <span className="min-w-0 flex-1 truncate" title={origin?.file}>
          {origin?.source ?? group.kind}
          {origin?.file === undefined ? "" : ` · ${origin.file}`}
        </span>
        {origin?.file === undefined ? null : (
          <Button size="xs" variant="ghost" onClick={() => void show()}>
            {file === undefined ? "View code" : "Hide code"}
          </Button>
        )}
      </div>
      {error === undefined ? null : (
        <p className="text-xs text-destructive">{error}</p>
      )}
      {file === undefined ? null : (
        <pre className="max-h-96 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-xs leading-relaxed">
          {file.text}
        </pre>
      )}
    </Detail>
  );
}
