import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONTENT_ARGS,
  PATH_ARGS,
  RISKY_TOOL_GLOBS,
  SAFE_FAIL_KINDS,
  SHELL_ARGS,
  TOOL_KINDS,
  VALUE_KEYS,
  asArgs,
  configDir,
  failDecision,
  globMatch,
  kindFor,
  normpath,
} from "../src/fail.js";

// Written from the Python core by scripts/gen-openclaw-fail-table.py; the SDK suite fails
// when it is stale, and this file fails when the TypeScript rule drifts from it.
type Row = { tool: string; params: unknown; cwd?: string; kind: string; decision: string };
const table = JSON.parse(readFileSync(new URL("./fixtures/fail-table.json", import.meta.url), "utf8")) as {
  safe_fail_kinds: string[];
  value_keys: string[];
  risky_tool_globs: string[];
  config_dir: string;
  tool_kinds: Record<string, string>;
  path_args: string[];
  content_args: string[];
  shell_args: string[];
  cases: Row[];
};

describe("failDecision mirrors engine.fail_decision", () => {
  it("uses the Python rule's constants", () => {
    expect([...SAFE_FAIL_KINDS].sort()).toEqual(table.safe_fail_kinds);
    expect([...VALUE_KEYS].sort()).toEqual(table.value_keys);
    expect([...RISKY_TOOL_GLOBS]).toEqual(table.risky_tool_globs);
    expect({ ...TOOL_KINDS }).toEqual(table.tool_kinds);
    expect([...PATH_ARGS]).toEqual(table.path_args);
    expect([...CONTENT_ARGS]).toEqual(table.content_args);
    expect([...SHELL_ARGS]).toEqual(table.shell_args);
  });

  it.each(table.cases.map((row) => [row.tool, JSON.stringify(row.params) + (row.cwd ? ` cwd=${row.cwd}` : ""), row] as const))(
    "%s %s",
    (_tool, _params, row) => {
      expect(kindFor(row.tool, asArgs(row.params))).toBe(row.kind);
      const env = { AGENTSENTINEL_CONFIG_DIR: table.config_dir, HOME: "/nonexistent-home" };
      const decision = failDecision(row.tool, row.params, "test", { ...(row.cwd ? { cwd: row.cwd } : {}), env });
      expect(decision.decision).toBe(row.decision);
      expect(decision.reason_code).toBe("evaluation_failed");
      if (row.decision === "allow") expect(decision.warnings.length).toBeGreaterThan(0);
    },
  );

  it("covers both verdicts and every kind", () => {
    expect(new Set(table.cases.map((r) => r.decision))).toEqual(new Set(["allow", "deny"]));
    expect(new Set(table.cases.map((r) => r.kind))).toEqual(
      new Set(["file_read", "web", "shell", "file_write", "mcp", "other"]),
    );
  });

  it("matches globs like fnmatchcase", () => {
    expect(globMatch("issue_refund", "*refund*")).toBe(true);
    expect(globMatch("refund", "*refund*")).toBe(true);
    expect(globMatch("refun", "*refund*")).toBe(false);
    expect(globMatch("a.b", "a?b")).toBe(true);
    expect(globMatch("ab", "a?b")).toBe(false);
    expect(globMatch("a1", "a[0-9]")).toBe(true);
    expect(globMatch("ax", "a[!0-9]")).toBe(true);
    expect(globMatch("a(b", "a(b")).toBe(true);
    expect(globMatch("a\nb", "a*b")).toBe(true);
  });

  it("finds the config dir as the bundled check does", () => {
    expect(configDir({ AGENTSENTINEL_CONFIG_DIR: "/a//b/./c/" })).toBe("/a/b/c");
    expect(configDir({ HOME: "/home/u/" })).toBe("/home/u/.config/agentsentinel");
    expect(configDir({ HOME: "" })).toBe("/.config/agentsentinel");
    const home = { HOME: "/srv/people/u" };
    expect(failDecision("read", { path: "/srv/people/u/.config/agentsentinel" }, "t", { env: home }).decision).toBe("deny");
    expect(failDecision("read", { path: "a.txt" }, "t", { cwd: "/srv/people/u/.config/agentsentinel", env: home }).decision).toBe(
      "deny",
    );
    expect(failDecision("read", { path: "a.txt" }, "t", { cwd: "/srv/people/u", env: home }).decision).toBe("allow");
  });

  it("matches normpath", () => {
    expect(normpath("/a/./b//../c/")).toBe("/a/c");
    expect(normpath("//a/../b")).toBe("//b");
    expect(normpath("///a")).toBe("/a");
    expect(normpath("../../a")).toBe("../../a");
    expect(normpath("/../a")).toBe("/a");
    expect(normpath("")).toBe(".");
    expect(normpath("a/..")).toBe(".");
  });

  it("an unreadable tool name denies", () => {
    expect(failDecision("", {}, "test").decision).toBe("deny");
  });
});
