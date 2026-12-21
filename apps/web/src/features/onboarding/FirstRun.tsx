// The first-run walk, over the whole app until it is finished or skipped. Whether it is done is a setting of this
// computer's Core (`onboarding.done`), so a fresh machine folder asks again and every browser of a set-up one does
// not. Beside the steps, Workstation's mark and a greeting over its own photo.
import type {
  CoordinatorProfile,
  PersonalStyle,
  ProviderState,
} from "@workstation/protocol";
import { Onboarding } from "@workstation/ui";
import { Logo } from "@/components/Logo.tsx";
import { SAND_PICTURE } from "@/features/home/Scene.tsx";
import { usePreferences } from "@/features/preferences/use-preferences.tsx";
import { onboardingSteps } from "./steps.tsx";

/** Whether to show it: Core's preferences have arrived and say it is not done. */
export function useFirstRunDue(loaded: boolean): boolean {
  const preferences = usePreferences();
  return loaded && preferences.value("onboarding.done") !== true;
}

export function FirstRun({
  profile,
  nickname,
  style,
  providers,
}: {
  profile: CoordinatorProfile | undefined;
  nickname: string | undefined;
  style: PersonalStyle | undefined;
  providers: ProviderState | undefined;
}) {
  const preferences = usePreferences();
  const finish = () => preferences.set("onboarding.done", true);
  return (
    <Onboarding
      steps={onboardingSteps({ profile, nickname, style, providers })}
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

/** Workstation's mark, a greeting by the hour and what setup is for, over its own photo out of focus and darkened, so light text reads on it. */
function Backdrop({ nickname }: { nickname: string | undefined }) {
  const you = (nickname ?? "").trim();
  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
        {/* A little larger than the panel, so the blurred edges stay outside it. */}
        <img
          src={SAND_PICTURE}
          alt=""
          className="absolute -inset-8 size-[calc(100%+4rem)] max-w-none object-cover blur-sm"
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
