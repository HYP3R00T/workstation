// The first time Workstation opens: your name, then who keeps the place running for you (their name, face and how
// they talk), then light or dark and the picture on Home. Every step changes the real setting at once, so the preview
// beside it is the app as it will be; all of it can be changed later in Preferences. Shown until it is finished or
// skipped, once per browser.
import type { CoordinatorProfile, PersonalStyle } from "@workstation/protocol";
import { Button, Input, ToggleGroup, ToggleGroupItem } from "@workstation/ui";
import { ArrowRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { workspaceApi } from "@/features/conversations/workspace.ts";
import { AVATAR_SEEDS, Avatar } from "@/features/coordinator/Avatar.tsx";
import { setHome, useHome } from "@/features/home/home.ts";
import { SCENES, Scene } from "@/features/home/Scene.tsx";
import {
  STYLE_OPTIONS,
  savePersonalization,
} from "@/features/personalization/PersonalizationPage.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { createStore } from "@/lib/store.ts";

const KEY = "workstation.welcomed";
const done = createStore<boolean>(localStorage.getItem(KEY) === "true");

export function finishWelcome(): void {
  localStorage.setItem(KEY, "true");
  done.set(true);
}

/**
 * Whether to show it: not yet finished here, and no nickname for you yet (someone who set things up never sees it).
 * Undefined while the workspace loads.
 */
export function useWelcomeDue(nickname: string | undefined | null): boolean {
  const finished = done.use();
  // Once it has begun it stays until finished, though its first step gives you a name.
  if (!finished && nickname !== null && (nickname ?? "").trim() === "")
    begun = true;
  return !finished && begun;
}
let begun = false;

const NAMES = ["Athena", "Iris", "Ada", "Juno", "Friday"];
const FACES = AVATAR_SEEDS.slice(0, 5);

export function Welcome({
  profile,
  nickname,
}: {
  profile: CoordinatorProfile | undefined;
  /** Your nickname from Personalization, which this asks for first. */
  nickname: string | undefined;
}) {
  const home = useHome();
  const preferences = usePreferences();
  const [step, setStep] = useState(0);
  const [you, setYou] = useState(nickname ?? "");
  const [name, setName] = useState(profile?.name ?? "Athena");
  const [style, setStyle] = useState<PersonalStyle>("default");
  const mode =
    (preferences.value("appearance.theme") as string | undefined) ?? "system";
  const steps = 3;
  const next = async () => {
    if (step === 0 && you.trim() !== (nickname ?? ""))
      await savePersonalization({ nickname: you.trim() });
    if (step === 1 && name.trim() !== "" && name.trim() !== profile?.name)
      await workspaceApi.updateCoordinator({ name: name.trim() });
    if (step === steps - 1) finishWelcome();
    else setStep(step + 1);
  };
  return (
    <div className="fixed inset-0 z-50 grid bg-background lg:grid-cols-[30rem_1fr]">
      <div className="flex min-h-0 flex-col gap-6 overflow-y-auto px-10 py-10">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {profile === undefined ? null : (
            <Avatar
              avatar={profile.avatar}
              color={profile.color}
              className="size-6"
            />
          )}
          Step {step + 1} of {steps}
          <span className="flex gap-1">
            {Array.from({ length: steps }, (_, index) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the steps are fixed
                key={index}
                className={
                  index <= step
                    ? "h-1 w-5 rounded-full bg-foreground/70"
                    : "h-1 w-5 rounded-full bg-foreground/15"
                }
              />
            ))}
          </span>
        </div>
        {step === 0 ? (
          <>
            <Heading
              title="Welcome home."
              line="This is where your projects, studios and agents live. First, what should they call you?"
            />
            <Field label="Your name">
              <Input
                autoFocus
                value={you}
                placeholder="Your first name"
                onChange={(event) => setYou(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void next();
                }}
              />
            </Field>
          </>
        ) : step === 1 ? (
          <>
            <Heading
              title={
                you.trim() === ""
                  ? "Meet your keeper."
                  : `Hello, ${you.trim()}.`
              }
              line="Someone keeps this place running while you work. Give them a name and a face. You can change all of it later."
            />
            <Field label="Their name">
              <Input
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.target.value)}
              />
              <div className="flex flex-wrap gap-1.5">
                {NAMES.map((item) => (
                  <Button
                    key={item}
                    size="xs"
                    variant="secondary"
                    onClick={() => setName(item)}
                  >
                    {item}
                  </Button>
                ))}
              </div>
            </Field>
            {profile === undefined ? null : (
              <>
                <Field label="Their face">
                  <div className="flex flex-wrap gap-2">
                    {FACES.map((avatar) => (
                      <button
                        type="button"
                        key={avatar}
                        aria-label={avatar}
                        aria-pressed={avatar === profile.avatar}
                        onClick={() =>
                          void workspaceApi.updateCoordinator({ avatar })
                        }
                        className={
                          avatar === profile.avatar
                            ? "rounded-xl p-1 ring-2 ring-primary"
                            : "rounded-xl p-1 ring-1 ring-border hover:ring-foreground/30"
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
                <Field label="How agents talk to you">
                  <ToggleGroup
                    variant="segmented"
                    aria-label="Style"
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
                  <p className="text-xs text-muted-foreground">
                    {
                      STYLE_OPTIONS.find((option) => option.value === style)
                        ?.line
                    }{" "}
                    For every agent; Personalization in Preferences has more.
                  </p>
                </Field>
              </>
            )}
          </>
        ) : (
          <>
            <Heading
              title="Make it yours."
              line="Light or dark, and the picture behind Home. It is lit by the real sun and moon."
            />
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
                {[
                  { value: "system", label: "Same as the system" },
                  { value: "light", label: "Light" },
                  { value: "dark", label: "Dark" },
                ].map((option) => (
                  <ToggleGroupItem key={option.value} value={option.value}>
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
            <Field label="Home's picture">
              <ToggleGroup
                variant="segmented"
                aria-label="Scene"
                value={[home.scene]}
                onValueChange={(next) => {
                  const scene = next[0];
                  if (scene !== undefined) setHome({ ...home, scene });
                }}
                className="self-start"
              >
                {SCENES.map((scene) => ({
                  value: scene.id,
                  label: scene.title,
                })).map((option) => (
                  <ToggleGroupItem key={option.value} value={option.value}>
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          </>
        )}
        <div className="mt-auto flex items-center gap-2 pt-6">
          {step === 0 ? (
            <Button variant="ghost" onClick={finishWelcome}>
              Skip
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <span className="flex-1" />
          <Button onClick={() => void next()}>
            {step === steps - 1 ? "Start" : "Continue"}
            <ArrowRightIcon />
          </Button>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-sidebar lg:block">
        <div className="absolute inset-0">
          <Scene scene={home.scene === "none" ? "city" : home.scene} />
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-background to-transparent" />
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3 text-center text-white drop-shadow">
            {profile === undefined ? null : (
              <Avatar
                avatar={profile.avatar}
                color={profile.color}
                className="size-16"
              />
            )}
            <span className="text-sm opacity-80">
              {name.trim() || "Athena"} is here whenever you need them
            </span>
            <span className="text-2xl font-semibold">
              What should we work on{you.trim() === "" ? "" : `, ${you.trim()}`}
              ?
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Heading({ title, line }: { title: string; line: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{line}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {children}
    </div>
  );
}
