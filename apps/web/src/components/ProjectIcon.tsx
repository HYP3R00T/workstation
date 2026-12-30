// A project's icon in its colour. Colours are accents shaded to suit the theme on screen, like the accent picker's.

import type {
  ProjectIcon as IconId,
  ProjectIconName,
} from "@workstation/protocol";
import { ProjectColor } from "@workstation/protocol";
import { withAccent } from "@workstation/protocol/themes";
import { cn } from "@workstation/ui";
import {
  BookIcon,
  BotIcon,
  BriefcaseIcon,
  BugIcon,
  CalculatorIcon,
  CameraIcon,
  ChartColumnIcon,
  CloudIcon,
  CodeIcon,
  CpuIcon,
  DatabaseIcon,
  FilmIcon,
  FlaskConicalIcon,
  FolderIcon,
  Gamepad2Icon,
  GlobeIcon,
  GraduationCapIcon,
  HeartIcon,
  HouseIcon,
  LayersIcon,
  LightbulbIcon,
  type LucideIcon,
  MicIcon,
  MusicIcon,
  PackageIcon,
  PaletteIcon,
  PenLineIcon,
  PlaneIcon,
  RocketIcon,
  ServerIcon,
  ShieldIcon,
  SmartphoneIcon,
  SparklesIcon,
  StarIcon,
  TerminalIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { activeTheme, onThemeChange } from "@/lib/theme.ts";
import { projectLogos } from "@/state/workspace/project-logos.ts";

export const ICONS: Record<ProjectIconName, LucideIcon> = {
  folder: FolderIcon,
  code: CodeIcon,
  terminal: TerminalIcon,
  globe: GlobeIcon,
  smartphone: SmartphoneIcon,
  server: ServerIcon,
  database: DatabaseIcon,
  cpu: CpuIcon,
  book: BookIcon,
  pen: PenLineIcon,
  palette: PaletteIcon,
  camera: CameraIcon,
  film: FilmIcon,
  music: MusicIcon,
  mic: MicIcon,
  briefcase: BriefcaseIcon,
  chart: ChartColumnIcon,
  calculator: CalculatorIcon,
  flask: FlaskConicalIcon,
  graduation: GraduationCapIcon,
  heart: HeartIcon,
  home: HouseIcon,
  plane: PlaneIcon,
  rocket: RocketIcon,
  sparkles: SparklesIcon,
  star: StarIcon,
  bot: BotIcon,
  gamepad: Gamepad2Icon,
  cloud: CloudIcon,
  shield: ShieldIcon,
  wrench: WrenchIcon,
  package: PackageIcon,
  layers: LayersIcon,
  bug: BugIcon,
  zap: ZapIcon,
  lightbulb: LightbulbIcon,
};

export const COLORS = ProjectColor.options;

// Counts theme changes, so components re-read the theme when it changes.
let themeVersion = 0;
onThemeChange(() => {
  themeVersion += 1;
});

/** The theme on screen, re-read when it changes. */
function useTheme() {
  useSyncExternalStore(onThemeChange, () => themeVersion);
  return activeTheme();
}

/** A project colour on the theme on screen; undefined for "default", which keeps the text colour. */
export function useProjectColor(color: ProjectColor): string | undefined {
  const theme = useTheme();
  return color === "default"
    ? undefined
    : withAccent(theme, color).palette.accent;
}

export function ProjectIcon({
  icon,
  color,
  project,
  className,
}: {
  icon: IconId;
  color: ProjectColor;
  /** The project's id: its own logo stands in for the plain folder, until an icon or a colour is chosen. */
  project?: string | undefined;
  className?: string;
}) {
  const shade = useProjectColor(color);
  const logos = projectLogos.use();
  const [broken, setBroken] = useState<string>();
  const logo =
    project !== undefined && icon === "folder" && color === "default"
      ? logos[project]
      : undefined;
  if (logo !== undefined && logo !== broken)
    return (
      <img
        src={logo}
        alt=""
        draggable={false}
        onError={() => setBroken(logo)}
        className={cn(
          "size-4 shrink-0 rounded-[3px] object-contain",
          className,
        )}
      />
    );
  if (icon.startsWith("emoji:"))
    return (
      <span
        aria-hidden
        className={cn(
          "grid size-4 shrink-0 place-items-center text-[14px] leading-none",
          className,
        )}
      >
        {icon.slice("emoji:".length)}
      </span>
    );
  const Icon = ICONS[icon as ProjectIconName] ?? FolderIcon;
  return (
    <Icon
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        shade === undefined && "text-muted-foreground",
        className,
      )}
      style={shade === undefined ? undefined : { color: shade }}
    />
  );
}
