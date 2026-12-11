import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { CHECK_TIMEOUT_MS, DEFAULT_LAUNCHER, MAX_OUTPUT_BYTES, runCheck } from "../src/check.js";
import { HOOK_TIMEOUT_MS, toHookResult } from "../src/index.js";
import { answering, decisionJson, fakeLauncher, isAlive, tempDir, waitFor } from "./helpers.js";

const EXEC = { tool: "exec", args: { command: "ls" } };
const READ = { tool: "read", args: { path: "notes.txt" } };

describe("decision mapping", () => {
  it("maps deny to a block with the reason", async () => {
    const decision = await runCheck(EXEC, {
      launcher: answering(decisionJson("deny", { message: "Blocked: exec would drop a database table (sql-drop)." })),
    });
    expect(decision.decision).toBe("deny");
    expect(toHookResult(decision)).toEqual({
      block: true,
      blockReason: "Blocked: exec would drop a database table (sql-drop).",
    });
  });

  it("maps approve to requireApproval, never to an allow", async () => {
    const decision = await runCheck(EXEC, {
      launcher: answering(decisionJson("approve", { message: "Approval needed: exec would deploy (deploy)." })),
    });
    const result = toHookResult(decision);
    expect(result).toMatchObject({
      requireApproval: {
        title: "AgentSentinel",
        description: "Approval needed: exec would deploy (deploy).",
        severity: "critical",
        timeoutMs: 300_000,
        allowedDecisions: ["allow-once", "deny"],
      },
    });
    expect(result).not.toHaveProperty("block");
  });

  it("maps allow to no opinion", async () => {
    const decision = await runCheck(READ, { launcher: answering(decisionJson("allow")) });
    expect(toHookResult(decision)).toBeUndefined();
  });

  it("adds the next step to the reason and caps the approval description", () => {
    const long = "x".repeat(2000);
    const result = toHookResult({
      decision: "approve",
      reason_code: "needs_approval",
      message: long,
      next_step: "Sign in to approve from your phone.",
      warnings: [],
    });
    expect(result?.requireApproval?.description.length).toBeLessThanOrEqual(500);
    const deny = toHookResult({
      decision: "deny",
      reason_code: "daily_spend_cap",
      message: "Blocked: paused.",
      next_step: "Raise the cap.",
      warnings: [],
    });
    expect(deny).toEqual({ block: true, blockReason: "Blocked: paused. Raise the cap." });
  });
});

