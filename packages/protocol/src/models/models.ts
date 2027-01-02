// Providers, their sign-ins and their models, and the choices of the model picker.
import { z } from "zod";

/**
 * The provider an id stands for: another account at a provider is that provider with "~" and a number behind it
 * ("openai-codex~2").
 */
export const baseProvider = (id: string): string => id.split("~", 1)[0] ?? id;

/** A way to connect a provider, as Pi's provider layer offers it. */
export const AuthMethod = z.object({
  type: z.enum(["oauth", "api_key"]),
  /** Such as "Sign in with ChatGPT" or "OpenAI API key". */
  label: z.string(),
  /** True when the sign-in uses a paid subscription rather than metered API use. */
  subscription: z.boolean(),
});

export type AuthMethod = z.infer<typeof AuthMethod>;

/** What the page needs to know of a program that answers with models of its own, such as Claude Code. */
export const ProviderProgram = z.object({
  /** The least it thinks, where it cannot think less. */
  leastThinking: z.string().optional(),
  /** It may start helpers inside itself, which are no conversations here. */
  ownHelpers: z.boolean(),
});

export type ProviderProgram = z.infer<typeof ProviderProgram>;

/** A model provider Core knows. Credentials never leave Core; `connected` says only which kind is stored. */
export const ProviderInfo = z.object({
  id: z.string(),
  name: z.string(),
  methods: z.array(AuthMethod),
  connected: z.enum(["oauth", "api_key"]).optional(),
  models: z.number().int().nonnegative(),
  /** How many of those models draw pictures and how many make decisions; the rest chat. */
  imageModels: z.number().int().nonnegative(),
  decisionModels: z.number().int().nonnegative(),
  /** How many of those models cost nothing to use (see Core's free-models list). */
  freeModels: z.number().int().nonnegative(),
  /** A page where a person gets an API key for this provider, when Core knows one. */
  keyUrl: z.string().optional(),
  /** The built-in echo model, which needs no connection. */
  builtin: z.boolean(),
  /** Another program on this computer, such as Claude Code, which signs in and answers by itself. */
  program: ProviderProgram.optional(),
  /** Where its models are, for a provider the owner added. */
  address: z.string().optional(),
  /** The name of the studio that brought it. */
  studio: z.string().optional(),
  /** Added by the owner, at an own address or as another account, so it can be removed. */
  own: z.boolean().optional(),
  /** Its list of models can be read again on request. */
  rereads: z.boolean().optional(),
});

export type ProviderInfo = z.infer<typeof ProviderInfo>;

export const ModelRef = z.object({
  provider: z.string().min(1),
  modelId: z.string().min(1),
});

export type ModelRef = z.infer<typeof ModelRef>;

/** What a model does: answers in a conversation, draws a picture, or answers typed questions about data with odds. */
export const ModelKind = z.enum(["chat", "image", "decision"]);

export type ModelKind = z.infer<typeof ModelKind>;

/** `GET /api/providers/:id/models`. */
export const ModelInfo = z.object({
  id: z.string(),
  name: z.string(),
  kind: ModelKind,
  /** The provider to connect to use it, when the sign-in in use here does not reach it. */
  connectAt: z.string().optional(),
  reasoning: z.boolean(),
  contextWindow: z.number().optional(),
  images: z.boolean(),
  /** Costs nothing to use, though the provider may rate limit it. */
  free: z.boolean(),
});

export type ModelInfo = z.infer<typeof ModelInfo>;

/** `POST /api/providers`: models at an address of the owner's, which speaks OpenAI's chat API. */
export const AddProvider = z.object({
  name: z.string().trim().min(1).max(60),
  address: z
    .url({ protocol: /^https?$/, error: "Use an http or https address." })
    .refine((value) => {
      if (!URL.canParse(value)) return true;
      const { username, password } = new URL(value);
      return username === "" && password === "";
    }, "Give the key in its own field."),
  key: z.string().trim().min(1).max(20_000).optional(),
});

export type AddProvider = z.infer<typeof AddProvider>;

/** `POST /api/providers/:id/accounts`: one more account at a provider, signed in to on its own. */
export const AddAccount = z.object({ name: z.string().trim().min(1).max(60) });

