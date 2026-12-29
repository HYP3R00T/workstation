// Where a person gets an API key for each provider. Pi's catalog carries no such page, so this list is kept by hand
// and can go stale: a provider missing here simply shows no link. Add a provider only after opening its page.
export const KEY_PAGES: Readonly<Record<string, string>> = {
  anthropic: "https://platform.claude.com/keys/api-keys",
  openai: "https://platform.openai.com/api-keys",
  "openai-decisions": "https://platform.openai.com/api-keys",
  google: "https://aistudio.google.com/apikey",
  openrouter: "https://openrouter.ai/settings/keys",
  groq: "https://console.groq.com/keys",
  mistral: "https://console.mistral.ai/api-keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  xai: "https://console.x.ai",
  cerebras: "https://cloud.cerebras.ai",
  together: "https://api.together.ai/settings/api-keys",
  fireworks: "https://app.fireworks.ai/account/api-keys",
  huggingface: "https://huggingface.co/settings/tokens",
  nvidia: "https://build.nvidia.com/settings/api-keys",
  baseten: "https://app.baseten.co/settings/api_keys",
  moonshotai: "https://platform.kimi.ai/console/api-keys",
  "moonshotai-cn": "https://platform.kimi.com/console/api-keys",
  minimax: "https://platform.minimax.io/",
  "minimax-cn": "https://platform.minimax.cn/",
  zai: "https://z.ai/manage-apikey/apikey-list",
  "zai-coding-cn": "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
  opencode: "https://opencode.ai/console/login",
  "opencode-go": "https://opencode.ai/console/login",
  "vercel-ai-gateway": "https://vercel.com/ai-gateway",
  "cloudflare-ai-gateway": "https://dash.cloudflare.com/profile/api-tokens",
  "cloudflare-workers-ai": "https://dash.cloudflare.com/profile/api-tokens",
  "kimi-coding": "https://www.kimi.com/code",
  xiaomi: "https://mimo.mi.com/platform/",
  azure: "https://portal.azure.com",
};

/** Providers with an API-key sign-in and no page we have confirmed. Leave them without a link rather than guess one. */
export const WITHOUT_KEY_PAGE: readonly string[] = [
  "ant-ling",
  "meta",
  "radius",
  "typesafe",
  "github-copilot",
  "qwen-token-plan",
  "qwen-token-plan-cn",
  "qwen-token-plan-individual",
  "qwen-token-plan-individual-cn",
  "xiaomi-token-plan-ams",
  "xiaomi-token-plan-cn",
  "xiaomi-token-plan-sgp",
];

export function keyPageOf(providerId: string): string | undefined {
  return KEY_PAGES[providerId];
}
