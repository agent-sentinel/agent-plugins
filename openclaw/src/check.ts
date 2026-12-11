/**
 * Runs the bundled local check: `libexec/agentsentinel check --harness openclaw`.
 *
 * The launcher is a POSIX sh script (its own watchdog answers within 4 s). It is started with
 * an argument list, never a shell command line, gets the OpenClaw call as JSON on stdin, and
 * prints the core's Decision JSON. Anything else (no start, a crash or signal, a timeout,
 * too much output, an exit code other than 0 or 2, unreadable output) is a failure, and the
 * verdict comes from the fail rule in `fail.ts`. Exit 2 is the launcher's block, so it stays a
 * block even when its output cannot be read.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

import { failDecision } from "./fail.js";
import type { Decision } from "./types.js";

export type { Decision } from "./types.js";

/** Above the launcher's 4 s watchdog, below the 6 s hook budget. */
export const CHECK_TIMEOUT_MS = 5000;
export const MAX_OUTPUT_BYTES = 1024 * 1024;
export const DEFAULT_LAUNCHER = fileURLToPath(new URL("../libexec/agentsentinel", import.meta.url));
export const DEFAULT_SHELL = "/bin/sh";

export type CheckCall = {
  tool: string;
  args: unknown;
  sessionId?: string;
  cwd?: string;
  /** `false` when no person started the run, so an approval cannot be asked. */
  attended?: boolean;
};

export type RunOptions = {
  launcher?: string;
  shell?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  env?: NodeJS.ProcessEnv;
};

const ENV_NAMES = new Set([
  "PATH",
  "HOME",
  "TMPDIR",
  "LANG",
  // HTTPS settings for a signed-in check that asks the hosted approval service
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "HTTPS_PROXY",
  "https_proxy",
  "NO_PROXY",
  "no_proxy",
]);
const ENV_PREFIXES = ["LC_", "AGENTSENTINEL_", "AGENT_SENTINEL_"];

/**
 * The environment the check gets: only what the local check reads, never the rest of the
 * Gateway's (model keys, channel tokens, NODE_OPTIONS and the like). It also names the harness,
 * so every hint the check prints names `openclaw agentsentinel`.
 */
export function childEnv(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    if (ENV_NAMES.has(name) || ENV_PREFIXES.some((prefix) => name.startsWith(prefix))) env[name] = value;
  }
  env.AGENTSENTINEL_HARNESS = "openclaw";
  return env;
}

type Outcome ={ ok: true; code: number; stdout: string } | { ok: false; error: string };

function errorText(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string") return err.code;
  return err instanceof Error ? err.message : String(err);
}

function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, "SIGKILL"); // the launcher and the interpreter it started
  } catch {
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
  }
}

/** Run the launcher with `args`, writing `input` to its stdin. Never rejects. */
export function runLauncher(args: string[], input: string, options: RunOptions = {}): Promise<Outcome> {
  const launcher = options.launcher ?? DEFAULT_LAUNCHER;
  const timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
  const maxBytes = options.maxOutputBytes ?? MAX_OUTPUT_BYTES;
  return new Promise((resolve) => {
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let child: ChildProcess | undefined;
    const finish = (outcome: Outcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(outcome);
    };
    const fail = (error: string) => {
      if (child) killGroup(child);
      finish({ ok: false, error });
    };
    try {
      child = spawn(options.shell ?? DEFAULT_SHELL, [launcher, ...args], {
        stdio: ["pipe", "pipe", "pipe"],
        env: childEnv(options.env ?? process.env),
        detached: true, // own process group, so a timeout can stop everything it started
        windowsHide: true,
      });
    } catch (err) {
      finish({ ok: false, error: `could not start the check: ${errorText(err)}` });
      return;
    }
    timer = setTimeout(() => fail("timed out"), timeoutMs);
    const stdout: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    child.on("error", (err) => fail(`could not start the check: ${errorText(err)}`));
    child.stdout?.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes > maxBytes) fail("too much output");
      else stdout.push(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      errBytes += chunk.length;
      if (errBytes > maxBytes) fail("too much output");
    });
    child.on("close", (code, signal) => {
      if (code === null) fail(`the check was stopped (${signal ?? "no exit code"})`);
      else finish({ ok: true, code, stdout: Buffer.concat(stdout).toString("utf8") });
    });
    child.stdin?.on("error", () => undefined); // the launcher may exit without reading it all
    child.stdin?.end(input);
  });
}

const VERDICTS = new Set(["allow", "deny", "approve"]);

/** The Decision JSON, or null when the output is not one. */
export function parseDecision(stdout: string): Decision | null {
  let body: unknown;
  try {
    body = JSON.parse(stdout.trim());
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const d = body as Record<string, unknown>;
  if (typeof d.decision !== "string" || !VERDICTS.has(d.decision)) return null;
  if (typeof d.reason_code !== "string" || typeof d.message !== "string") return null;
  const warnings = Array.isArray(d.warnings) ? d.warnings.filter((w): w is string => typeof w === "string") : [];
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    decision: d.decision as Decision["decision"],
    reason_code: d.reason_code,
    message: d.message,
    rule_id: text(d.rule_id),
    limit: text(d.limit),
    remaining: text(d.remaining),
    next_step: text(d.next_step),
    warnings,
  };
}

/** The local check's verdict for one OpenClaw tool call. Never rejects. */
export async function runCheck(call: CheckCall, options: RunOptions = {}): Promise<Decision> {
  const failOptions = { ...(call.cwd ? { cwd: call.cwd } : {}), env: options.env ?? process.env };
  let input: string;
  try {
    input = JSON.stringify({
      toolName: call.tool,
      params: call.args,
      ...(call.sessionId ? { sessionId: call.sessionId } : {}),
      ...(call.cwd ? { cwd: call.cwd } : {}),
      ...(call.attended === false ? { attended: false } : {}),
    });
  } catch (err) {
    return failDecision(call.tool, call.args, `the call could not be read: ${errorText(err)}`, failOptions);
  }
  const outcome = await runLauncher(["check", "--harness", "openclaw"], input, options);
  if (!outcome.ok) return failDecision(call.tool, call.args, outcome.error, failOptions);
  if (outcome.code === 2) {
    const parsed = parseDecision(outcome.stdout);
    if (parsed?.decision === "deny") return parsed;
    return {
      decision: "deny",
      reason_code: "evaluation_failed",
      message: `Blocked: AgentSentinel blocked ${call.tool || "this call"}.`,
      warnings: [],
    };
  }
  if (outcome.code !== 0) return failDecision(call.tool, call.args, `exit code ${outcome.code}`, failOptions);
  const parsed = parseDecision(outcome.stdout);
  if (!parsed) return failDecision(call.tool, call.args, "unreadable answer", failOptions);
  // An allow given because the rules could not run is never taken on the launcher's word:
  // this plugin's own fail rule decides it again (it protects the sign-in key too).
  if (parsed.decision === "allow" && parsed.reason_code === "evaluation_failed") {
    return failDecision(call.tool, call.args, parsed.message, failOptions);
  }
  return parsed;
}

/** Forward one model call's token usage to the local spend ledger. Never rejects, never blocks. */
export async function recordUsage(event: { model?: unknown; usage?: unknown }, options: RunOptions = {}): Promise<void> {
  let input: string;
  try {
    input = JSON.stringify({ model: event.model, usage: event.usage });
  } catch {
    return;
  }
  await runLauncher(["usage", "--harness", "openclaw"], input, options);
}
