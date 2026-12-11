import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { CheckCall, Decision } from "../src/check.js";
import plugin, { HOOK_TIMEOUT_MS, isUnattended, register } from "../src/index.js";

type Handler = (event: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;

function decision(verdict: Decision["decision"], extra: Partial<Decision> = {}): Decision {
  return { decision: verdict, reason_code: verdict === "allow" ? "ok" : "needs_approval", message: `${verdict} msg`, warnings: [], ...extra };
}

function mockApi(options: { trusted?: boolean; config?: unknown } = {}) {
  const hooks: Record<string, { handler: Handler; opts: unknown }> = {};
  const policies: Array<{ id: string; description: string; evaluate: Handler }> = [];
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
  const api: Record<string, unknown> = {
    id: "agentsentinel",
    config: options.config ?? {},
    logger,
    on: (name: string, handler: Handler, opts: unknown) => {
      hooks[name] = { handler, opts };
    },
  };
  if (options.trusted !== false) {
    api.registerTrustedToolPolicy = (policy: { id: string; description: string; evaluate: Handler }) => {
      policies.push(policy);
    };
  }
  return { api, hooks, policies, logger };
}

function setup(answer: Decision | Error, options: { trusted?: boolean; config?: unknown } = {}) {
  const calls: CheckCall[] = [];
  const check = vi.fn(async (call: CheckCall) => {
    calls.push(call);
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const usage = vi.fn(async () => undefined);
  const mock = mockApi(options);
  register(mock.api as never, { check, usage });
  return { ...mock, check, usage, calls };
}

describe("plugin entry", () => {
  it("matches the manifest id and the verbatim description", () => {
    const manifest = JSON.parse(readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));
    expect(plugin.id).toBe("agentsentinel");
    expect(manifest.id).toBe("agentsentinel");
    expect(plugin.description).toBe("Caps what your agent can spend and blocks destructive actions. Free, local, no account.");
    expect(manifest.description).toBe(plugin.description);
    expect(manifest.contracts.trustedToolPolicies).toEqual(["agentsentinel"]);
    expect(manifest.configSchema).toEqual({ type: "object", additionalProperties: false, properties: {} });
    expect(plugin.configSchema.safeParse?.(undefined)).toMatchObject({ success: true });
    expect(plugin.configSchema.safeParse?.({ x: 1 })).toMatchObject({ success: false });
    expect(typeof plugin.register).toBe("function");
  });

  it("registers a trusted tool policy and a before_tool_call hook with a 6 s budget", () => {
    const { hooks, policies } = setup(decision("allow"));
    expect(policies.map((p) => p.id)).toEqual(["agentsentinel"]);
    expect(policies[0]?.description).toBeTruthy();
    expect(hooks.before_tool_call?.opts).toMatchObject({ timeoutMs: HOOK_TIMEOUT_MS });
    expect(HOOK_TIMEOUT_MS).toBe(6000);
    // OpenClaw runs hooks highest priority first and keeps the first approval request, so ours
    // goes first: no other plugin's prompt can stand in for it.
    expect(hooks.before_tool_call?.opts).toMatchObject({ priority: Number.MAX_SAFE_INTEGER });
  });
});

describe("before_tool_call and the trusted policy", () => {
  it("a deny from the trusted policy blocks", async () => {
    const { policies, calls } = setup(decision("deny", { message: "Blocked: DROP TABLE (sql-drop)." }));
    const result = await policies[0]!.evaluate(
      { toolName: "exec", params: { command: "psql -c 'DROP TABLE users'" }, toolCallId: "t1" },
      { sessionId: "s1", trigger: "user" },
    );
    expect(result).toEqual({ block: true, blockReason: "Blocked: DROP TABLE (sql-drop)." });
    expect(calls[0]).toEqual({ tool: "exec", args: { command: "psql -c 'DROP TABLE users'" }, sessionId: "s1" });
  });

  it("an approve asks through OpenClaw's approval", async () => {
    const { policies } = setup(decision("approve"));
    const result = await policies[0]!.evaluate({ toolName: "exec", params: {}, toolCallId: "t1" }, {});
    expect(result).toMatchObject({ requireApproval: { title: "AgentSentinel", severity: "critical" } });
  });

  it("the ordinary hook does not check a call the trusted policy already checked", async () => {
    const { policies, hooks, check } = setup(decision("approve"));
    await policies[0]!.evaluate({ toolName: "exec", params: {}, toolCallId: "t1" }, {});
    const second = await hooks.before_tool_call!.handler({ toolName: "exec", params: {}, toolCallId: "t1" }, {});
    expect(second).toBeUndefined();
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("the ordinary hook checks when the trusted policy never ran (not registered or rejected)", async () => {
    const { hooks, check } = setup(decision("deny"));
    const result = await hooks.before_tool_call!.handler({ toolName: "exec", params: {}, toolCallId: "t9" }, {});
    expect(result).toMatchObject({ block: true });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("the ordinary hook checks a call without a toolCallId", async () => {
    const { policies, hooks, check } = setup(decision("deny"));
    await policies[0]!.evaluate({ toolName: "exec", params: {} }, {});
    await hooks.before_tool_call!.handler({ toolName: "exec", params: {} }, {});
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("without registerTrustedToolPolicy only the ordinary hook is used", async () => {
    const { hooks, policies, check } = setup(decision("deny"), { trusted: false });
    expect(policies).toEqual([]);
    expect(await hooks.before_tool_call!.handler({ toolName: "exec", params: {} }, {})).toMatchObject({ block: true });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it("an allow with warnings is no opinion and logs the warnings", async () => {
    const { policies, logger } = setup(decision("allow", { warnings: ["could not evaluate"] }));
    expect(await policies[0]!.evaluate({ toolName: "read", params: {} }, {})).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining("could not evaluate"));
  });

  it("an unexpected error falls back to the fail rule: exec blocks, read is allowed", async () => {
    const { policies } = setup(new Error("boom"));
    expect(await policies[0]!.evaluate({ toolName: "exec", params: { command: "ls" } }, {})).toMatchObject({ block: true });
    expect(await policies[0]!.evaluate({ toolName: "read", params: { path: "a" } }, {})).toBeUndefined();
  });

  it("uses the session key when there is no session id", async () => {
    const { policies, calls } = setup(decision("allow"));
    await policies[0]!.evaluate({ toolName: "read", params: {} }, { sessionKey: "agent:main:x" });
    expect(calls[0]?.sessionId).toBe("agent:main:x");
  });
});

describe("unattended runs (R58)", () => {
  it.each([
    [{ trigger: "cron" }, true],
    [{ trigger: "heartbeat" }, true],
    [{ trigger: "memory" }, true],
    [{ trigger: "user" }, false],
    [{}, false],
    [{ trigger: "" }, false],
  ])("ctx %j is unattended: %s", (ctx, expected) => {
    expect(isUnattended(ctx)).toBe(expected);
  });

  it("tells the check the run is unattended", async () => {
    const { policies, calls } = setup(decision("allow"));
    await policies[0]!.evaluate({ toolName: "exec", params: {} }, { trigger: "cron" });
    expect(calls[0]).toMatchObject({ attended: false });
  });

  it("an approve in an unattended run is blocked, never asked", async () => {
    const { policies } = setup(decision("approve", { rule_id: "deploy" }));
    const result = await policies[0]!.evaluate({ toolName: "exec", params: {} }, { trigger: "cron" });
    expect(result).toMatchObject({ block: true });
    expect((result as { blockReason: string }).blockReason).toMatch(/nobody is attending/);
    expect(result).not.toHaveProperty("requireApproval");
  });

  it("an approve in a user run asks", async () => {
    const { policies } = setup(decision("approve"));
    const result = await policies[0]!.evaluate({ toolName: "exec", params: {} }, { trigger: "user" });
    expect(result).toHaveProperty("requireApproval");
  });
});

describe("llm_output usage", () => {
  it("is not registered unless the user granted conversation access", () => {
    expect(setup(decision("allow")).hooks.llm_output).toBeUndefined();
    const denied = { plugins: { entries: { agentsentinel: { hooks: { allowConversationAccess: false } } } } };
    expect(setup(decision("allow"), { config: denied }).hooks.llm_output).toBeUndefined();
  });

  it("forwards model and usage when conversation access is granted", async () => {
    const config = { plugins: { entries: { agentsentinel: { hooks: { allowConversationAccess: true } } } } };
    const { hooks, usage } = setup(decision("allow"), { config });
    expect(hooks.llm_output).toBeDefined();
    await hooks.llm_output!.handler(
      { model: "claw-1", provider: "p", usage: { input: 10, output: 2, cacheRead: 5 }, assistantTexts: ["secret"], prompt: "secret" },
      {},
    );
    expect(usage).toHaveBeenCalledWith({ model: "claw-1", usage: { input: 10, output: 2, cacheRead: 5 } });
  });
});
