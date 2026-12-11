/**
 * AgentSentinel for OpenClaw: every tool call goes through the local check before it runs.
 *
 * The check runs as a trusted tool policy (ahead of ordinary plugin hooks; the id is declared in
 * `contracts.trustedToolPolicies`). An ordinary `before_tool_call` hook is registered too, for a
 * host that has no trusted policies or rejected the registration (OpenClaw does that silently
 * when the plugin is not explicitly enabled); it skips a call the trusted policy already checked.
 *
 * deny    -> { block: true, blockReason }
 * approve -> { requireApproval } (OpenClaw asks in the chat or app that started the run); in a run
 *            no person started (`ctx.trigger` other than "user") it is blocked instead
 * allow   -> no opinion
 */
import { type CheckCall, type Decision, recordUsage, runCheck } from "./check.js";
import { COMMAND, COMMAND_DESCRIPTION, registerCommands } from "./cli.js";
import { definePluginEntry } from "./entry.js";
import { failDecision } from "./fail.js";
import type { BeforeToolCallEvent, BeforeToolCallResult, LlmOutputEvent, PluginApi, ToolContext } from "./types.js";

export const PLUGIN_ID = "agentsentinel";
export const DESCRIPTION = "Caps what your agent can spend and blocks destructive actions. Free, local, no account.";
/** Above the 5 s spawn timeout, so the plugin's own failure rule answers before OpenClaw's. */
export const HOOK_TIMEOUT_MS = 6000;
/**
 * OpenClaw runs `before_tool_call` hooks highest priority first and keeps the first approval
 * request it gets, so the check goes first: no other plugin's prompt can stand in for ours.
 * OpenClaw sorts by subtraction, so the largest safe integer, not Infinity.
 */
export const HOOK_PRIORITY = Number.MAX_SAFE_INTEGER;
const APPROVAL_TIMEOUT_MS = 300_000;
const MAX_DESCRIPTION = 500; // OpenClaw rejects an approval description over 512 characters
const MAX_REMEMBERED = 1024;

export type Deps = {
  check: (call: CheckCall) => Promise<Decision>;
  usage: (event: { model?: unknown; usage?: unknown }) => Promise<void>;
};

/** True for runs no person started: OpenClaw cannot ask anyone there. */
export function isUnattended(ctx: ToolContext | undefined): boolean {
  const trigger = typeof ctx?.trigger === "string" ? ctx.trigger.trim() : "";
  return trigger !== "" && trigger !== "user";
}

function visibleReason(decision: Decision): string {
  return decision.next_step ? `${decision.message} ${decision.next_step}` : decision.message;
}

function cap(text: string): string {
  return text.length <= MAX_DESCRIPTION ? text : `${text.slice(0, MAX_DESCRIPTION - 1)}…`;
}

/** OpenClaw's answer for a verdict. Only an `allow` is "no opinion"; nothing is ever auto-approved. */
export function toHookResult(
  decision: Decision,
  options: { unattended?: boolean; tool?: string } = {},
): BeforeToolCallResult | undefined {
  if (decision.decision === "allow") return undefined;
  if (decision.decision === "approve" && !options.unattended) {
    return {
      requireApproval: {
        title: "AgentSentinel",
        description: cap(visibleReason(decision)),
        severity: "critical",
        timeoutMs: APPROVAL_TIMEOUT_MS,
        timeoutReason: "AgentSentinel: nobody approved this action in time, so it was blocked.",
        allowedDecisions: ["allow-once", "deny"],
      },
    };
  }
  if (decision.decision === "approve") {
    const rule = decision.rule_id ? ` (${decision.rule_id})` : "";
    return {
      block: true,
      blockReason: `Blocked: ${options.tool || "this action"} needs approval${rule} but nobody is attending.`,
    };
  }
  return { block: true, blockReason: visibleReason(decision) };
}

function allowsConversationAccess(config: unknown): boolean {
  const entry = (config as { plugins?: { entries?: Record<string, { hooks?: { allowConversationAccess?: unknown } }> } })
    ?.plugins?.entries?.[PLUGIN_ID];
  return entry?.hooks?.allowConversationAccess === true;
}

export function register(api: PluginApi, deps: Deps = { check: (call) => runCheck(call), usage: (ev) => recordUsage(ev) }): void {
  if (typeof api.registerCli === "function") {
    api.registerCli(({ program }) => registerCommands(program), {
      descriptors: [{ name: COMMAND, description: COMMAND_DESCRIPTION, hasSubcommands: true }],
    });
  }
  if (api.registrationMode === "cli-metadata") return; // OpenClaw only wants the commands now

  const warn = (text: string) => {
    try {
      api.logger?.warn?.(`AgentSentinel: ${text}`);
    } catch {
      // logging never changes a verdict
    }
  };

  async function decide(event: BeforeToolCallEvent, ctx: ToolContext): Promise<BeforeToolCallResult | undefined> {
    const tool = typeof event?.toolName === "string" ? event.toolName : "";
    const params: unknown = event?.params;
    const unattended = isUnattended(ctx);
    const sessionId = ctx?.sessionId || ctx?.sessionKey;
    let decision: Decision | undefined;
    try {
      decision = await deps.check({
        tool,
        args: params,
        ...(sessionId ? { sessionId } : {}),
        ...(unattended ? { attended: false } : {}),
      });
      for (const text of decision.warnings) warn(text);
      return toHookResult(decision, { unattended, tool });
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (decision) {
        // A failure after a verdict never widens it: allow stays allow, anything else blocks.
        return decision.decision === "allow" ? undefined : { block: true, blockReason: visibleReason(decision) };
      }
      const failed = failDecision(tool, params, `plugin error: ${why}`);
      for (const text of failed.warnings) warn(text);
      return toHookResult(failed, { unattended, tool });
    }
  }

  // toolCallIds the trusted policy has checked, so the ordinary hook does not check them again.
  const checked = new Set<string>();
  const callId = (event: BeforeToolCallEvent, ctx: ToolContext) => {
    const id = event?.toolCallId ?? ctx?.toolCallId;
    return typeof id === "string" && id ? id : undefined;
  };

  if (typeof api.registerTrustedToolPolicy === "function") {
    api.registerTrustedToolPolicy({
      id: PLUGIN_ID,
      description: "AgentSentinel local rules: spend cap, dollar ceilings and destructive-action blocks.",
      evaluate: (event, ctx) => {
        const id = callId(event, ctx);
        if (id) {
          checked.add(id);
          if (checked.size > MAX_REMEMBERED) checked.delete(checked.values().next().value as string);
        }
        return decide(event, ctx);
      },
    });
  }

  api.on(
    "before_tool_call",
    ((event: BeforeToolCallEvent, ctx: ToolContext) => {
      const id = callId(event, ctx);
      if (id && checked.delete(id)) return undefined;
      return decide(event, ctx);
    }) as never,
    { priority: HOOK_PRIORITY, timeoutMs: HOOK_TIMEOUT_MS },
  );

  // Token usage reaches a non-bundled plugin only with the user's conversation-access grant;
  // without it OpenClaw refuses the hook, so it is registered only when granted.
  if (allowsConversationAccess(api.config)) {
    api.on(
      "llm_output",
      ((event: LlmOutputEvent) => {
        try {
          void deps.usage({ model: event?.model, usage: event?.usage }).catch(() => undefined);
        } catch {
          // usage never affects the run
        }
      }) as never,
    );
  }
}

export default definePluginEntry({
  id: PLUGIN_ID,
  name: "AgentSentinel",
  description: DESCRIPTION,
  register: (api) => register(api),
});
