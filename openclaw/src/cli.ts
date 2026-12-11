/**
 * `openclaw agentsentinel <login|logout|status|doctor|telemetry>`: the AgentSentinel commands,
 * run by the bundled launcher in the user's terminal (so sign-in can open a browser or show a
 * device code). Arguments go to the launcher as a list, never through a shell command line.
 */
import { spawn, type StdioOptions } from "node:child_process";

import { DEFAULT_LAUNCHER, DEFAULT_SHELL } from "./check.js";
import type { CliCommand } from "./types.js";

export const COMMAND = "agentsentinel";
export const COMMAND_DESCRIPTION = "AgentSentinel: sign in, status, self-test and telemetry";
export const SUBCOMMANDS = ["login", "logout", "status", "doctor", "telemetry"] as const;

export type Runner = (args: string[]) => Promise<number>;

export type InteractiveOptions = {
  launcher?: string;
  shell?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: StdioOptions;
};

/** Run the launcher attached to the terminal; resolves its exit code (1 if it cannot start). */
export function runInteractive(args: string[], options: InteractiveOptions = {}): Promise<number> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(options.shell ?? DEFAULT_SHELL, [options.launcher ?? DEFAULT_LAUNCHER, ...args], {
        stdio: options.stdio ?? "inherit",
        env: { ...(options.env ?? process.env), AGENTSENTINEL_HARNESS: "openclaw" },
      });
    } catch (err) {
      process.stderr.write(`AgentSentinel could not start: ${err instanceof Error ? err.message : String(err)}\n`);
      resolve(1);
      return;
    }
    child.on("error", (err) => {
      process.stderr.write(`AgentSentinel could not start: ${err.message}\n`);
      resolve(1);
    });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

/** Add `agentsentinel` and its subcommands to OpenClaw's CLI program. */
export function registerCommands(program: CliCommand, run: Runner = (args) => runInteractive(args)): void {
  const dispatch = async (args: string[]) => {
    process.exitCode = await run(args);
  };
  const root = program.command(COMMAND).description(COMMAND_DESCRIPTION);
  root
    .command("login")
    .description("Sign in to get approvals on your phone and a shared budget")
    .option("--no-browser", "Print the sign-in link instead of opening a browser")
    .action((opts: { browser?: boolean }) => dispatch(opts?.browser === false ? ["login", "--no-browser"] : ["login"]));
  root
    .command("logout")
    .description("Sign out; checks stay local")
    .action(() => dispatch(["logout"]));
  root
    .command("status")
    .description("Show the active rules, today's spend, sign-in and telemetry")
    .action(() => dispatch(["status", "--harness", "openclaw"]));
  root
    .command("doctor")
    .description("Self-test the local rules on this machine")
    .option("--no-latency", "Skip the timing check")
    .action((opts: { latency?: boolean }) =>
      dispatch(["doctor", "--local", "--harness", "openclaw", ...(opts?.latency === false ? ["--no-latency"] : [])]),
    );
  root
    .command("telemetry")
    .description("Anonymous install counts: on, off or status")
    .argument("[setting]", "on, off or status")
    .action((setting?: unknown) => dispatch(typeof setting === "string" ? ["telemetry", setting] : ["telemetry"]));
}
