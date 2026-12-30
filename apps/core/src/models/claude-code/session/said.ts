/** A line Claude Code prints. */
export type Said = {
  type: string;
  subtype?: string;
  parent_tool_use_id?: string | null;
  tool_use_id?: string;
  session_id?: string;
  event?: Record<string, unknown> & { type: string };
  message?: { content?: unknown };
  is_error?: boolean;
  result?: string;
  errors?: string[];
  num_turns?: number;
  task_id?: string;
  is_backgrounded?: boolean;
  task_type?: string;
  /** Set where a helper started it: it is the helper's to follow. */
  owned_by_subagent?: boolean;
  patch?: { is_backgrounded?: boolean };
  description?: string;
  summary?: string;
  status?: string;
  reason?: string;
  /** All servers it has, whether they answered yet or not. */
  mcp_servers?: { name: string }[];
  rate_limit_info?: Record<string, unknown>;
};

/** A part of a message that gives a step's result. */
export type Part = {
  type: string;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
};
