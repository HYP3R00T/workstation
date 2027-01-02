// Connecting something more: for this computer or for one project. On Claude Code its own install command is pasted,
// shown with what it adds and where that comes from, and run on the person's yes; then they sign in if it asks for
// that. What is there and was never signed in to waits below, under who would have it. On pi it is one of the ready
// services.
import type { CheckedConnection } from "@workstation/protocol";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  ErrorLine,
  Input,
  Label,
  Segmented,
  Spinner,
  Textarea,
} from "@workstation/ui";
import { LaptopIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { ProjectIcon } from "@/components/ProjectIcon.tsx";
import { request } from "@/lib/api.ts";
import { useClaudeHere } from "@/state/settings/programs.ts";
import { ConnectionRows, SignIn } from "./ConnectionRows.tsx";
import {
  type ConnectionsHere,
  type ForProject,
  isConnected,
  useConnections,
} from "./connections.ts";
import { ServiceRows } from "./ServiceRows.tsx";

const COMPUTER = "computer";

export function ConnectDialog({
  project,
  here,
  plugin = false,
  onClose,
  onChanged,
}: {
  /** The project it was opened in, which it can be for alone. */
  project: ForProject | undefined;
  /** What Claude Code brings there; none on pi. */
  here?: ConnectionsHere;
  /** It was asked for to install a plugin, which Claude Code does whichever program answers. */
  plugin?: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const claudeHere = useClaudeHere();
  const [level, setLevel] = useState<string>(project?.id ?? COMPUTER);
  const [fixed, setFixed] = useState(false);
  const chosen = level === COMPUTER ? undefined : project;
  const offered = here?.value?.connections.filter(
    (item) =>
      !isConnected(item) &&
      (item.level === "computer") === (level === COMPUTER),
  );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="md"
        className="flex max-h-[calc(100dvh-3rem)] flex-col gap-4 overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{plugin ? "Install a plugin" : "Connect"}</DialogTitle>
        </DialogHeader>
        {project === undefined ? null : (
          <Segmented
            label="For"
            value={level}
            onChange={setLevel}
            options={[
              {
                value: COMPUTER,
                label: "This computer",
                icon: <LaptopIcon />,
                hint: "Every project shares it, with one sign-in.",
                disabled: fixed,
              },
              {
                value: project.id,
                label: project.name,
                icon: (
                  <ProjectIcon
                    icon={project.icon}
                    color={project.color}
                    project={project.id}
                  />
                ),
                hint: "Only this project has it, with a sign-in of its own.",
                disabled: fixed,
              },
            ]}
          />
        )}
        {plugin ? null : (
          <ServiceRows key={level} project={chosen?.id} onChanged={onChanged} />
        )}
        {plugin || claudeHere ? (
          <PasteCommand
            project={chosen}
            label={
              plugin
                ? "Paste the install command"
                : "For Claude Code only: paste its install command"
            }
            example={plugin ? INSTALL : `${ADD}\n${INSTALL}`}
            onAdded={() => {
              setFixed(true);
              onChanged();
            }}
            onClose={onClose}
          >
            {here === undefined || (offered ?? []).length === 0 ? null : (
              <section
                aria-label="Not connected yet"
                className="flex flex-col gap-1"
              >
                <h3 className="text-sm font-medium">Not connected yet</h3>
                <ErrorLine>{here.problem}</ErrorLine>
                <ConnectionRows
                  items={offered ?? []}
                  here={here}
                  project={project}
                />
              </section>
            )}
          </PasteCommand>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const KIND: Record<CheckedConnection["kind"], string> = {
  server: "MCP server",
  plugin: "Plugin",
  marketplace: "Plugin marketplace",
};

const ADD = "claude mcp add --transport http github https://…";
const INSTALL = "claude plugin install name@marketplace";

function PasteCommand({
  project,
  label,
  example,
  onAdded,
  onClose,
  children,
}: {
  project: ForProject | undefined;
  label: string;
  /** What such a command looks like. */
  example: string;
  onAdded: () => void;
  onClose: () => void;
  /** Stands below the box until a command is read. */
  children: ReactNode;
}) {
  const id = useId();
  const [command, setCommand] = useState("");
  const [secret, setSecret] = useState("");
  const [checked, setChecked] = useState<{
    of: CheckedConnection;
    /** Another level gives it another name, so it is checked again. */
    project: string | undefined;
  }>();
  const [added, setAdded] = useState<CheckedConnection>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const send = async (path: string, more = {}) => {
    setBusy(true);
    const answer = await request<CheckedConnection>("POST", path, {
      command,
      ...(project === undefined ? {} : { project: project.id }),
      ...more,
    });
    setBusy(false);
    setProblem(answer.ok ? undefined : answer.problem);
    return answer.ok ? answer.value : undefined;
  };
  if (added !== undefined)
    return <Added added={added} project={project} onClose={onClose} />;
  const found = checked?.project === project?.id ? checked?.of : undefined;
  if (found === undefined)
    return (
      <>
        <form
          className="flex flex-col gap-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const of = await send("/api/connections/check");
            if (of !== undefined) setChecked({ of, project: project?.id });
          }}
        >
          <Label htmlFor={id}>{label}</Label>
          <Textarea
            id={id}
            value={command}
            rows={3}
            spellCheck={false}
            autoComplete="off"
            placeholder={example}
            className="font-mono text-xs"
            onChange={(event) => setCommand(event.target.value)}
          />
          <ErrorLine>{problem}</ErrorLine>
          <Button
            type="submit"
            className="self-end"
            disabled={busy || command.trim() === ""}
          >
            Continue
          </Button>
        </form>
        {children}
      </>
    );
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const done = await send(
          "/api/connections",
          found.needsSecret ? { secret } : {},
        );
        if (done === undefined) return;
        setCommand("");
        setSecret("");
        setAdded(done);
        onAdded();
      }}
    >
      <dl className="grid grid-cols-[5rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <Fact name="Adds">
          {KIND[found.kind]} <b className="font-medium">{found.name}</b>
        </Fact>
        <Fact name="From">{found.from}</Fact>
        <Fact name="For">
          {project === undefined
            ? "Every project, and Claude Code in your terminal"
            : found.kind === "server"
              ? `Only ${project.name}, and Claude Code in its folder`
              : `Only ${project.name} here. Claude Code in your terminal has it everywhere.`}
        </Fact>
        <Fact name="Runs">
          <code className="font-mono text-xs break-words">{found.shown}</code>
        </Fact>
      </dl>
      <p className="text-sm text-warning">
        {found.kind !== "server"
          ? "A plugin can bring skills, agents, servers and hooks. They run with your rights."
          : found.program
            ? "This program runs with your rights, outside the fence."
            : "What agents send it leaves this computer."}
      </p>
      {found.needsSecret ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-secret`}>Client secret</Label>
          <Input
            id={`${id}-secret`}
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
          />
        </div>
      ) : null}
      <ErrorLine>{problem}</ErrorLine>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setProblem(undefined);
            setChecked(undefined);
          }}
        >
          Back
        </Button>
        <Button
          type="submit"
          disabled={busy || (found.needsSecret && secret.trim() === "")}
        >
          {busy ? <Spinner /> : null}
          Add it
        </Button>
      </div>
    </form>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** What came of it: ready, or a sign-in to do first. */
function Added({
  added,
  project,
  onClose,
}: {
  added: CheckedConnection;
  project: ForProject | undefined;
  onClose: () => void;
}) {
  const isServer = added.kind === "server";
  const here = useConnections(project?.id, isServer);
  const found = here.value?.connections.find(({ name }) => name === added.name);
  const waits = isServer && found === undefined && !here.failed;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {waits ? (
        <p className="flex items-center gap-2">
          <Spinner />
          Added. Looking whether it answers…
        </p>
      ) : found?.state === "sign-in" ? (
        <div className="flex items-center gap-3">
          <p className="flex-1">
            <b className="font-medium">{added.name}</b> is added and needs your
            sign-in.
          </p>
          <SignIn name={added.name} here={here} />
        </div>
      ) : found?.state === "failed" ? (
        <p>
          <b className="font-medium">{added.name}</b> is added but did not
          start. {found.problem}
        </p>
      ) : added.kind === "marketplace" ? (
        <p>Added. Now its plugins can be installed with a command.</p>
      ) : (
        <p>
          <b className="font-medium">{added.name}</b> is there from your next
          message.
        </p>
      )}
      <ErrorLine>{here.refused?.why ?? here.problem}</ErrorLine>
      <Button className="self-end" variant="secondary" onClick={onClose}>
        {found?.state === "sign-in" ? "Later" : "Done"}
      </Button>
    </div>
  );
}
