// Preferences › Advanced › Context, Hooks and Code mode: the settings declared for each tab, drawn as rows, with what
// Durable fixes and cannot be changed said beside them. Only what Durable 1.8.0 lets a host set is offered.
import type { ToolCatalog, ToolInfo } from "@workstation/protocol";
import {
  type PreferenceTab,
  SETTINGS,
  type SettingDefinition,
} from "@workstation/protocol/settings";
import { PencilIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { SettingRow } from "./SettingRow.tsx";

function Rows({ tab }: { tab: PreferenceTab }) {
  return (SETTINGS as readonly SettingDefinition[])
    .filter((setting) => setting.tab === tab && setting.custom !== true)
    .map((setting) => <SettingRow key={setting.key} setting={setting} />);
}

/** A row that is not a setting: a fixed fact, or a control kept elsewhere. */
function Fact({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p
          className="truncate text-xs text-muted-foreground"
          title={typeof children === "string" ? children : undefined}
        >
          {children}
        </p>
      </div>
      {action === undefined ? null : (
        <div className="flex shrink-0 items-center gap-2">{action}</div>
      )}
    </div>
  );
}

export function ContextPage({
  onTab,
}: {
  onTab: (tab: PreferenceTab) => void;
}) {
  return (
    <div className="flex flex-col py-2">
      <Rows tab="context" />
      <Fact
        title="Summary instructions"
        action={
          <ControlButton label="Edit" onClick={() => onTab("instructions")}>
            <PencilIcon />
          </ControlButton>
        }
      >
        Used by /compact. Automatic summaries use Durable's own prompt, which
        cannot be changed.
      </Fact>
      <Fact title="Tool output">
        Each tool result is cut at 50 KB or 2,000 lines; commands keep the end,
        code mode keeps up to 4 MB. Durable fixes these per tool.
      </Fact>
    </div>
  );
}

export function HooksPage() {
  return (
    <div className="flex flex-col py-2">
      <Rows tab="hooks" />
      <Fact title="Fit images">
        Shrinks or converts every image a tool returns to what the model
        accepts. Always on: an image the provider rejects would fail every later
        request.
      </Fact>
    </div>
  );
}

const CODEMODE = "codemode";

export function CodeModePage() {
  const [tool, setTool] = useState<ToolInfo>();
  const [own, setOwn] = useState<boolean>();
  const [error, setError] = useState<string>();

  const take = useCallback((catalog: ToolCatalog) => {
    setTool(
      catalog.groups
        .find((group) => group.id === CODEMODE)
        ?.tools.find((item) => item.name === CODEMODE),
    );
    setOwn(catalog.defaults[CODEMODE]);
  }, []);

  useEffect(() => {
    void fetch("/api/tools")
      .then((response) => (response.ok ? response.json() : undefined))
      .then((body: ToolCatalog | undefined) => {
        if (body !== undefined) take(body);
      })
      .catch(() => setError("Core did not answer. Is it running?"));
  }, [take]);

  const set = async (value: boolean | null) => {
    setError(undefined);
    const response = await fetch("/api/tools", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tools: { [CODEMODE]: value } }),
    }).catch(() => undefined);
    if (!response?.ok) return setError("The change could not be saved.");
    take((await response.json()) as ToolCatalog);
  };

  return (
    <div className="flex flex-col py-2">
      {error === undefined ? null : (
        <p className="pb-2 text-sm text-destructive">{error}</p>
      )}
      {tool === undefined ? null : (
        <Fact
          title="On in new conversations"
          action={
            <>
              {own === undefined ? null : (
                <ControlButton
                  label="Reset to default"
                  onClick={() => void set(null)}
                >
                  <RotateCcwIcon />
                </ControlButton>
              )}
              <Switch
                aria-label="Code mode in new conversations"
                checked={own ?? tool.enabledByDefault}
                onCheckedChange={(checked) => void set(checked)}
              />
            </>
          }
        >
          In new conversations.
        </Fact>
      )}
      <Rows tab="codemode" />
    </div>
  );
}