describe("failures fall back to the fail rule", () => {
  const sleeper = () => {
    const dir = tempDir();
    const launcher = fakeLauncher(`echo $$ > "${dir}/sh.pid"\nsleep 30 &\necho $! > "${dir}/child.pid"\nwait`);
    return { dir, launcher };
  };

  it("a timeout denies exec", async () => {
    const { launcher } = sleeper();
    const decision = await runCheck(EXEC, { launcher, timeoutMs: 300 });
    expect(decision.decision).toBe("deny");
    expect(decision.reason_code).toBe("evaluation_failed");
    expect(decision.message).toMatch(/timed out/);
    expect(toHookResult(decision)).toMatchObject({ block: true });
  });

  it("a timeout allows read with a warning", async () => {
    const { launcher } = sleeper();
    const decision = await runCheck(READ, { launcher, timeoutMs: 300 });
    expect(decision.decision).toBe("allow");
    expect(decision.reason_code).toBe("evaluation_failed");
    expect(decision.warnings.join(" ")).toMatch(/could not evaluate/);
    expect(toHookResult(decision)).toBeUndefined();
  });

  it("a timeout kills the launcher and everything it started", async () => {
    const { dir, launcher } = sleeper();
    await runCheck(EXEC, { launcher, timeoutMs: 300 });
    const shPid = Number(readFileSync(join(dir, "sh.pid"), "utf8"));
    const childPid = Number(readFileSync(join(dir, "child.pid"), "utf8"));
    expect(await waitFor(() => !isAlive(shPid) && !isAlive(childPid))).toBe(true);
  });

  it("a failure still blocks a read of the sign-in key (by path or by cwd)", async () => {
    const launcher = answering(decisionJson("allow"), 1);
    const env = { AGENTSENTINEL_CONFIG_DIR: "/srv/cfg-test", HOME: "/nonexistent-home", PATH: process.env.PATH };
    const key = { tool: "read", args: { path: "/srv/cfg-test/key" } };
    expect(await runCheck(key, { launcher, env })).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
    const inDir = { tool: "read", args: { path: "a.txt" }, cwd: "/srv/cfg-test" };
    expect((await runCheck(inDir, { launcher, env })).decision).toBe("deny");
    expect((await runCheck(READ, { launcher, env })).decision).toBe("allow");
  });

  it("an evaluation_failed allow from the launcher is decided again by the fail rule", async () => {
    const launcher = answering(decisionJson("allow", { reason_code: "evaluation_failed", message: "Allowed: a read." }));
    const env = { AGENTSENTINEL_CONFIG_DIR: "/srv/cfg-test", HOME: "/nonexistent-home", PATH: process.env.PATH };
    const key = { tool: "read", args: { path: "/srv/cfg-test/key" } };
    expect(await runCheck(key, { launcher, env })).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
    expect(await runCheck(EXEC, { launcher, env })).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
    expect((await runCheck(READ, { launcher, env })).decision).toBe("allow");
    // An ordinary allow is still taken as given.
    const ok = answering(decisionJson("allow"));
    expect((await runCheck(key, { launcher: ok, env })).decision).toBe("allow");
  });

  it.each([1, 3, 127])("exit code %i is a failure, whatever it printed", async (code) => {
    const launcher = answering(decisionJson("allow"), code);
    expect((await runCheck(EXEC, { launcher })).decision).toBe("deny");
    expect((await runCheck(READ, { launcher })).reason_code).toBe("evaluation_failed");
  });

  it("a crash (killed by a signal) is a failure", async () => {
    const launcher = fakeLauncher("cat >/dev/null\nkill -9 $$");
    const decision = await runCheck(EXEC, { launcher });
    expect(decision).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
  });

  it.each([
    ["not JSON", "nope"],
    ["empty output", ""],
    ["an unknown verdict", JSON.stringify({ decision: "maybe", reason_code: "x", message: "m", warnings: [] })],
    ["a JSON array", "[]"],
    ["no message", JSON.stringify({ decision: "allow", reason_code: "ok", warnings: [] })],
  ])("%s is a failure", async (_name, stdout) => {
    const launcher = fakeLauncher(`cat >/dev/null\nprintf '%s' '${stdout}'`);
    expect(await runCheck(EXEC, { launcher })).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
    expect(await runCheck(READ, { launcher })).toMatchObject({ decision: "allow", reason_code: "evaluation_failed" });
  });

  it("oversized output is a failure and stops the launcher", async () => {
    const dir = tempDir();
    const launcher = fakeLauncher(
      `echo $$ > "${dir}/sh.pid"\ncat >/dev/null\nwhile :; do printf '%s' 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'; done`,
    );
    const started = Date.now();
    const decision = await runCheck(READ, { launcher, maxOutputBytes: 64 * 1024 });
    expect(decision).toMatchObject({ decision: "allow", reason_code: "evaluation_failed" });
    expect(decision.warnings.join(" ")).toMatch(/too much output/);
    expect(Date.now() - started).toBeLessThan(CHECK_TIMEOUT_MS);
    const shPid = Number(readFileSync(join(dir, "sh.pid"), "utf8"));
    expect(await waitFor(() => !isAlive(shPid))).toBe(true);
  });

  it("a missing launcher or shell is a failure", async () => {
    const missing = join(tempDir(), "nope");
    expect((await runCheck(EXEC, { launcher: missing })).decision).toBe("deny");
    const decision = await runCheck(EXEC, { launcher: answering(decisionJson("allow")), shell: "/nonexistent/sh" });
    expect(decision).toMatchObject({ decision: "deny", reason_code: "evaluation_failed" });
  });

  it("exit 2 is a block even when the output cannot be read", async () => {
    const launcher = fakeLauncher("cat >/dev/null\necho 'agentsentinel: blocked' >&2\nexit 2");
    const decision = await runCheck(READ, { launcher });
    expect(decision.decision).toBe("deny");
    expect(toHookResult(decision)).toMatchObject({ block: true });
  });

  it("exit 2 with a readable deny keeps its reason", async () => {
    const launcher = answering(decisionJson("deny", { message: "Blocked: no." }), 2);
    expect(await runCheck(READ, { launcher })).toMatchObject({ decision: "deny", message: "Blocked: no." });
  });

  it("a launcher that ignores stdin does not crash the plugin", async () => {
    const launcher = fakeLauncher(`printf '%s\\n' '${decisionJson("deny")}'`);
    const big = { tool: "apply_patch", args: { patch: "y".repeat(4 * 1024 * 1024) } };
    expect((await runCheck(big, { launcher })).decision).toBe("deny");
  });
});

describe("the payload and the launcher contract", () => {
  it("sends the OpenClaw payload on stdin with check --harness openclaw as arguments", async () => {
    const dir = tempDir();
    const launcher = fakeLauncher(
      `printf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/stdin"\nprintf '%s\\n' '${decisionJson("allow")}'`,
    );
    await runCheck({ tool: "exec", args: { command: "ls; rm -rf $HOME" }, sessionId: "s-1", attended: false }, { launcher });
    expect(readFileSync(join(dir, "args"), "utf8").trim().split("\n")).toEqual(["check", "--harness", "openclaw"]);
    expect(JSON.parse(readFileSync(join(dir, "stdin"), "utf8"))).toEqual({
      toolName: "exec",
      params: { command: "ls; rm -rf $HOME" },
      sessionId: "s-1",
      attended: false,
    });
  });

  it("omits attended unless the run is unattended", async () => {
    const dir = tempDir();
    const launcher = fakeLauncher(`cat > "${dir}/stdin"\nprintf '%s\\n' '${decisionJson("allow")}'`);
    await runCheck(READ, { launcher });
    expect(JSON.parse(readFileSync(join(dir, "stdin"), "utf8"))).toEqual({ toolName: "read", params: { path: "notes.txt" } });
  });

  it("timeouts nest: launcher watchdog 4 s < spawn timeout < hook timeout", () => {
    expect(CHECK_TIMEOUT_MS).toBe(5000);
    expect(HOOK_TIMEOUT_MS).toBe(6000);
    expect(MAX_OUTPUT_BYTES).toBe(1024 * 1024);
    const launcher = readFileSync(DEFAULT_LAUNCHER, "utf8");
    expect(launcher).toMatch(/^#!\/bin\/sh/);
  });
});
