// The first-run questions, in order: the one list to change to add, remove or reorder a step. Each entry is data for
// the generic Onboarding walk in @workstation/ui; its body is a component in bodies.tsx that saves its own answers.
// The folder comes first, because everything after it is saved in that folder.
import type {
  CoordinatorProfile,
  Project,
  ProviderState,
  UsedFolder,
} from "@workstation/protocol";
import type { OnboardingStep } from "@workstation/ui";
import {
  CoordinatorBody,
  FolderBody,
  LookBody,
  ModelsBody,
  NameBody,
  ProjectsBody,
} from "./bodies.tsx";
import { DictationBody } from "./DictationBody.tsx";

/** What the steps read from the app. */
type OnboardingContext = {
  profile: CoordinatorProfile | undefined;
  nickname: string | undefined;
  providers: ProviderState | undefined;
  projects: readonly Project[];
  /** Dictation runs on this kind of computer. */
  dictates: boolean;
  /** Where they lately worked with other programs. */
  used: readonly UsedFolder[];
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
      info: "Claude Code keeps its own sign-in, which Workstation never sees. Each computer signs in on its own; sign-ins never leave it. Change this any time in the model menu or Preferences.",
      optional: true,
      body: <ModelsBody state={context.providers} />,
    },
    {
      id: "projects",
      label: "Your projects",
      title: "Bring your projects.",
      line: "You lately worked in these folders with other programs.",
      info: "Agents can change what is in a project's folder. Nothing is moved or copied, and you can add or remove projects any time.",
      optional: true,
      when: context.used.length > 0,
      body: <ProjectsBody used={context.used} projects={context.projects} />,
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
      info: "The coordinator remembers, routes work to agents and answers for them. Rename them any time in Preferences, and ask them to change how they talk to you.",
      when: context.profile !== undefined,
      body: <CoordinatorBody profile={context.profile} />,
    },
    {
      id: "dictation",
      label: "Dictation",
      title: "Speak instead of typing?",
      line: "A microphone in every message box writes down what you say.",
      info: "English only. The speech model, Parakeet by NVIDIA, comes from huggingface.co once and runs on this computer, so what you say stays here. Nothing is sent until you send it. Switch it on or off, or delete the model, any time in Preferences, Models & providers.",
      optional: true,
      when: context.dictates,
      body: <DictationBody />,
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
