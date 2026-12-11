/** The local check's answer (`Decision.to_json()` in the Python core). */
export type Decision = {
  decision: "allow" | "deny" | "approve";
  reason_code: string;
  message: string;
  rule_id?: string | null;
  limit?: string | null;
  remaining?: string | null;
  next_step?: string | null;
  warnings: string[];
};

/**
 * The parts of OpenClaw's plugin API this plugin uses (types from the openclaw package's
 * `plugin-sdk`, version 2026.12.7). Declared here so the plugin has no runtime dependency.
 */
export type BeforeToolCallEvent = {
  toolName: string;
  params: Record<string, unknown>;
  toolCallId?: string;
  runId?: string;
};

export type ToolContext = {
  agentId?: string;
  sessionKey?: string;
  sessionId?: string;
  runId?: string;
  toolCallId?: string;
  /** Run origin, e.g. "user", "cron", "heartbeat", "memory". */
  trigger?: string;
};

export type BeforeToolCallResult = {
  block?: boolean;
  blockReason?: string;
  requireApproval?: {
    title: string;
    description: string;
    severity?: "info" | "warning" | "critical";
    timeoutMs?: number;
    timeoutReason?: string;
    allowedDecisions?: Array<"allow-once" | "allow-always" | "deny">;
  };
};

export type LlmOutputEvent = {
  model?: string;
  provider?: string;
  usage?: Record<string, unknown>;
};

export type PluginLogger = {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
};

type Handler<E, R> = (event: E, ctx: ToolContext) => R | void | Promise<R | void>;

export type PluginApi = {
  id?: string;
  rootDir?: string;
  config?: unknown;
  logger?: PluginLogger;
  on: (
    hook: string,
    handler: Handler<never, unknown>,
    opts?: { priority?: number; timeoutMs?: number },
  ) => void;
  registerTrustedToolPolicy?: (policy: {
    id: string;
    description: string;
    evaluate: Handler<BeforeToolCallEvent, BeforeToolCallResult>;
  }) => void;
  /** "full" at Gateway start; "cli-metadata" while OpenClaw only collects CLI commands. */
  registrationMode?: string;
  registerCli?: (
    registrar: (ctx: { program: CliCommand }) => void | Promise<void>,
    opts?: { descriptors?: CliDescriptor[] },
  ) => void;
};

/** The part of a Commander command a CLI registrar uses (OpenClaw passes its `program`). */
export type CliCommand = {
  command: (name: string) => CliCommand;
  description: (text: string) => CliCommand;
  option: (flags: string, description?: string) => CliCommand;
  argument: (name: string, description?: string) => CliCommand;
  action: (fn: (...args: never[]) => unknown) => CliCommand;
};

export type CliDescriptor = { name: string; description: string; hasSubcommands: boolean };

export type ConfigSchema = {
  safeParse: (value: unknown) => {
    success: boolean;
    data?: unknown;
    error?: { issues: Array<{ path: Array<string | number>; message: string }> };
  };
  jsonSchema: Record<string, unknown>;
};
