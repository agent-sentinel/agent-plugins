/**
 * The fail rule: the verdict when the local check could not answer (crash, timeout, bad output).
 *
 * A copy of the Python core's `engine.fail_decision` applied to the call the OpenClaw adapter
 * would have parsed, kept identical by `test/fail-table.test.ts` against a fixture written from
 * the Python code. Only reads and web fetches are allowed, and only without a value-like
 * argument, without a risky tool name and without naming AgentSentinel's sign-in key (the
 * secret-read rule's path matching, ported below); everything else is blocked.
 */
import { homedir } from "node:os";

import type { Decision } from "./types.js";

// engine._SAFE_FAIL_KINDS, engine._VALUE_KEYS, engine._risky_tool_globs() (default preset)
export const SAFE_FAIL_KINDS: ReadonlySet<string> = new Set(["file_read", "web"]);
export const VALUE_KEYS: ReadonlySet<string> = new Set(["amount", "price", "total", "value"]);
export const RISKY_TOOL_GLOBS: readonly string[] = [
  "*delete_database*",
  "*drop_database*",
  "*delete_volume*",
  "*refund*",
  "*payout*",
  "*transfer*",
  "*payment*",
  "*charge*",
];
// harness/openclaw.py tool_kinds; harness/_common.py _PATH_ARGS, _CONTENT_ARGS, _infer_kind
export const TOOL_KINDS: Readonly<Record<string, string>> = {
  exec: "shell",
  apply_patch: "file_write",
  read: "file_read",
  web_fetch: "web",
};
export const PATH_ARGS: readonly string[] = ["file_path", "path", "filename", "target"];
export const CONTENT_ARGS: readonly string[] = ["content", "contents", "patch", "new_string", "text"];
export const SHELL_ARGS: readonly string[] = ["command", "cmd"];

type Args = Record<string, unknown>;

