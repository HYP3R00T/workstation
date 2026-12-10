// The selected machine's projects, each holding its conversations, in the secondary sidebar. Core keeps one
// conversation so far, in a default project; making projects and more conversations needs Core to support them,
// so those buttons say so instead of pretending.
import {
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
  SquarePenIcon,
} from "lucide-react";
import { useState } from "react";
import { ControlButton } from "@/components/ControlButton.tsx";
import { SidebarHeader } from "@/components/SidebarHeader.tsx";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible.tsx";

const LATER = "Core keeps one conversation for now";

type ConversationRow = { id: string; title: string; busy: boolean };
type ProjectRow = {
  id: string;
  name: string;
  conversations: ConversationRow[];
};

export function ConversationsPanel({
  machineName,
  busy,
  selected,
  onSelect,
}: {
  machineName: string;
  /** The main conversation is answering. */
  busy: boolean;
  /** The conversation is shown in the main area (not Preferences). */
  selected: boolean;
  onSelect: () => void;
}) {
  const projects: ProjectRow[] = [
    {
      id: "general",
      name: "General",
      conversations: [{ id: "main", title: "Main conversation", busy }],
    },
  ];
  return (
    <div className="flex h-full flex-col">
      <SidebarHeader title="Conversations">
        <ControlButton label={`New project: ${LATER}`} side="bottom" disabled>
          <FolderPlusIcon />
        </ControlButton>
        <ControlButton
          label={`New conversation: ${LATER}`}
          side="bottom"
          disabled
        >
          <SquarePenIcon />
        </ControlButton>
      </SidebarHeader>
      <p className="-mt-1.5 truncate px-3 pb-2 text-xs text-muted-foreground">
        On {machineName}
      </p>
      <nav
        aria-label="Projects"
        className="min-h-0 flex-1 overflow-y-auto px-1.5"
      >
        {projects.map((project) => (
          <Project
            key={project.id}
            project={project}
            selected={selected}
            onSelect={onSelect}
          />
        ))}
      </nav>
    </div>
  );
}

function Project({
  project,
  selected,
  onSelect,
}: {
  project: ProjectRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-sm text-sidebar-foreground/90 outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-90" />
        <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate font-medium">{project.name}</span>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {project.conversations.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="ml-[15px] border-l border-sidebar-border py-0.5 pl-1.5">
          {project.conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                aria-current={selected ? "page" : undefined}
                onClick={onSelect}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground"
              >
                {conversation.busy ? (
                  <LoaderCircleIcon
                    aria-label="Answering"
                    className="size-4 shrink-0 animate-spin text-sidebar-primary"
                  />
                ) : (
                  <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{conversation.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
