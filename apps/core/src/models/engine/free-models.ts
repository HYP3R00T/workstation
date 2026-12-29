// Which models cost nothing to use. Pi's catalog prices every model; a price of zero in and out is the signal, but a
// flat-fee plan (the Qwen and Xiaomi token plans) also lists zero while charging a subscription. So a model counts as
// free only when its provider is on this list of providers whose zero price means free use (sometimes rate limited).
// Check a new provider before adding it.
import { baseProvider } from "@workstation/protocol";

const FREE_PROVIDERS: ReadonlySet<string> = new Set([
  "ant-ling",
  "google",
  "nvidia",
  "opencode",
  "opencode-go",
  "openrouter",
  "radius",
  "vercel-ai-gateway",
  "zai",
]);

export function isFreeModel(
  providerId: string,
  model: { cost?: { input?: number; output?: number } },
): boolean {
  return (
    FREE_PROVIDERS.has(baseProvider(providerId)) &&
    model.cost?.input === 0 &&
    model.cost?.output === 0
  );
}
