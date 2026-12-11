# AgentSentinel agent plugins

Free plugins that put AgentSentinel's spend and safety rules in front of every tool call your coding agent makes. Each plugin runs the same local core, so the same rules apply in every agent.

The plugins run on macOS and Linux. Windows is not supported yet: it has not been tested.

## Install

Install the plugin for your agent from its plugin marketplace, then restart the agent. There is nothing to `pip install`: the plugin carries a pinned copy of the local core. This repository is a marketplace for each agent below, and each agent gets its own plugin folder under `plugins/`.

- **Claude Code:** `claude plugin marketplace add agent-sentinel/agent-plugins`, then `claude plugin install agentsentinel@agentsentinel`.
- **Codex:** `codex plugin marketplace add agent-sentinel/agent-plugins`, then `codex plugin add agentsentinel@agentsentinel`. Open `/hooks` in Codex and trust the AgentSentinel hooks: Codex does not run a plugin's hooks until you do, and asks again after each plugin update.
- **Grok Build:** `grok plugin marketplace add agent-sentinel/agent-plugins`, then `grok plugin install agentsentinel --trust`.
- **Cursor:** add this repository in Cursor's plugin settings and install AgentSentinel there.
- **Hermes Agent:** `hermes plugins install agent-sentinel/agent-plugins/plugins/hermes --enable`, then start a new Hermes session.

On Claude Code, Codex, Cursor and Grok Build the plugin puts no command on your `PATH`. Its commands run as the plugin's own launcher, `libexec/agentsentinel` inside the installed plugin folder, and every message that suggests a command (approving a call once, signing in, telemetry) prints the launcher's full path, ready to copy. For example, check that it is working with:

```sh
'<path>/libexec/agentsentinel' doctor --local --harness <your agent>
```

To get `<path>`, copy the full quoted path from the "AgentSentinel is on" message your agent shows at the start of its first session with the plugin, or from any AgentSentinel message that suggests a command. It is inside your agent's plugin folder:

- **Claude Code:** `~/.claude/plugins/cache/agentsentinel/agentsentinel/<version>/` (under `CLAUDE_CONFIG_DIR` if you set it).
- **Codex:** `~/.codex/plugins/cache/agentsentinel/agentsentinel/<version>/` (under `CODEX_HOME` if you set it).
- **Grok Build:** `~/.grok/installed-plugins/` (under `GROK_HOME` if you set it), in the folder for the AgentSentinel plugin.
- **Cursor:** `~/.cursor/plugins/cache/`, in the folder for the AgentSentinel plugin. Cursor has no session-start message, so look here or copy the path from a message.

The doctor confirms the hook is installed and turned on, and that each default rule blocks. For Hermes it looks in `HERMES_HOME` (or `~/.hermes`) and reads `plugins.enabled` and `plugins.disabled` from Hermes's `config.yaml`. After the next SDK release, `pipx install agentsentinel-sdk` gives the same commands the short name `agentsentinel-runtime`.

AgentSentinel blocks your agent from running the commands that change AgentSentinel itself (`allow-once`, `login`, `logout`, `telemetry`, `init`). This guards against mistakes. It is not a boundary against an agent that works around it. `allow-once`, `logout` and `telemetry on|off` also need you at an interactive terminal. Run these commands yourself.

Your agent gives each check 5 seconds. The plugin gives itself 4: a check that has not answered by then is stopped and the action is blocked with "AgentSentinel took too long to check this action, so it was blocked. Retry." That applies to every tool, reads included, and in every agent, including Codex and Grok Build, whose own timeouts would let the action through. A check that cannot run its rules (a typo in the policy file, a crash) lets plain reads and web fetches go ahead and blocks everything else, including any read of AgentSentinel's sign-in key. On Claude Code and Cursor the hook is also set to block the action if the plugin itself crashes or runs out of time.

## Hermes Agent

The Hermes plugin runs the rules inside Hermes itself, so it needs no separate Python and has no launcher. A blocked action shows the reason to the agent. An action that needs approval goes to Hermes's own approval prompt; if you deny it or the prompt times out, the action is blocked. Choosing "always" there allows that rule for that one tool only.

If you are signed in to AgentSentinel, an action that needs approval goes to your phone or Slack and waits up to 2 seconds for your answer. If you have not answered by then, it is blocked until you do, and the agent is told to retry. Hermes's own prompt is used only when AgentSentinel cannot be reached.

Hermes skips its prompt under `--yolo` and `/yolo`, with `approvals.mode: off`, and in cron jobs, single-query runs (`hermes chat -q`) and sessions on platforms with no user present. There, an action that needs approval is blocked instead of being let through. If you are signed in, it still goes to your phone or Slack. Versions of Hermes that do not report these modes get Hermes's own prompt, as before.

Hermes blocks the action if the plugin crashes or does not answer in time. The daily spend cap counts the tokens of the agent's own model calls, including cached prompt tokens, which it counts at the full input price. Hermes's background helper calls (such as title generation) are not counted.

The plugin adds `hermes agentsentinel status`, `login`, `logout`, `telemetry on|off|status` and `doctor`. They run inside Hermes, so you do not need the separate `agentsentinel-runtime` command. The full doctor is not part of the Hermes plugin: `hermes agentsentinel doctor` points you to `status` and to `hermes plugins list`, which shows whether the plugin is enabled.

## Requirements

- macOS or Linux.
- Python 3.9 or newer on your `PATH` (`python3` or `python`). The plugin runs it in isolated mode, so your own Python packages and environment variables never change how the rules run.
- Nothing else. No account is needed for local rules.

## What happens if Python is missing

The plugin fails closed. Without a usable Python, it still answers every tool call, using your agent's own deny format:

- Reads and web fetches are allowed, unchecked: without Python nothing inspects them, so even a read of AgentSentinel's sign-in key goes ahead. On Cursor, shell commands and MCP tool calls are always blocked until Python is installed; reads are allowed.
- Shell commands, file writes, MCP tools and anything it does not recognise are blocked, with the message "AgentSentinel needs Python 3.9+ to check this action, so it was blocked. Install Python 3.9 or newer."

Install Python 3.9 or newer and the full rules apply again. The same applies when `python3` is present but broken (for example a placeholder that only prompts you to install developer tools).

## Speed

The check is fast and local, whether or not the plugin folder is writable (compiled code is cached in AgentSentinel's own state folder).

## Privacy

Rules are evaluated on your machine. Nothing is sent anywhere unless you sign in to use hosted approvals or turn on anonymous install counts (`telemetry on`).

## Troubleshooting

Everything is blocked and `python` is the only interpreter you have? If it is Python 2, it cannot run the plugin and the plugin blocks (it fails closed). Install Python 3.9 or newer and make `python3` available on your `PATH`.
