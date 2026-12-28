// A provider's logo, and a model's (its family's: Claude, Gemini, Llama…), in its brand colours where the maker has them; a logo that is one colour by design (Anthropic,
// OpenAI, xAI…) takes the text's colour so it stays visible in every theme. The logos are LobeHub's AI brand icons
// (MIT). A provider with none, such as a local or custom one, shows its first letter in a small square; a model of a
// family not known here shows its provider's logo.
import { baseProvider } from "@workstation/protocol";
import { cn } from "@workstation/ui";
import claudeCode from "./claude-code.svg?url";
import pi from "./pi.svg?url";

const FILES = import.meta.glob<string>(
  "/node_modules/@lobehub/icons-static-svg/icons/*.svg",
  { query: "?url", import: "default", eager: true },
);

/**
 * The two programs agents run on, each with its maker's own drawing, unchanged: Claude Code's from its page on
 * claude.com, pi's from the press kit on pi.dev. How they may be used is in docs/designs/claude-code.md.
 */
const PROGRAMS: Record<string, string> = { "claude-code": claudeCode, pi };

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
  "openai-decisions": "openai",
  "opencode-go": "opencode",
  "vercel-ai-gateway": "vercel",
  xiaomi: "xiaomimimo",
  "zai-coding-cn": "zai",
};

function iconName(id: string) {
  const provider = baseProvider(id);
  if (provider.startsWith("qwen")) return "qwen";
  if (provider.startsWith("xiaomi")) return "xiaomimimo";
  return ICON[provider] ?? provider;
}

const DIR = "/node_modules/@lobehub/icons-static-svg/icons";

/**
 * Model families, tried in order on the model's id, and their icons. The id may carry its maker in front, as an
 * aggregator's does ("anthropic/claude-…", "us.anthropic.claude-…"), so a pattern looks for its word anywhere.
 */
const FAMILIES: [RegExp, string][] = [
  [/claude/, "claude"],
  [/gemini/, "gemini"],
  [/gemma/, "gemma"],
  [/gpt|chatgpt|codex|(^|[/.])o[1-9](-|$)/, "openai"],
  [/deepseek/, "deepseek"],
  [/qwen|qwq/, "qwen"],
  [/llama/, "meta"],
  [/mistral|mixtral|codestral|devstral|magistral|ministral|pixtral/, "mistral"],
  [/grok/, "xai"],
  [/kimi/, "kimi"],
  [/glm/, "zai"],
  [/minimax|abab/, "minimax"],
  [/(^|[^a-z])phi-?\d/, "microsoft"],
  [/(^|[^a-z])nova-/, "nova"],
  [/(^|[^a-z])command/, "cohere"],
  [/nemotron/, "nvidia"],
  [/(^|[^a-z])(ling|ring)-/, "ling"],
  [/mimo/, "xiaomimimo"],
  [/sonar/, "perplexity"],
  [/ernie/, "wenxin"],
  [/(^|[^a-z])step-?\d/, "stepfun"],
  [/hunyuan/, "hunyuan"],
  [/doubao/, "doubao"],
  [/olmo/, "ai2"],
  [/granite/, "ibm"],
  [/jamba/, "ai21"],
  [/hermes/, "nousresearch"],
  [/(^|[^a-z])solar/, "upstage"],
  [/(^|[^a-z])lfm/, "liquid"],
];

function file(name: string) {
  const color = FILES[`${DIR}/${name}-color.svg`];
  if (color !== undefined) return { url: color, color: true };
  const mono = FILES[`${DIR}/${name}.svg`];
  return mono === undefined ? undefined : { url: mono, color: false };
}

/** The provider's logo file, the coloured one when there is one, or undefined when there is none. */
function logoOf(provider: string) {
  const program = PROGRAMS[provider];
  if (program !== undefined) return { url: program, color: true };
  return file(iconName(provider));
}

/** The model family's logo file, or undefined when the family is not known here. */
function modelLogoOf(modelId: string) {
  const id = modelId.toLowerCase();
  const family = FAMILIES.find(([pattern]) => pattern.test(id));
  return family === undefined ? undefined : file(family[1]);
}

export function ProviderLogo({
  provider,
  name,
  className,
}: {
  /** The provider's id, or a program's that agents run on. */
  provider: string;
  /** Its name, for the first-letter fallback. */
  name: string;
  className?: string;
}) {
  return <Logo logo={logoOf(provider)} letter={name} className={className} />;
}

/** A model's logo: its family's, or else its provider's. */
export function ModelLogo({
  provider,
  providerName,
  modelId,
  className,
}: {
  provider: string;
  /** The provider's name, for the first-letter fallback. */
  providerName: string;
  modelId: string;
  className?: string;
}) {
  return (
    <Logo
      logo={modelLogoOf(modelId) ?? logoOf(provider)}
      letter={providerName}
      className={className}
    />
  );
}

function Logo({
  logo,
  letter,
  className,
}: {
  logo: { url: string; color: boolean } | undefined;
  letter: string;
  className?: string;
}) {
  if (logo === undefined)
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-foreground/10 text-[10px] leading-none font-semibold uppercase",
          className,
        )}
      >
        {letter.trim().charAt(0)}
      </span>
    );
  if (logo.color)
    return (
      <img
        alt=""
        aria-hidden
        src={logo.url}
        className={cn("inline-block size-4 shrink-0 object-contain", className)}
      />
    );
  return (
    <span
      aria-hidden
      className={cn("inline-block size-4 shrink-0 bg-current", className)}
      style={{
        maskImage: `url("${logo.url}")`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
      }}
    />
  );
}
