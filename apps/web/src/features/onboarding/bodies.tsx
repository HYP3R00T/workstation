// The bodies of the first-run steps (steps.tsx lists them). Each saves its own answers: a pick at once, typed text
// on Continue through useOnboardingStep, so the app behind is already as it will be.
import type {
  AboutInfo,
  CoordinatorProfile,
  PersonalStyle,
  ProviderState,
} from "@workstation/protocol";
import {
  Button,
  IconButton,
  InfoTip,
  Input,
  Label,
  ToggleGroup,
  ToggleGroupItem,
  useOnboardingStep,
} from "@workstation/ui";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderOpenIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { FolderChooser } from "@/components/FolderChooser.tsx";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { AVATAR_SEEDS, Avatar } from "@/features/coordinator/Avatar.tsx";
import { setHome, useHome } from "@/features/home/home.ts";
import { useOwnPicture } from "@/features/home/own-picture.ts";
import { SCENES } from "@/features/home/Scene.tsx";
import {
  LoginDialog,
  ModelsPanel,
  type Run,
} from "@/features/models/ModelsPanel.tsx";
import { ProviderLogo } from "@/features/models/ProviderLogo.tsx";
import {
  STYLE_OPTIONS,
  savePersonalization,
} from "@/features/personalization/PersonalizationPage.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { call } from "@/lib/api.ts";
import { useFetched } from "@/lib/use-fetched.ts";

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
            mise run restart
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

/** The sign-ins offered up front, by subscription: Claude, and ChatGPT shown as OpenAI. Everything else is in More options. */
const MAIN_SIGN_INS = [
  { provider: "anthropic", name: "Anthropic" },
  { provider: "openai-codex", name: "OpenAI" },
];

/**
 * Subscription sign-ins in the column, and More options for the whole providers and models page, which widens over
 * the picture until it is closed. A first Anthropic or OpenAI sign-in puts their newest models in the picker.
 */
export function ModelsBody({ state }: { state: ProviderState | undefined }) {
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string>();
  const all = state?.providers ?? [];
  const connected = all.some(
    (provider) => !provider.builtin && provider.connected !== undefined,
  );
  useOnboardingStep({ ready: connected, wide: more });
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
    return provider === undefined ? [] : [{ ...item, info: provider }];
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
        {main.map(({ provider, name, info }) => (
          <li
            key={provider}
            className="flex min-h-12 items-center gap-3 rounded-lg bg-muted/50 px-3"
          >
            <ProviderLogo
              provider={provider === "openai-codex" ? "openai" : provider}
              name={name}
            />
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
      {error === undefined ? null : (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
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
        return (await savePersonalization({ nickname: you.trim() })) ===
          undefined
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
const FACES = AVATAR_SEEDS.slice(0, 6);

/** The coordinator's name, face, and how every agent talks to the owner. */
export function CoordinatorBody({
  profile,
  style: savedStyle,
}: {
  profile: CoordinatorProfile | undefined;
  style: PersonalStyle | undefined;
}) {
  const [name, setName] = useState(profile?.name ?? "Athena");
  const [style, setStyle] = useState<PersonalStyle>(savedStyle ?? "default");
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
        <div className="flex flex-wrap gap-2">
          {FACES.map((avatar) => (
            <button
              type="button"
              key={avatar}
              aria-label={avatar}
              aria-pressed={avatar === profile.avatar}
              onClick={() => void workspaceApi.updateCoordinator({ avatar })}
              className={
                avatar === profile.avatar
                  ? "rounded-xl p-1 ring-2 ring-primary"
                  : "rounded-xl p-1 hover:bg-muted"
              }
            >
              <Avatar
                avatar={avatar}
                color={profile.color}
                className="size-10"
              />
            </button>
          ))}
        </div>
      </Field>
      <Field
        label="How agents talk to you"
        info={`${STYLE_OPTIONS.find((option) => option.value === style)?.line ?? ""} For every agent; Preferences › Personalization has more.`}
      >
        <ToggleGroup
          variant="segmented"
          aria-label="How agents talk to you"
          value={[style]}
          onValueChange={(next) => {
            const picked = next[0];
            if (picked === undefined) return;
            setStyle(picked);
            void savePersonalization({ style: picked });
          }}
          className="self-start"
        >
          {STYLE_OPTIONS.map((option) => (
            <ToggleGroupItem key={option.value} value={option.value}>
              {option.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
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
        <ToggleGroup
          variant="segmented"
          aria-label="Light or dark"
          value={[mode === "light" || mode === "dark" ? mode : "system"]}
          onValueChange={(values) => {
            const next = values[0];
            if (next !== undefined)
              void preferences.set("appearance.theme", next);
          }}
          className="self-start"
        >
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="light">Light</ToggleGroupItem>
          <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
        </ToggleGroup>
      </Field>
      <Field label="Home's picture" info="Lit by the real sun and moon.">
        <ToggleGroup
          variant="segmented"
          aria-label="Home's picture"
          value={[home.scene]}
          onValueChange={(next) => {
            const scene = next[0];
            if (scene !== undefined) setHome({ ...home, scene });
          }}
          className="self-start"
        >
          {SCENES.filter(
            (scene) => scene.id !== "own" || own !== undefined,
          ).map((scene) => (
            <ToggleGroupItem key={scene.id} value={scene.id}>
              {scene.title}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
    </>
  );
}
