// The bodies of the first-run steps (steps.tsx lists them). Each saves its own answers: a pick at once, typed text
// on Continue through useOnboardingStep, so the app behind is already as it will be.
import type {
  AboutInfo,
  ClaudeCodeStatus,
  CoordinatorProfile,
  Project,
  ProviderState,
  UsedFolder,
} from "@workstation/protocol";
import {
  Button,
  ErrorLine,
  IconButton,
  InfoTip,
  Input,
  Label,
  Segmented,
  Switch,
  useOnboardingStep,
} from "@workstation/ui";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderOpenIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { FolderChooser } from "@/components/FolderChooser.tsx";
import { FacePicker } from "@/components/faces/FacePicker.tsx";
import { LoginDialog } from "@/features/agent/models/LoginDialog.tsx";
import { ModelsPanel } from "@/features/agent/models/ModelsPanel.tsx";
import type { Run } from "@/features/agent/models/model-lists.ts";
import { ProviderLogo } from "@/features/agent/models/ProviderLogo.tsx";
import { setScene, useHome } from "@/features/pages/home/home.ts";
import { useOwnPicture } from "@/features/pages/home/own-picture.ts";
import { SCENES } from "@/features/pages/home/Scene.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { useProgramOf } from "@/state/settings/programs.ts";
import { workspaceApi } from "@/state/workspace/workspace.ts";

/** A labelled field, with an optional info button. */
function Field({
  label,
  htmlFor,
  info,
  children,
}: {
  label: string;
  htmlFor?: string;
  info?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="flex items-center gap-1">
        <Label htmlFor={htmlFor}>{label}</Label>
        {info === undefined ? null : (
          <InfoTip label={`About ${label.toLowerCase()}`}>{info}</InfoTip>
        )}
      </span>
      {children}
    </div>
  );
}

/**
 * Where the owner's folder is. Moving it takes a restart, and every later step saves into the folder, so the walk
 * waits here until Core runs from the new one.
 */
export function FolderBody() {
  const preferences = usePreferences();
  const saved = String(preferences.value("workstation.folder") ?? "");
  const chosen = saved === "" ? "~/Workstation" : saved;
  const [draft, setDraft] = useState(chosen);
  const [typed, setTyped] = useState(false);
  // Follows the saved folder until the owner types: the first value may be this browser's cache, not Core's.
  useEffect(() => {
    if (!typed) setDraft(chosen);
  }, [chosen, typed]);
  const [choosing, setChoosing] = useState(false);
  // Read again every few seconds: it notices the move once saved, and Core coming back after the restart.
  const about = useFetched<AboutInfo>("/api/about", 3000).value;
  const moving =
    about?.folder !== undefined &&
    about.nextFolder !== undefined &&
    about.folder !== about.nextFolder;
  useOnboardingStep({
    // Waits for the restart, unless the folder is typed again to go elsewhere.
    ready: draft.trim() !== "" && !(moving && draft.trim() === chosen),
    save: async () => {
      const next = draft.trim();
      if (next === chosen) return;
      await preferences.set(
        "workstation.folder",
        next === "~/Workstation" ? null : next,
      );
      // Stay: the restart notice shows once Core reports the new folder.
      return false;
    },
  });
  return (
    <>
      <Field
        label="Your folder"
        htmlFor="onboarding-folder"
        info="Create it anywhere; Workstation fills it on its next start. A folder you already use keeps its contents."
      >
        <div className="flex gap-2">
          <Input
            id="onboarding-folder"
            value={draft}
            spellCheck={false}
            onChange={(event) => {
              setTyped(true);
              setDraft(event.target.value);
            }}
            className="font-mono text-xs"
          />
          <IconButton
            variant="outline"
            label="Choose a folder"
            onClick={() => setChoosing(true)}
          >
            <FolderOpenIcon />
          </IconButton>
        </div>
        {about?.folder === undefined ? null : (
          <p className="text-xs text-muted-foreground">
            In use: <span className="font-mono">{about.folder}</span>
          </p>
        )}
      </Field>
      {moving ? (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-lg bg-muted px-4 py-3 text-sm"
        >
          <span>
            Restart Core to move to{" "}
            <span className="font-mono text-xs">{about?.nextFolder}</span>:
          </span>
          <code className="w-fit rounded bg-background px-2 py-1 text-xs select-all">
            workstation restart
          </code>
          <span className="text-xs text-muted-foreground">
            This page carries on by itself once it is back.
          </span>
        </div>
      ) : null}
      <FolderChooser
        open={choosing}
        start={about?.folder}
        onChoose={(paths) => {
          const path = paths[0];
          if (path !== undefined) {
            setTyped(true);
            setDraft(path);
          }
          setChoosing(false);
        }}
        onClose={() => setChoosing(false)}
      />
    </>
  );
}

