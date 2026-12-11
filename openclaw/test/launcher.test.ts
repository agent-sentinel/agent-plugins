import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { runCheck } from "../src/check.js";
import { toHookResult } from "../src/index.js";
import { tempDir } from "./helpers.js";

// The bundled launcher and local core (libexec/ + vendor/, copied by the bundle builder),
// run for real with Python: no stand-ins. State and policy live in a temporary directory.
function env(): NodeJS.ProcessEnv {
  const dir = tempDir();
  return {
    PATH: process.env.PATH,
    HOME: dir,
    AGENTSENTINEL_CONFIG_DIR: join(dir, "cfg"),
    AGENTSENTINEL_STATE_DIR: join(dir, "state"),
  };
}

describe("the bundled local check", () => {
  it("blocks DROP TABLE", async () => {
    const decision = await runCheck({ tool: "exec", args: { command: "psql -c 'DROP TABLE users'" } }, { env: env() });
    expect(decision).toMatchObject({ decision: "deny", rule_id: "sql-drop" });
    expect(toHookResult(decision)).toMatchObject({ block: true });
  });

  it("blocks deleting a volume", async () => {
    const decision = await runCheck({ tool: "exec", args: { command: "docker volume rm pgdata" } }, { env: env() });
    expect(decision).toMatchObject({ decision: "deny", rule_id: "delete-volume" });
  });

  it("allows a read", async () => {
    const decision = await runCheck({ tool: "read", args: { path: "README.md" } }, { env: env() });
    expect(decision.decision).toBe("allow");
    expect(toHookResult(decision)).toBeUndefined();
  });

  it("asks before a refund, and blocks it when nobody is attending", async () => {
    const call = { tool: "stripe_refund", args: { charge: "ch_1" } };
    const asked = await runCheck(call, { env: env() });
    expect(asked.decision).toBe("approve");
    expect(toHookResult(asked)).toHaveProperty("requireApproval");
    const unattended = await runCheck({ ...call, attended: false }, { env: env() });
    expect(unattended).toMatchObject({ decision: "deny", reason_code: "approval_unattended" });
    expect(unattended.next_step).toContain("openclaw agentsentinel login");
    expect(JSON.stringify(unattended)).not.toContain("agentsentinel-runtime");
  });
});