function isObject(value: unknown): value is Args {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `_common.as_args`: an object as is, a JSON-object string decoded, anything else under `value`. */
export function asArgs(value: unknown): Args {
  if (isObject(value)) return value;
  if (value === null || value === undefined) return {};
  if (typeof value === "string") {
    let decoded: unknown;
    try {
      decoded = JSON.parse(value);
    } catch {
      return { value };
    }
    return isObject(decoded) ? decoded : { value };
  }
  return { value };
}

function inferKind(args: Args): string {
  if (SHELL_ARGS.some((key) => typeof args[key] === "string")) return "shell";
  const has = (keys: readonly string[]) => keys.some((key) => Object.prototype.hasOwnProperty.call(args, key));
  return has(PATH_ARGS) && has(CONTENT_ARGS) ? "file_write" : "other";
}

/** `Adapter.kind_for`: MCP prefix, then known names (exact, then case-insensitive), then the arguments. */
export function kindFor(tool: string, args: Args): string {
  if (tool.startsWith("mcp__")) return "mcp";
  const exact = Object.prototype.hasOwnProperty.call(TOOL_KINDS, tool) ? TOOL_KINDS[tool] : undefined;
  if (exact !== undefined) return exact;
  const lowered = tool.toLowerCase();
  const folded = Object.entries(TOOL_KINDS).find(([name]) => name.toLowerCase() === lowered);
  return folded ? folded[1] : inferKind(args);
}

/** Python's `fnmatch.fnmatchcase`: `*`, `?`, `[seq]` and `[!seq]`, matched against the whole name. */
export function globMatch(name: string, pattern: string): boolean {
  let out = "";
  let i = 0;
  while (i < pattern.length) {
    const c = pattern[i]!;
    i += 1;
    if (c === "*") out += ".*";
    else if (c === "?") out += ".";
    else if (c === "[") {
      let j = i;
      if (pattern[j] === "!") j += 1;
      if (pattern[j] === "]") j += 1;
      while (j < pattern.length && pattern[j] !== "]") j += 1;
      if (j >= pattern.length) {
        out += "\\[";
      } else {
        let body = pattern.slice(i, j).replace(/\\/g, "\\\\");
        i = j + 1;
        if (body.startsWith("!")) body = "^" + body.slice(1);
        else if (body.startsWith("^")) body = "\\" + body;
        out += `[${body}]`;
      }
    } else out += c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
  }
  return new RegExp(`^(?:${out})$`, "s").test(name);
}

// ---- detectors._secret_read, ported for the fail path ----------------------------------------
// detectors._MAX_SCAN, _KEY_NEEDLE, _DIR_NEEDLES, _ROOT_KEYS, _GLOB_KEYS, _GLOB_TOOLS
const MAX_SCAN = 65536;
const KEY_NEEDLE = "agentsentinel/key";
const DIR_NEEDLES: readonly string[] = [".config/agentsentinel", "appdata/agentsentinel", "appdata/roaming/agentsentinel"];
const ROOT_KEYS: ReadonlySet<string> = new Set(["path", "dir", "directory", "root", "cwd", "folder"]);
const GLOB_KEYS: ReadonlySet<string> = new Set(["glob", "include", "file_pattern"]);
const GLOB_TOOLS: ReadonlySet<string> = new Set(["glob", "globfiles", "glob_files", "find_files", "file_search"]);
// Python's str.isspace() / str.split() whitespace.
const PY_SPACE = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const SPACE_RE = new RegExp(`[${PY_SPACE}]`);
const SPACES_RE = new RegExp(`[${PY_SPACE}]+`);
const ALNUM_RE = /^[\p{L}\p{N}]$/u;

function isSpace(ch: string): boolean {
  return SPACE_RE.test(ch);
}

/** The whole code point before index `i` (Python indexes by code point). */
function charBefore(s: string, i: number): string {
  const low = s.charCodeAt(i - 1);
  if (low >= 0xdc00 && low <= 0xdfff && i >= 2) {
    const high = s.charCodeAt(i - 2);
    if (high >= 0xd800 && high <= 0xdbff) return s.slice(i - 2, i);
  }
  return s.slice(i - 1, i);
}

function charAt(s: string, j: number): string {
  return String.fromCodePoint(s.codePointAt(j)!);
}

/** `_edge`: a character that continues a path word. */
function edge(ch: string): boolean {
  return ALNUM_RE.test(ch) || (ch.length === 1 && "_.-".includes(ch));
}

function* occurrences(flat: string, needle: string): Generator<number> {
  let i = flat.indexOf(needle);
  while (i !== -1) {
    yield i;
    i = flat.indexOf(needle, i + 1);
  }
}

function keyHit(flat: string, needle: string): boolean {
  for (const i of occurrences(flat, needle)) {
    const j = i + needle.length;
    if ((i === 0 || !edge(charBefore(flat, i))) && (j === flat.length || !(edge(charAt(flat, j)) || flat[j] === "/"))) {
      return true;
    }
  }
  return false;
}

function pyLstrip(s: string, chars?: string): string {
  let i = 0;
  while (i < s.length && (chars === undefined ? isSpace(s[i]!) : chars.includes(s[i]!))) i += 1;
  return s.slice(i);
}

function pyRstrip(s: string, chars?: string): string {
  let j = s.length;
  while (j > 0 && (chars === undefined ? isSpace(s[j - 1]!) : chars.includes(s[j - 1]!))) j -= 1;
  return s.slice(0, j);
}

/** Python's `str.split()` with no arguments. */
function pySplit(s: string): string[] {
  const t = pyRstrip(pyLstrip(s));
  return t ? t.split(SPACES_RE) : [];
}

function dirHit(flat: string, needle: string, whole: boolean): boolean {
  for (const i of occurrences(flat, needle)) {
    if (i && edge(charBefore(flat, i))) continue;
    if (whole && SPACE_RE.test(flat.slice(0, i))) continue;
    const j = i + needle.length;
    if (j === flat.length || (flat[j] !== "/" && !edge(charAt(flat, j)))) return true;
    if (flat[j] !== "/") continue;
    let k = j;
    while (k < flat.length && flat[k] === "/") k += 1;
    const rest = k < flat.length && !isSpace(flat[k]!) ? (pySplit(flat.slice(k))[0] ?? "") : "";
    const first = rest.split("/", 1)[0] ?? "";
    if (!rest || [..."*?["].some((c) => first.includes(c))) return true;
  }
  return false;
}

function namesKey(text: string, cfg: string, shell: boolean, joined: boolean): boolean {
  const flat = text.toLowerCase();
  if (!flat.includes("agentsentinel") && !flat.replace(/\\/g, "/").includes(cfg)) return false;
  let variants = [flat];
  if (flat.includes("\\")) variants = [...new Set([flat.replace(/\\/g, "/"), flat.replace(/\\/g, "")])];
  for (const variant of variants) {
    const needles = joined ? [cfg + "/key", ...DIR_NEEDLES.map((n) => n + "/key")] : [KEY_NEEDLE, cfg + "/key"];
    if (needles.some((n) => keyHit(variant, n))) return true;
    const stripped = pyRstrip(pyLstrip(variant));
    for (const needle of [...DIR_NEEDLES, cfg]) {
      if (dirHit(shell ? variant : stripped, needle, !shell)) return true;
    }
  }
  return false;
}

/** `posixpath.normpath`. */
export function normpath(path: string): string {
  if (path === "") return ".";
  let initial = path.startsWith("/") ? 1 : 0;
  if (initial && path.startsWith("//") && !path.startsWith("///")) initial = 2;
  const out: string[] = [];
  for (const comp of path.split("/")) {
    if (comp === "" || comp === ".") continue;
    if (comp !== ".." || (!initial && out.length === 0) || (out.length > 0 && out[out.length - 1] === "..")) out.push(comp);
    else if (out.length > 0) out.pop();
  }
  return "/".repeat(initial) + out.join("/") || ".";
}

function normalised(text: string): string {
  if (!text.includes("/")) return text;
  return pySplit(text)
    .map((w) => (w.includes("/") ? normpath(w) : w))
    .join(" ");
}

function* iterStrings(value: unknown, depth = 0): Generator<string> {
  if (typeof value === "string") yield value;
  else if (depth < 10 && Array.isArray(value)) for (const item of value) yield* iterStrings(item, depth + 1);
  else if (depth < 10 && isObject(value)) for (const item of Object.values(value)) yield* iterStrings(item, depth + 1);
}

function* searchRoots(tool: string, args: Args, cwd: string | undefined): Generator<string> {
  const keys = new Set(GLOB_KEYS);
  if (GLOB_TOOLS.has(tool.toLowerCase())) keys.add("pattern");
  const roots: string[] = [];
  for (const [k, v] of Object.entries(args)) if (ROOT_KEYS.has(k.toLowerCase()) && typeof v === "string" && v) roots.push(v);
  if (cwd) roots.push(cwd);
  for (const [k, v] of Object.entries(args)) {
    if (!keys.has(k.toLowerCase()) || typeof v !== "string" || !v) continue;
    for (const root of roots) yield pyRstrip(root.slice(0, MAX_SCAN), "/\\") + "/" + pyLstrip(v.slice(0, MAX_SCAN), "/\\");
  }
}

/** `str(pathlib.PurePosixPath(p))`: repeated slashes and `.` components dropped, `..` kept. */
function pathText(p: string): string {
  const root = p.startsWith("//") && !p.startsWith("///") ? "//" : p.startsWith("/") ? "/" : "";
  const parts = p.split("/").filter((c) => c !== "" && c !== ".");
  return root + parts.join("/") || ".";
}

/** `paths.config_dir()` as the bundled check would see it under `env` (POSIX only). */
export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.AGENTSENTINEL_CONFIG_DIR;
  if (override) return pathText(override);
  const home = env.HOME !== undefined ? pyRstrip(env.HOME, "/") || "/" : homedir();
  const base = pathText(home);
  return `${base === "/" ? "" : base}/.config/agentsentinel`;
}

