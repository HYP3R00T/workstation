// One icon per tool group, used wherever groups are listed (ui-conventions.md, canonical icons).
import {
  AlarmClockIcon,
  BotIcon,
  BracesIcon,
  FlaskConicalIcon,
  FolderOpenIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  SearchIcon,
  SquareTerminalIcon,
  UsersIcon,
  WandSparklesIcon,
  WrenchIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  files: FolderOpenIcon,
  commands: SquareTerminalIcon,
  ask: MessageCircleQuestionIcon,
  agents: BotIcon,
  delegate: UsersIcon,
  reminders: AlarmClockIcon,
  "tool-search": SearchIcon,
  codemode: BracesIcon,
  skills: WandSparklesIcon,
  stub: FlaskConicalIcon,
};

/** The icon of a tool group by its id; a wrench for groups without their own. */
export const toolGroupIcon = (id: string): LucideIcon =>
  ICONS[id] ?? WrenchIcon;