export type AddAccount = z.infer<typeof AddAccount>;

/** What a model at an own address can do, as its server or the owner says. */
export const OwnModel = z.object({
  id: z.string(),
  name: z.string().optional(),
  contextWindow: z.number().int().min(1000).max(100_000_000).optional(),
  images: z.boolean().optional(),
  reasoning: z.boolean().optional(),
  /** Added by the owner, since the server does not list it. */
  byHand: z.boolean().optional(),
  /** The owner said what it can do. */
  set: z.boolean().optional(),
});

export type OwnModel = z.infer<typeof OwnModel>;

/** `PUT /api/providers/:id/models`: change a model at an own address, add one it does not list, or take one out. */
export const ModelAbilities = OwnModel.pick({
  contextWindow: true,
  images: true,
  reasoning: true,
}).extend({ removed: z.boolean().optional() });

export type ModelAbilities = z.infer<typeof ModelAbilities>;

export const OwnModelChange = ModelAbilities.extend({
  id: z.string().trim().min(1).max(200),
});

export type OwnModelChange = z.infer<typeof OwnModelChange>;

/** A question a sign-in asks. The answer goes to `POST /api/logins/:id/answer`; a `secret` answer is never shown back. */
export const LoginPrompt = z.object({
  id: z.string(),
  kind: z.enum(["text", "secret", "select", "manual_code"]),
  message: z.string(),
  placeholder: z.string().optional(),
  options: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

export type LoginPrompt = z.infer<typeof LoginPrompt>;

/** The one sign-in to a provider in progress, or how the last one ended. */
export const LoginState = z.object({
  id: z.string(),
  provider: z.string(),
  method: z.enum(["oauth", "api_key"]),
  status: z.enum(["running", "done", "failed", "cancelled"]),
  /** A page to open in the browser to sign in. */
  authUrl: z
    .object({ url: z.string(), instructions: z.string().optional() })
    .optional(),
  /** A code to type at a provider's page. */
  deviceCode: z
    .object({
      userCode: z.string(),
      verificationUri: z.string(),
      expiresAt: z.number().optional(),
    })
    .optional(),
  /** The latest progress or info line. */
  message: z.string().optional(),
  links: z
    .array(z.object({ url: z.string(), label: z.string().optional() }))
    .optional(),
  prompt: LoginPrompt.optional(),
  error: z.string().optional(),
});

export type LoginState = z.infer<typeof LoginState>;

/** `GET /api/providers`, and the `providers` event whenever it changes. */
/** A ChatGPT (Codex) sign-in's text verbosity, as the model picker's Answer length. */
export const AnswerLength = z.enum(["low", "medium", "high"]);

export type AnswerLength = z.infer<typeof AnswerLength>;

/** The model picker's provider controls a model really has: Fast (OpenAI and ChatGPT) and Answer length (ChatGPT). */
export const ModelControls = z.object({
  fast: z.boolean(),
  answerLength: z.boolean(),
  /** Whether it sees the pictures in a message. */
  images: z.boolean(),
});

export type ModelControls = z.infer<typeof ModelControls>;

export const ProviderState = z.object({
  providers: z.array(ProviderInfo),
  /** The model new conversations start with. Each conversation then keeps its own (`ConversationInfo.model`). */
  model: ModelRef,
  /** The built-in model, which needs no connection and is always in the model picker. */
  defaultModel: ModelRef,
  /** How hard new conversations' model thinks before answering, as Pi names it ("off", "low", "high", …). */
  thinkingLevel: z.string(),
  /** The thinking levels that model supports, least first; just "off" for a model that does not think. */
  thinkingLevels: z.array(z.string()),
  /** The Fast switch and the answer length new conversations start with (`PUT /api/model-options`). */
  fast: z.boolean().optional(),
  answerLength: AnswerLength.optional(),
  /** Which of those the model new conversations start with has. */
  controls: ModelControls.optional(),
  login: LoginState.optional(),
  /** The models of the other programs installed here, as provider/model: always to choose from, besides the owner's list. */
  ofPrograms: z.array(z.string()).optional(),
});

export type ProviderState = z.infer<typeof ProviderState>;

/** `PUT /api/model-options`: the Fast switch and the answer length new conversations start with; null clears one. */
export const ModelOptions = z.object({
  fast: z.boolean().nullable().optional(),
  answerLength: AnswerLength.nullable().optional(),
});

export type ModelOptions = z.infer<typeof ModelOptions>;

/**
 * `PUT /api/thinking`: the thinking level for new conversations, one of `ProviderState.thinkingLevels`; and
 * `PUT /api/conversations/:id/thinking`: one conversation's, one of its `thinkingLevels`.
 */
export const ThinkingChoice = z.object({ level: z.string().min(1).max(20) });

export type ThinkingChoice = z.infer<typeof ThinkingChoice>;

/** `POST /api/providers/:id/login`. */
export const StartLogin = z.object({ method: z.enum(["oauth", "api_key"]) });

export type StartLogin = z.infer<typeof StartLogin>;

/** `POST /api/logins/:id/answer`. */
export const LoginAnswer = z.object({
  promptId: z.string(),
  value: z.string().max(20_000),
});

export type LoginAnswer = z.infer<typeof LoginAnswer>;

/**
 * `POST /api/conversations`: a new conversation in a section, or on its own without one. Without a title it takes its
 * first message's.
 */
/** Models that do something other than chat: draw a picture, or answer typed questions about some data. */
export const ExtraModelKind = ModelKind.exclude(["chat"]);

export type ExtraModelKind = z.infer<typeof ExtraModelKind>;

/** `GET /api/extra-models/:kind`: the models of a kind the owner's accounts reach, and the one its tool uses. */
export const ExtraModels = z.object({
  models: z.array(
    z.object({ provider: z.string(), id: z.string(), name: z.string() }),
  ),
  /** As provider/model. */
  using: z.string().optional(),
  /** Why the tool has no model to use. */
  missing: z.string().optional(),
});

export type ExtraModels = z.infer<typeof ExtraModels>;

/** A Claude account agents can answer with. Its sign-in is Claude Code's. */
export const ClaudeCodeAccount = z.object({
  /** Empty for the one the owner's own `claude` has. */
  id: z.string(),
  signedIn: z.boolean(),
  /** What the owner calls it. */
  name: z.string().optional(),
  /** Its email: shown only when the owner asks for it. */
  account: z.string().optional(),
  plan: z.string().optional(),
  /** The command that signs in to it, while nobody is. */
  signIn: z.string().optional(),
});
export type ClaudeCodeAccount = z.infer<typeof ClaudeCodeAccount>;

/**
 * What an account is called wherever it shows: never by its email, which others may see on a shared screen. One without
 * a name goes by its place in the list.
 */
export function claudeAccountName(
  accounts: readonly Pick<ClaudeCodeAccount, "id" | "name">[],
  id: string,
): string {
  const at = accounts.findIndex((one) => one.id === id);
  return accounts[at]?.name ?? `Account ${at + 1}`;
}

/** `PUT /api/claude-code/account-name`: an empty name takes it away. */
export const NameClaudeAccount = z.object({
  id: z.string(),
  name: z.string().trim().max(60),
});

/**
 * `POST /api/claude-code/usage` asks Claude Code how much of this account's plan is used, which no model answers.
 * `DELETE /api/claude-code/accounts` signs out of it and takes it off the list.
 */
export const OneClaudeAccount = z.object({ id: z.string() });

/** The installed Claude Code, as Preferences shows it. Its sign-in is its own: Workstation only reads who is signed in. */
export const ClaudeCodeStatus = z.object({
  installed: z.boolean(),
  command: z.string().optional(),
  version: z.string().optional(),
  signedIn: z.boolean().optional(),
  account: z.string().optional(),
  /** The plan, or how it pays where there is none. */
  plan: z.string().optional(),
  method: z.string().optional(),
  /** The owner's own first. The fields above are those of the one in use. */
  accounts: z.array(ClaudeCodeAccount),
});
export type ClaudeCodeStatus = z.infer<typeof ClaudeCodeStatus>;

/** `GET /api/background-model`: the model Core uses for its own small jobs. */
export const BackgroundModel = z.object({
  /** As provider/model. */
  using: z.string().optional(),
  /** Why there is none. */
  missing: z.string().optional(),
});

export type BackgroundModel = z.infer<typeof BackgroundModel>;
