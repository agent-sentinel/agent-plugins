import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agentsentinel-openclaw-"));
}

/** A stand-in launcher: an sh script run the way the plugin runs the real one (`sh <path> ...`). */
export function fakeLauncher(body: string): string {
  const path = join(tempDir(), "agentsentinel");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  return path;
}

export function decisionJson(decision: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    decision,
    reason_code: decision === "allow" ? "ok" : "needs_approval",
    message: `${decision}: test`,
    rule_id: decision === "allow" ? null : "sql-drop",
    limit: null,
    remaining: null,
    next_step: null,
    warnings: [],
    ...extra,
  });
}

/** Launcher that prints a fixed answer (after reading stdin) and exits with `code`. */
export function answering(stdout: string, code = 0): string {
  return fakeLauncher(`cat >/dev/null\nprintf '%s\\n' '${stdout.replace(/'/g, "'\\''")}'\nexit ${code}`);
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function waitFor(predicate: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return predicate();
}