/** What is offered up front besides Claude Code. The rest, such as an Anthropic API key, is in More options. */
const MAIN_SIGN_INS = [{ provider: "openai", name: "OpenAI" }];

/**
 * The installed Claude Code and subscription sign-ins in the column, and More options for the whole providers and models
 * page, which widens over the picture until it is closed. A first sign-in puts the newest models in the picker.
 */
export function ModelsBody({ state }: { state: ProviderState | undefined }) {
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string>();
  const all = state?.providers ?? [];
  const connected = all.some(
    (provider) => !provider.builtin && provider.connected !== undefined,
  );
  const onClaudeCode = useProgramOf(state?.model) !== undefined;
  useOnboardingStep({ ready: connected || onClaudeCode, wide: more });
  const run: Run = async (method, path, body) => {
    setError(undefined);
    const problem = await call(method, path, body);
    if (problem !== undefined) setError(problem);
    return problem === undefined;
  };
  if (more)
    return (
      <div className="flex min-h-[22rem] flex-1 animate-in flex-col gap-3 fade-in duration-500">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setMore(false)}
        >
          <ChevronLeftIcon />
          Fewer options
        </Button>
        <div className="min-h-0 flex-1">
          <ModelsPanel state={state} />
        </div>
      </div>
    );
  const main = MAIN_SIGN_INS.flatMap((item) => {
    const provider = all.find((candidate) => candidate.id === item.provider);
    // One that takes a key only is in More options.
    return provider?.methods.some(({ type }) => type === "oauth")
      ? [{ ...item, info: provider }]
      : [];
  });
  const signingIn = state?.login?.status === "running";
  return (
    <>
      <LoginDialog
        login={state?.login}
        provider={all.find((item) => item.id === state?.login?.provider)}
        run={run}
      />
      <ul
        aria-label="Sign in"
        className="flex animate-in flex-col gap-1 fade-in duration-500"
      >
        <ClaudeCodeRow on={onClaudeCode} model={state?.ofPrograms?.[0]} />
        {main.map(({ provider, name, info }) => (
          <li
            key={provider}
            className="flex min-h-12 items-center gap-3 rounded-lg bg-muted/50 px-3"
          >
            <ProviderLogo provider={provider} name={name} />
            <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
            {info.connected !== undefined ? (
              <CheckIcon
                aria-label="Connected"
                className="size-4 text-primary"
              />
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={signingIn}
                onClick={() =>
                  void run("POST", `/api/providers/${provider}/login`, {
                    method: "oauth",
                  })
                }
              >
                Sign in
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorLine>{error}</ErrorLine>
      {onClaudeCode ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setMore(true)}
        >
          More options
          <ChevronRightIcon />
        </Button>
      )}
    </>
  );
}

/** Has new conversations start on the Claude Code installed here, with the sign-in it has. */
function ClaudeCodeRow({
  on,
  model,
}: {
  on: boolean;
  /** The one of its models they start with. */
  model: string | undefined;
}) {
  const preferences = usePreferences();
  const { value: found } = useFetched<ClaudeCodeStatus>("/api/claude-code");
  return (
    <li className="flex min-h-12 items-center gap-3 rounded-lg bg-muted/50 px-3">
      <ProviderLogo provider="claude-code" name="Claude Code" />
      <span className="min-w-0 flex-1 truncate text-sm">
        Claude Code
        {found === undefined || (found.installed && found.signedIn) ? null : (
          <span className="block truncate text-xs text-muted-foreground">
            {found.installed
              ? "Run `claude` in a terminal to sign in"
              : "Not installed on this computer"}
          </span>
        )}
      </span>
      <Switch
        aria-label="Start new conversations on Claude Code"
        checked={on}
        disabled={!on && model === undefined}
        onCheckedChange={(next) =>
          void preferences.set(
            "models.defaultModel",
            next ? (model ?? null) : null,
          )
        }
      />
    </li>
  );
}

/** Folders used with other programs lately, to make projects of. None is on by itself: agents may change what is in one. */
export function ProjectsBody({
  used,
  projects,
}: {
  used: readonly UsedFolder[];
  projects: readonly Project[];
}) {
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [error, setError] = useState<string>();
  const made = (path: string) =>
    projects.some(({ folders }) => folders.includes(path));
  useOnboardingStep({
    ready: true,
    save: async () => {
      setError(undefined);
      for (const { path, name } of used) {
        if (!chosen.includes(path) || made(path)) continue;
        const problem = await workspaceApi.createProject({
          ...{ name, folders: [path], icon: "folder", color: "default" },
        });
        if (problem !== undefined) {
          setError(`${name}: ${problem}`);
          return false;
        }
        setChosen((before) => before.filter((one) => one !== path));
      }
    },
  });
  return (
    <>
      <ul aria-label="Folders" className="flex flex-col gap-1">
        {used.map(({ path, name }) => (
          <li
            key={path}
            className="flex min-h-12 items-center gap-3 rounded-lg bg-muted/50 px-3"
          >
            <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-sm">
              {name}
              <span className="block truncate font-mono text-xs text-muted-foreground">
                {path}
              </span>
            </span>
            <Switch
              aria-label={`Add ${name}`}
              checked={made(path) || chosen.includes(path)}
              disabled={made(path)}
              onCheckedChange={(on) =>
                setChosen((before) =>
                  on ? [...before, path] : before.filter((one) => one !== path),
                )
              }
            />
          </li>
        ))}
      </ul>
      <ErrorLine>{error}</ErrorLine>
    </>
  );
}

/** What agents call the owner. */
export function NameBody({ nickname }: { nickname: string | undefined }) {
  const [you, setYou] = useState(nickname ?? "");
  useOnboardingStep({
    ready: you.trim() !== "",
    save: async () => {
      if (you.trim() !== (nickname ?? ""))
        return (await workspaceApi.setNickname(you.trim())) === undefined
          ? undefined
          : false;
    },
  });
  return (
    <Field label="Your name" htmlFor="onboarding-name">
      <Input
        id="onboarding-name"
        value={you}
        maxLength={60}
        placeholder="Your first name"
        onChange={(event) => setYou(event.target.value)}
      />
    </Field>
  );
}

const NAMES = ["Athena", "Iris", "Ada", "Juno", "Friday"];

/** The coordinator's name and face. */
export function CoordinatorBody({
  profile,
}: {
  profile: CoordinatorProfile | undefined;
}) {
  const [name, setName] = useState(profile?.name ?? "Athena");
  useOnboardingStep({
    ready: name.trim() !== "",
    save: async () => {
      if (name.trim() !== profile?.name)
        return (await workspaceApi.updateCoordinator({
          name: name.trim(),
        })) === undefined
          ? undefined
          : false;
    },
  });
  if (profile === undefined) return null;
  return (
    <>
      <Field label="Their name" htmlFor="onboarding-coordinator">
        <Input
          id="onboarding-coordinator"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
        />
        <div className="flex flex-wrap gap-1.5">
          {NAMES.map((item) => (
            <Button
              key={item}
              type="button"
              size="xs"
              variant={item === name ? "default" : "secondary"}
              onClick={() => setName(item)}
            >
              {item}
            </Button>
          ))}
        </div>
      </Field>
      <Field label="Their face">
        <FacePicker
          value={profile.avatar}
          color={profile.color}
          onChange={(avatar) => void workspaceApi.updateCoordinator({ avatar })}
        />
      </Field>
    </>
  );
}

/** Light or dark, and Home's picture. */
export function LookBody() {
  const preferences = usePreferences();
  const home = useHome();
  // "Your own" is offered only once a picture was uploaded (Preferences › Appearance).
  const own = useOwnPicture();
  const mode =
    (preferences.value("appearance.theme") as string | undefined) ?? "system";
  return (
    <>
      <Field label="Light or dark">
        <Segmented
          label="Light or dark"
          className="self-start"
          value={mode === "light" || mode === "dark" ? mode : "system"}
          options={[
            { value: "system", label: "System" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          onChange={(next) => void preferences.set("appearance.theme", next)}
        />
      </Field>
      <Field label="Home's picture" info="Lit by the real sun and moon.">
        <Segmented
          label="Home's picture"
          className="self-start"
          value={home.scene}
          options={SCENES.filter(
            (scene) => scene.id !== "own" || own !== undefined,
          ).map((scene) => ({ value: scene.id, label: scene.title }))}
          onChange={setScene}
        />
      </Field>
    </>
  );
}
