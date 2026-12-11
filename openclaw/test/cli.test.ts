import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { COMMAND, registerCommands, runInteractive, SUBCOMMANDS } from "../src/cli.js";
import { register } from "../src/index.js";
import { fakeLauncher } from "./helpers.js";

type Action = (...args: unknown[]) => unknown;

/** A stand-in for the Commander program OpenClaw hands a CLI registrar. */
class FakeCommand {
  readonly children: FakeCommand[] = [];
  readonly options: string[] = [];
  readonly args: string[] = [];
  text = "";
  run?: Action;
  constructor(readonly name: string) {}
  command(name: string) {
    const child = new FakeCommand(name);
    this.children.push(child);
    return child;
  }
  description(text: string) {
    this.text = text;
    return this;
  }
  option(flags: string) {
    this.options.push(flags);
    return this;
  }
  argument(name: string) {
    this.args.push(name);
    return this;
  }
  action(fn: Action) {
    this.run = fn;
    return this;
  }
  find(path: string[]): FakeCommand {
    const [head, ...rest] = path;
    if (head === undefined) return this;
    const child = this.children.find((c) => c.name === head);
    if (!child) throw new Error(`no command ${path.join(" ")}`);
    return child.find(rest);
  }
}

function registered() {
  const program = new FakeCommand("openclaw");
  const run = vi.fn(async (args: string[]) => (args.length ? 0 : 1));
  registerCommands(program as never, run);
  return { program, run };
}

describe("openclaw agentsentinel <command>", () => {
  it("is declared in the manifest and registered with a matching descriptor", () => {
    const manifest = JSON.parse(readFileSync(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));
    expect(manifest.cliCommands).toEqual([{ name: COMMAND, description: expect.any(String), hasSubcommands: true }]);
    const calls: Array<{ opts: unknown }> = [];
    const api = {
      on: () => undefined,
      registerTrustedToolPolicy: () => undefined,
      registerCli: (_registrar: unknown, opts: unknown) => calls.push({ opts }),
    };
    register(api as never, { check: async () => ({ decision: "allow", reason_code: "ok", message: "", warnings: [] }), usage: async () => undefined });
    expect(calls).toEqual([
      { opts: { descriptors: [{ name: COMMAND, description: manifest.cliCommands[0].description, hasSubcommands: true }] } },
    ]);
  });

  it("only registers the command while OpenClaw collects CLI metadata", () => {
    const on = vi.fn();
    const registerCli = vi.fn();
    const registerTrustedToolPolicy = vi.fn();
    register({ registrationMode: "cli-metadata", on, registerCli, registerTrustedToolPolicy } as never);
    expect(registerCli).toHaveBeenCalledOnce();
    expect(on).not.toHaveBeenCalled();
    expect(registerTrustedToolPolicy).not.toHaveBeenCalled();
  });

  it("offers login, logout, status, doctor and telemetry", () => {
    const { program } = registered();
    expect(program.find([COMMAND]).children.map((c) => c.name).sort()).toEqual(
      ["doctor", "login", "logout", "status", "telemetry"],
    );
    expect([...SUBCOMMANDS].sort()).toEqual(["doctor", "login", "logout", "status", "telemetry"]);
  });

  it.each([
    [["login"], [{ browser: true }], ["login"]],
    [["login"], [{ browser: false }], ["login", "--no-browser"]],
    [["logout"], [{}], ["logout"]],
    [["status"], [{}], ["status", "--harness", "openclaw"]],
    [["doctor"], [{ latency: true }], ["doctor", "--local", "--harness", "openclaw"]],
    [["doctor"], [{ latency: false }], ["doctor", "--local", "--harness", "openclaw", "--no-latency"]],
    [["telemetry"], ["on", {}], ["telemetry", "on"]],
    [["telemetry"], [undefined, {}], ["telemetry"]],
  ])("%j passes through to the bundled launcher", async (path, actionArgs, expected) => {
    const { program, run } = registered();
    const saved = process.exitCode;
    await program.find([COMMAND, ...path]).run!(...actionArgs);
    process.exitCode = saved;
    expect(run).toHaveBeenCalledWith(expected);
  });

  it("sets the exit code the launcher returned", async () => {
    const program = new FakeCommand("openclaw");
    registerCommands(program as never, async () => 3);
    const saved = process.exitCode;
    await program.find([COMMAND, "logout"]).run!({});
    const code = process.exitCode;
    process.exitCode = saved;
    expect(code).toBe(3);
  });
});

describe("runInteractive", () => {
  it("runs the launcher with an argument list, the user's environment and the OpenClaw command name", async () => {
    const out: string[] = [];
    const launcher = fakeLauncher('printf "%s|%s|%s\\n" "$1" "$AGENTSENTINEL_HARNESS" "$KEEP_ME" > "$OUT"; exit 4');
    const file = `${launcher}.out`;
    const code = await runInteractive(["status; echo hacked"], {
      launcher,
      env: { PATH: process.env.PATH, KEEP_ME: "yes", OUT: file },
      stdio: "ignore",
    });
    out.push(readFileSync(file, "utf8"));
    expect(code).toBe(4);
    expect(out[0]).toBe("status; echo hacked|openclaw|yes\n");
  });

  it("returns 1 when the launcher cannot start", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const code = await runInteractive(["status"], { launcher: "/nonexistent/launcher", shell: "/nonexistent/sh", stdio: "ignore" });
    err.mockRestore();
    expect(code).toBe(1);
  });
});

describe("visible text", () => {
  it("never names the standalone command", () => {
    const root = new URL("../", import.meta.url);
    const files = [
      ...readdirSync(new URL("src/", root)).map((f) => new URL(`src/${f}`, root)),
      new URL("README.md", root),
      new URL("openclaw.plugin.json", root),
    ];
    const offenders = files.filter((f) => readFileSync(f, "utf8").includes("agentsentinel-runtime")).map(String);
    expect(offenders).toEqual([]);
  });
});
