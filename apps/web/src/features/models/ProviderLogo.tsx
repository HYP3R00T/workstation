// A provider's logo, in one colour (the text's), so it fits every theme. The logos are LobeHub's AI brand icons
// (MIT). A provider with none, such as a local or custom one, shows its first letter in a small square.
import { cn } from "@workstation/ui";

const FILES = import.meta.glob<string>(
  "/node_modules/@lobehub/icons-static-svg/icons/*.svg",
  { query: "?url", import: "default", eager: true },
);

/** Provider id → its icon's name, where the two differ. A family of providers shares its maker's logo. */
const ICON: Record<string, string> = {
  "amazon-bedrock": "bedrock",
  "ant-ling": "ling",
  "cloudflare-ai-gateway": "cloudflare",
  "cloudflare-workers-ai": "cloudflare",
  "github-copilot": "githubcopilot",
  "google-vertex": "vertexai",
  "kimi-coding": "kimi",
  "minimax-cn": "minimax",
  moonshotai: "moonshot",
  "moonshotai-cn": "moonshot",
  "openai-codex": "codex",
  "opencode-go": "opencode",
  "vercel-ai-gateway": "vercel",
  xiaomi: "xiaomimimo",
  "zai-coding-cn": "zai",
};

function iconName(provider: string) {
  if (provider.startsWith("qwen")) return "qwen";
  if (provider.startsWith("xiaomi")) return "xiaomimimo";
  return ICON[provider] ?? provider;
}

/** The logo's file, or undefined when there is none. */
export function logoOf(provider: string) {
  return FILES[
    `/node_modules/@lobehub/icons-static-svg/icons/${iconName(provider)}.svg`
  ];
}

export function ProviderLogo({
  provider,
  name,
  className,
}: {
  /** The provider's id. */
  provider: string;
  /** Its name, for the first-letter fallback. */
  name: string;
  className?: string;
}) {
  const url = logoOf(provider);
  if (url === undefined)
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-foreground/10 text-[10px] leading-none font-semibold uppercase",
          className,
        )}
      >
        {name.trim().charAt(0)}
      </span>
    );
  return (
    <span
      aria-hidden
      className={cn("inline-block size-4 shrink-0 bg-current", className)}
      style={{
        maskImage: `url("${url}")`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
    />
  );
}
