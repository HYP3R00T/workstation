// The first-run questions, in order: the one list to change to add, remove or reorder a step. Each entry is data for
// the generic Onboarding walk in @workstation/ui; its body is a component in bodies.tsx that saves its own answers.
// The folder comes first, because everything after it is saved in that folder.
import type {
  CoordinatorProfile,
  PersonalStyle,
  ProviderState,
} from "@workstation/protocol";
import type { OnboardingStep } from "@workstation/ui";
import {
  CoordinatorBody,
  FolderBody,
  LookBody,
  ModelsBody,
  NameBody,
} from "./bodies.tsx";

/** What the steps read from the app. */
type OnboardingContext = {
  profile: CoordinatorProfile | undefined;
  nickname: string | undefined;
  style: PersonalStyle | undefined;
  providers: ProviderState | undefined;
};

export function onboardingSteps(context: OnboardingContext): OnboardingStep[] {
  const you = (context.nickname ?? "").trim();
  return [
    {
      id: "folder",
      label: "Your folder",
      title: "Welcome home.",
      line: "First, where should your things live?",
      info: "Your folder holds the coordinator's memory, projects, outputs, settings and conversations. Keep it anywhere and track it with git. Sign-ins and secrets stay on this computer, outside it.",
      body: <FolderBody />,
    },
    {
      id: "models",
      label: "A model",
      title: "Connect a model.",
      line: "Use your Claude Code, or sign in to a provider.",
      info: "Claude Code keeps its own sign-in, which Workstation never sees. Each computer signs in on its own; sign-ins never leave it. Change this any time in the status bar or Preferences.",
      optional: true,
      body: <ModelsBody state={context.providers} />,
    },
    {
      id: "name",
      label: "Your name",
      title: "What should we call you?",
      body: <NameBody nickname={context.nickname} />,
    },
    {
      id: "coordinator",
      label: "Your coordinator",
      title: you === "" ? "Meet your coordinator." : `Hello, ${you}.`,
      line: "They keep this place running while you work.",
      info: "The coordinator remembers, routes work to agents and answers for them. Rename them any time in Preferences.",
      when: context.profile !== undefined,
      body: <CoordinatorBody profile={context.profile} style={context.style} />,
    },
    {
      id: "look",
      label: "The look",
      title: "Make it yours.",
      line: "Light or dark, and the picture behind Home.",
      body: <LookBody />,
    },
  ];
}
