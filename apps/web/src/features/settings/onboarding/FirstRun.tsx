// The first-run walk, over the whole app until it is finished or skipped. Whether it is done is a setting of this
// computer's Core (`onboarding.done`), so a fresh machine folder asks again and every browser of a set-up one does
// not. Beside the steps, Workstation's mark and a greeting over its own photo.
import type {
  CoordinatorProfile,
  Project,
  ProviderState,
  UsedFolder,
} from "@workstation/protocol";
import { Onboarding } from "@workstation/ui";
import { Logo } from "@/components/Logo.tsx";
import { SAND_PICTURE } from "@/features/pages/home/Scene.tsx";
import { useFetched } from "@/lib/use-fetched.ts";
import { useMedia } from "@/state/core/media.ts";
import { usePreferences } from "@/state/settings/preferences.tsx";
import { onboardingSteps } from "./steps.tsx";

/** Whether to show it: Core's preferences have arrived and say it is not done. */
export function useFirstRunDue(loaded: boolean): boolean {
  const preferences = usePreferences();
  return loaded && preferences.value("onboarding.done") !== true;
}

const NONE: UsedFolder[] = [];

export function FirstRun({
  profile,
  nickname,
  providers,
  projects,
}: {
  profile: CoordinatorProfile | undefined;
  nickname: string | undefined;
  providers: ProviderState | undefined;
  projects: readonly Project[];
}) {
  const preferences = usePreferences();
  // Asked once, so that the steps hold still. A folder that starts programs is added under New project, which asks first.
  const used = useFetched<UsedFolder[]>("/api/used-folders").value ?? NONE;
  const dictates = useMedia()?.builtIn !== undefined;
  const finish = () => preferences.set("onboarding.done", true);
  return (
    <Onboarding
      steps={onboardingSteps({
        ...{ profile, nickname, providers, projects },
        dictates,
        used: used.filter(({ starts }) => starts !== true),
      })}
      onFinish={finish}
      onSkipAll={finish}
      aside={<Backdrop nickname={nickname} />}
    />
  );
}

/** "Good evening", by the clock here. */
function partOfDay(): string {
  const hour = new Date().getHours();
  return hour < 5
    ? "Good evening"
    : hour < 12
      ? "Good morning"
      : hour < 17
        ? "Good afternoon"
        : "Good evening";
}

/** Workstation's mark, a greeting by the hour and what setup is for, over its own photo darkened, so light text reads on it. */
function Backdrop({ nickname }: { nickname: string | undefined }) {
  const you = (nickname ?? "").trim();
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        <img
          src={SAND_PICTURE}
          alt=""
          className="absolute inset-0 size-full object-cover"
        />
        <div className="absolute inset-0 bg-black/45" />
      </div>
      <div className="relative grid h-full place-items-center p-12 text-white">
        <div className="flex max-w-md flex-col items-center gap-8 text-center">
          <Logo size={64} />
          <div className="flex flex-col gap-3">
            <h2 className="text-4xl font-semibold tracking-tight">
              {partOfDay()}
              {you === "" ? "." : `, ${you}.`}
            </h2>
            <p className="text-base leading-relaxed text-white/70">
              Let's set up your place: where your work lives, the models you
              use, and how it all looks.
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
