import type { Project } from "@workstation/protocol";

/** Material's icon for each of the icons a project can wear. */
const ICONS: Record<string, string> = {
  folder: "folder-outline",
  code: "code-tags",
  terminal: "console",
  globe: "web",
  smartphone: "cellphone",
  server: "server",
  database: "database-outline",
  cpu: "chip",
  book: "book-open-outline",
  pen: "pen",
  palette: "palette-outline",
  camera: "camera-outline",
  film: "filmstrip",
  music: "music-note",
  mic: "microphone-outline",
  briefcase: "briefcase-outline",
  chart: "chart-bar",
  calculator: "calculator",
  flask: "flask-outline",
  graduation: "school-outline",
  heart: "heart-outline",
  home: "home-outline",
  plane: "airplane",
  rocket: "rocket-launch-outline",
  sparkles: "creation-outline",
  star: "star-outline",
  bot: "robot-outline",
  gamepad: "gamepad-variant-outline",
  cloud: "cloud-outline",
  shield: "shield-outline",
  wrench: "wrench-outline",
  package: "package-variant-closed",
  layers: "layers-outline",
  bug: "bug-outline",
  zap: "lightning-bolt-outline",
  lightbulb: "lightbulb-outline",
};

export type Drawn = { emoji: string } | { icon: string };

export const drawn = ({ icon }: Pick<Project, "icon">): Drawn =>
  icon.startsWith("emoji:")
    ? { emoji: icon.slice("emoji:".length) }
    : { icon: ICONS[icon] ?? "folder-outline" };
