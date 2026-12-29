// One artifact with what can be done to it: look at an older version and go back to it, point at a part, see it at the
// size of a phone, keep it, have it built in the project, delete it. It always stands beside something, never alone over
// the window.
import { type Artifact, isDocument } from "@workstation/protocol";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorLine,
  IconButton,
  PanelHeader,
  Segmented,
} from "@workstation/ui";
import {
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FileDownIcon,
  HammerIcon,
  MonitorIcon,
  PinIcon,
  SmartphoneIcon,
  TrashIcon,
  XIcon,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { ConfirmDialog, type ConfirmSpec } from "@/components/dialogs.tsx";
import { PointButton } from "@/features/apps/studios/PointButton.tsx";
import { agoPhrase } from "@/lib/ago.ts";
import { activeTheme, onThemeChange } from "@/lib/theme.ts";
import { prefillComposer } from "@/state/drafts/prefill.ts";
import { ArtifactFrame } from "./ArtifactFrame.tsx";
import {
  deleteArtifact,
  keepArtifact,
  newestOf,
  pageOf,
  restoreArtifact,
} from "./artifacts.ts";
import { savePdf } from "./save-pdf.ts";

export function ArtifactView({
  artifact,
  n,
  onVersion,
  inProject,
  canPoint = true,
  onBack,
  onClose,
  onLeave,
}: {
  artifact: Artifact;
  /** The version to show; the newest when undefined. */
  n: number | undefined;
  onVersion: (n: number | undefined) => void;
  /** Its conversation is a project's. */
  inProject: boolean;
  /** There is a chat to say something in about it. */
  canPoint?: boolean;
  onBack?: (() => void) | undefined;
  /** Left out where what is around it closes it. */
  onClose?: () => void;
  /** Goes back to the chat, where this lies over it. */
  onLeave?: () => void;
}) {
  const { id, title, versions, kept, file } = artifact;
  const newest = newestOf(artifact);
  const version = versions.some((item) => item.n === n)
    ? (n ?? newest)
    : newest;
  const [phone, setPhone] = useState(false);
  const [saving, setSaving] = useState(false);
  const isText = isDocument(artifact);
  const inDark = useSyncExternalStore(
    onThemeChange,
    () => activeTheme().mode === "dark",
  );
  // A page of HTML has colors of its own.
  const dark = inDark && isText;
  const [asking, setAsking] = useState<ConfirmSpec>();
  const [problem, setProblem] = useState<string>();
  const run = (what: Promise<string | undefined>) => void what.then(setProblem);
  return (
    <section aria-label={title} className="flex h-full min-h-0 flex-col">
      <PanelHeader
        title={title}
        {...(onBack === undefined
          ? {}
          : { onBack, backLabel: "Back to the list" })}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Version ${version}, choose another`}
                    className="gap-1 px-2 text-muted-foreground tabular-nums"
                  />
                }
              >
                v{version}
                <ChevronDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-80 min-w-64">
                {versions.toReversed().map((item) => (
                  <DropdownMenuItem
                    key={item.n}
                    onClick={() =>
                      onVersion(item.n === newest ? undefined : item.n)
                    }
                  >
                    <CheckIcon
                      className={item.n === version ? "" : "invisible"}
                    />
                    <span className="min-w-0 truncate">
                      Version {item.n}
                      {item.note === undefined ? "" : `: ${item.note}`}
                    </span>
                    <span className="ml-auto shrink-0 pl-3 text-xs text-muted-foreground">
                      {agoPhrase(item.at, Date.now())}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {canPoint ? <PointButton /> : null}
            <Segmented
              iconsOnly
              className="max-sm:hidden"
              label="Size"
              value={phone ? "phone" : "full"}
              onChange={(size) => setPhone(size === "phone")}
              options={[
                { value: "full", label: "Full width", icon: <MonitorIcon /> },
                {
                  value: "phone",
                  label: "Phone size",
                  icon: <SmartphoneIcon />,
                },
              ]}
            />
            <DropdownMenu>
              <DropdownMenuTrigger render={<IconButton label="More" />}>
                <EllipsisIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                {inProject && canPoint && version === newest ? (
                  <DropdownMenuItem
                    onClick={() => {
                      onLeave?.();
                      prefillComposer(
                        `I like the artifact "${title}" as it is in version ${version} (${file}). ${isText ? "Add it to the project, where its documents are." : "Build it in the project."}`,
                      );
                    }}
                  >
                    <HammerIcon />
                    {isText
                      ? "Add it to the project"
                      : "Build it in the project"}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  disabled={saving}
                  onClick={() => {
                    setSaving(true);
                    void savePdf(id, version, title)
                      .then(setProblem)
                      .finally(() => setSaving(false));
                  }}
                >
                  <FileDownIcon />
                  {saving ? "Making the PDF…" : "Save as PDF"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() =>
                    setAsking({
                      title: `Delete ${title}?`,
                      description: "All its versions go. It cannot be undone.",
                      confirm: "Delete",
                      run: () => deleteArtifact(id),
                    })
                  }
                >
                  <TrashIcon />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {onClose === undefined ? null : (
              <IconButton label="Close" onClick={onClose}>
                <XIcon />
              </IconButton>
            )}
          </>
        }
      />
      <ArtifactFrame
        key={`${id} ${version} ${dark}`}
        src={`${pageOf(id, version)}${dark ? "?dark=1" : ""}`}
        dark={dark}
        links={isText}
        title={title}
        screen={`"${title}", version ${version}, file ${file}`}
        phone={phone}
        onEscape={() => onLeave?.()}
        // What to say about it is written in the chat.
        onPicked={() => onLeave?.()}
      />
      <ErrorLine className="px-3 pt-2 text-xs">{problem}</ErrorLine>
      <footer className="flex h-10 shrink-0 items-center gap-2 px-3 text-xs text-muted-foreground">
        {version === newest ? (
          <>
            <span className="min-w-0 truncate">
              {kept
                ? "Kept until you delete it"
                : "Deleted after 30 days without a change"}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={kept === true}
              className="ml-auto"
              onClick={() => run(keepArtifact(id, kept !== true))}
            >
              <PinIcon className={kept ? "fill-current" : ""} />
              {kept ? "Kept" : "Keep"}
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 truncate">
              Version {version} of {newest}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => onVersion(undefined)}
            >
              Show the newest
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                run(
                  restoreArtifact(id, version).then((failed) => {
                    if (failed === undefined) onVersion(undefined);
                    return failed;
                  }),
                )
              }
            >
              Go back to this
            </Button>
          </>
        )}
      </footer>
      <ConfirmDialog spec={asking} onClose={() => setAsking(undefined)} />
    </section>
  );
}