/** `detectors._secret_read`: the arguments or cwd name the sign-in key or its directory. */
export function namesSignInKey(
  tool: string,
  args: Args,
  cwd: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const cfg = configDir(env).toLowerCase().replace(/\\/g, "/");
  const texts = [...iterStrings(args)];
  if (cwd) texts.push(pyRstrip(cwd, "/\\") + "/");
  const joinedFrom = texts.length;
  texts.push(...searchRoots(tool, args, cwd));
  return texts.some((raw, index) => {
    const text = raw.slice(0, MAX_SCAN);
    const joined = index >= joinedFrom;
    return [text, text.replace(/["']/g, "")].some(
      (c) => namesKey(c, cfg, false, joined) || namesKey(normalised(c), cfg, false, joined),
    );
  });
}

function keyReferenced(tool: string, args: Args, cwd: string | undefined, env: NodeJS.ProcessEnv): boolean {
  try {
    return namesSignInKey(tool, args, cwd, env);
  } catch {
    // engine._names_key's fallback: a crude match, never an exception on the fail path
    return [...iterStrings(args)].some((t) => {
      const low = t.toLowerCase().replace(/\\/g, "/");
      return low.includes("agentsentinel") && low.includes("key");
    });
  }
}

export type FailOptions = {
  /** The call's working directory, as sent to the check. */
  cwd?: string;
  /** The environment the bundled check runs with (it decides the config dir). */
  env?: NodeJS.ProcessEnv;
};

/** `engine.fail_decision` for an OpenClaw call. `error` says what went wrong (for the message). */
export function failDecision(tool: string, params: unknown, error: string, options: FailOptions = {}): Decision {
  let risky = true;
  const name = typeof tool === "string" && tool ? tool : "";
  if (name) {
    const args = asArgs(params);
    if (SAFE_FAIL_KINDS.has(kindFor(name, args))) {
      const lowered = name.toLowerCase();
      const cwd = typeof options.cwd === "string" && options.cwd ? options.cwd : undefined;
      risky =
        Object.keys(args).some((key) => VALUE_KEYS.has(key.toLowerCase())) ||
        RISKY_TOOL_GLOBS.some((glob) => globMatch(lowered, glob.toLowerCase())) ||
        keyReferenced(name, args, cwd, options.env ?? process.env);
    }
  }
  if (risky) {
    return {
      decision: "deny",
      reason_code: "evaluation_failed",
      message: `Blocked: AgentSentinel could not evaluate ${name || "this call"} (${error}). Retry.`,
      warnings: [],
    };
  }
  return {
    decision: "allow",
    reason_code: "evaluation_failed",
    message: `Allowed: ${name}.`,
    warnings: [`AgentSentinel could not evaluate this call (${error}); allowed because it is not a write.`],
  };
}
