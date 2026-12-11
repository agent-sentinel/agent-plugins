import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { childEnv, runCheck } from "../src/check.js";
import { decisionJson, fakeLauncher } from "./helpers.js";

const GATEWAY_ENV = {
  PATH: "/usr/bin:/bin",
  HOME: "/home/u",
  TMPDIR: "/tmp/u",
  LANG: "en_US.UTF-8",
  LC_ALL: "C.UTF-8",
  LC_CTYPE: "C.UTF-8",
  SSL_CERT_FILE: "/etc/ssl/cert.pem",
  HTTPS_PROXY: "http://proxy:3128",
  NO_PROXY: "localhost",
  AGENTSENTINEL_STATE_DIR: "/s",
  AGENTSENTINEL_CONFIG_DIR: "/c",
  AGENT_SENTINEL_PLATFORM_URL: "https://example.test",
  OPENCLAW_GATEWAY_TOKEN: "secret-token",
  ANTHROPIC_API_KEY: "sk-secret",
  TELEGRAM_BOT_TOKEN: "bot-secret",
  NODE_OPTIONS: "--require /tmp/evil.js",
  PYTHONPATH: "/tmp/evil",
};

describe("the check's environment", () => {
  it("keeps only what the local check reads", () => {
    expect(childEnv(GATEWAY_ENV)).toEqual({
      PATH: "/usr/bin:/bin",
      HOME: "/home/u",
      TMPDIR: "/tmp/u",
      LANG: "en_US.UTF-8",
      LC_ALL: "C.UTF-8",
      LC_CTYPE: "C.UTF-8",
      SSL_CERT_FILE: "/etc/ssl/cert.pem",
      HTTPS_PROXY: "http://proxy:3128",
      NO_PROXY: "localhost",
      AGENTSENTINEL_STATE_DIR: "/s",
      AGENTSENTINEL_CONFIG_DIR: "/c",
      AGENT_SENTINEL_PLATFORM_URL: "https://example.test",
      AGENTSENTINEL_HARNESS: "openclaw",
    });
  });

  it("drops unset values and never passes the gateway's secrets", () => {
    const env = childEnv({ PATH: undefined, HOME: "/h", OPENCLAW_GATEWAY_TOKEN: "x" });
    expect(env).toEqual({ HOME: "/h", AGENTSENTINEL_HARNESS: "openclaw" });
  });

  it("is what the launcher actually gets", async () => {
    const launcher = fakeLauncher(`cat >/dev/null; env > "$0.env"; printf '%s\\n' '${decisionJson("allow")}'`);
    await runCheck({ tool: "read", args: {} }, { launcher, env: { ...GATEWAY_ENV, PATH: process.env.PATH } });
    const seen = readFileSync(`${launcher}.env`, "utf8");
    expect(seen).toContain("AGENTSENTINEL_STATE_DIR=/s");
    expect(seen).not.toContain("secret");
    expect(seen).not.toContain("NODE_OPTIONS");
    expect(seen).not.toContain("PYTHONPATH");
  });
});
