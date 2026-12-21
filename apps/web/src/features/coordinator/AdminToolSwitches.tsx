// The admin tools of a coordinator, one switch each: list, rename, delete and create conversations, sections and
// projects, and change a project's instructions. They are on for a coordinator by default; this is where one is turned
// off. Other conversations can switch the same tools on for themselves, in the sidebar, where they are off by default.
import type { ToolInfo } from "@workstation/protocol";
import { Hint, SWITCH_ROW, Switch } from "@workstation/ui";

export function AdminToolSwitches({
  tools,
  isOn,
  onChange,
}: {
  tools: ToolInfo[];
  isOn: (name: string) => boolean;
  onChange: (name: string, on: boolean) => void;
}) {
  return (
    <ul className="flex flex-col">
      {tools.map((tool) => (
        <li key={tool.name} className={SWITCH_ROW}>
          <Hint
            label={tool.description}
            render={<span className="min-w-0 flex-1 truncate text-sm" />}
          >
            {tool.label}
            <span className="pl-2 text-xs text-muted-foreground">
              {tool.description}
            </span>
          </Hint>
          <Switch
            size="sm"
            aria-label={`${tool.label}`}
            checked={isOn(tool.name)}
            onCheckedChange={(checked) => onChange(tool.name, checked)}
          />
        </li>
      ))}
    </ul>
  );
}
