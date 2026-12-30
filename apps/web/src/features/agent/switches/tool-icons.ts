// One icon per tool group, used wherever groups are listed (docs/develop/ui-conventions.md, canonical icons).

import {
  BotIcon,
  BoxesIcon,
  BracesIcon,
  ClockIcon,
  CompassIcon,
  FlaskConicalIcon,
  FolderOpenIcon,
  GlobeIcon,
  HammerIcon,
  HistoryIcon,
  HourglassIcon,
  ImageIcon,
  ListTreeIcon,
  type LucideIcon,
  MessageCircleQuestionIcon,
  PlugIcon,
  ScaleIcon,
  ShapesIcon,
  SquareTerminalIcon,
  UsersIcon,
  WebhookIcon,
  WrenchIcon,
} from "lucide-react";
import { SkillIcon } from "@/components/icons.ts";

const ICONS: Record<string, LucideIcon> = {
  files: FolderOpenIcon,
  commands: SquareTerminalIcon,
  wait: HourglassIcon,
  ask: MessageCircleQuestionIcon,
  agents: BotIcon,
  delegate: UsersIcon,
  codemode: BracesIcon,
  images: ImageIcon,
  artifacts: ShapesIcon,
  schedule: ClockIcon,
  hooks: WebhookIcon,
  abilities: CompassIcon,
  trace: ListTreeIcon,
  "other-programs": HistoryIcon,
  web: GlobeIcon,
  models: BoxesIcon,
  decisions: ScaleIcon,
  skills: SkillIcon,
  make: HammerIcon,
  stub: FlaskConicalIcon,
};

/** The icon of a tool group by its id; a wrench for groups without their own. */
export const toolGroupIcon = (id: string): LucideIcon =>
  ICONS[id] ?? (id.startsWith("mcp:") ? PlugIcon : WrenchIcon);
