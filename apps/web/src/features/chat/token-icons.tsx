// How tokens look: one accent tint for every kind, with the icon saying which kind it is. The same classes style a token in
// the message box (built as DOM, token-input.ts) and in a sent message (built as React, mentions.tsx).
import {
  FileIcon,
  FolderIcon,
  LinkIcon,
  type LucideIcon,
  UserRoundIcon,
} from "lucide-react";
import { createElement, type SVGProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SkillIcon } from "@/components/icons.ts";

/** The GitHub mark (from Simple Icons, CC0). */
export function GitHubIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

type IconComponent = LucideIcon | typeof GitHubIcon;

/** Icons by the key a token names (`TokenMatch.icon`). An unknown key falls back to the link icon. */
export const TOKEN_ICONS: Record<string, IconComponent> = {
  skill: SkillIcon,
  agent: UserRoundIcon,
  file: FileIcon,
  folder: FolderIcon,
  link: LinkIcon,
  github: GitHubIcon,
};

export function tokenIcon(key: string): IconComponent {
  return TOKEN_ICONS[key] ?? LinkIcon;
}

/** A chip: tint, real padding and margin around it, so neighbouring words and tokens keep a clear gap. */
export const TOKEN_CLASS =
  "mx-[0.15em] whitespace-nowrap rounded-[0.4em] bg-foreground/10 px-[0.3em] text-foreground box-decoration-clone";
/** The icon in front of a token's label, with room before the label. */
export const TOKEN_ICON_CLASS =
  "mr-[0.3em] inline-block size-[0.95em] shrink-0 align-[-0.12em] text-muted-foreground [&>svg]:size-full";

const markup = new Map<string, string>();

/** The icon as an `<svg>` string, for building the message box as DOM. */
export function iconMarkup(key: string): string {
  let html = markup.get(key);
  if (html === undefined) {
    html = renderToStaticMarkup(
      createElement(tokenIcon(key), { "aria-hidden": true }),
    );
    markup.set(key, html);
  }
  return html;
}
