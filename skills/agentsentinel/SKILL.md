---
name: agentsentinel
description: Caps what your agent can spend and blocks destructive actions. Free, local, no account. Use this skill to install the AgentSentinel plugin for Claude Code, Codex, Cursor, Grok Build, Hermes Agent or OpenClaw.
license: MIT
compatibility: macOS or Linux with Python 3.9 or newer on PATH. Windows is not supported yet.
---

# Install AgentSentinel

AgentSentinel is a free plugin that checks every tool call your coding agent makes before it runs. It caps what the agent can spend and blocks common destructive commands such as dropping a database table or deleting a data volume. The check runs on your machine. No account is needed, and nothing is sent anywhere unless you sign in or turn on telemetry.

This skill does not enforce anything; the agentsentinel plugin does. This skill only tells you how to install it.

## What it is and is not

The local plugin guards against a careless or overeager agent: one that runs a destructive command or spends too much by mistake. It does not stop a malicious or adversarial agent. An agent that can edit its own harness settings or environment can turn it off. The rules read each command and its arguments, not what it does once it runs, so they do not catch every way to destroy data; see what the rules don't see: https://docs.agentsentinel.dev/plugins/default-rules#what-the-rules-dont-see For a stronger boundary, sign in: approvals are then decided by you on your phone or Slack, outside the agent's reach.

## Requirements

- macOS and Linux. Windows is not supported yet.
- Python 3.9 or newer on your `PATH` (`python3` or `python`).

## Install

Pick the agent you use, run the commands, then restart the agent.

### Claude Code

```sh
claude plugin marketplace add agent-sentinel/agent-plugins
claude plugin install agentsentinel@agentsentinel
```

### Codex

```sh
codex plugin marketplace add agent-sentinel/agent-plugins
codex plugin add agentsentinel@agentsentinel
```

Then open `/hooks` in Codex and trust the AgentSentinel hooks. Codex does not run a plugin's hooks until you do, and asks again after each plugin update.

### Grok Build

```sh
grok plugin marketplace add agent-sentinel/agent-plugins
grok plugin install agentsentinel --trust
```

### Cursor

Add the `agent-sentinel/agent-plugins` repository in Cursor's plugin settings and install AgentSentinel there.

### Hermes Agent

```sh
hermes plugins install agent-sentinel/agent-plugins/plugins/hermes --enable
```

Then start a new Hermes session. Manage it with `hermes agentsentinel status`, `login`, `logout`, `telemetry on|off|status` and `doctor`.

### OpenClaw

```sh
openclaw plugins install agentsentinel-openclaw --accept-capabilities
```

OpenClaw asks you to accept the plugin's capabilities. Restart the Gateway, then check it loaded with `openclaw plugins inspect agentsentinel --runtime`. Manage it with `openclaw agentsentinel status`, `login`, `logout`, `telemetry on|off|status` and `doctor`.

## Check it works

On Claude Code, Codex, Cursor and Grok Build the plugin puts no command on your PATH. Its commands run as the plugin's own launcher, and every message that suggests a command prints that launcher's full path, ready to copy, for example `'<path>/libexec/agentsentinel' doctor --local --harness <your agent>`. Copy the full quoted path from the "AgentSentinel is on" message at the start of your first session with the plugin, or from any AgentSentinel message that suggests a command. It is in your agent's plugin folder, for example `~/.claude/plugins/cache/agentsentinel/agentsentinel/<version>/` for Claude Code or `~/.codex/plugins/cache/agentsentinel/agentsentinel/<version>/` for Codex. That doctor run confirms the hook is installed and turned on, and that each default rule blocks. After the next SDK release, `pipx install agentsentinel-sdk` gives the same commands the short name `agentsentinel-runtime` (the SDK's command).

AgentSentinel blocks your agent from running the commands that change AgentSentinel itself (`allow-once`, `login`, `logout`, `telemetry`, `init`). This guards against mistakes, not against an agent that works around it. `allow-once`, `logout` and `telemetry on|off` also need you at an interactive terminal. Run them yourself.

## If a check cannot run

The plugin fails closed. If it cannot run its rules (a typo in the policy file, a crash), plain reads and web fetches go ahead and everything else is blocked with a message saying why. If Python is missing, nothing inspects reads and web fetches, so they all go ahead unchecked, and everything else is blocked. On Claude Code, Codex, Cursor and Grok Build, a check that takes too long is blocked for every tool, reads included. Install Python 3.9 or newer and the full rules apply again.
