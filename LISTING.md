# AgentSentinel: marketplace listing copy

Shared copy for every marketplace listing of the AgentSentinel agent plugins. Use it verbatim, then add the per-marketplace lines below. Full documentation: https://docs.agentsentinel.dev/plugins/overview

## Name

`agentsentinel` (display name: AgentSentinel)

## One-liner

Caps what your agent can spend and blocks destructive actions. Free, local, no account.

## Description

AgentSentinel checks the tool calls your agent's hooks see, before they run. Common destructive commands, such as dropping a database table, force-pushing the main branch or deleting a data volume, are blocked. Payments, refunds and deploys wait for your approval, and Stripe and Shopify refunds, payouts and payments over US$50 in a single action are blocked. On agents that report their model usage, a daily spend cap (US$10 by default) pauses the agent once it is reached. Everything else runs as normal.

The rules are fast and run on your machine. The same rules apply in Claude Code, Codex, Cursor, Grok Build, Hermes Agent and OpenClaw. Sign in if you want approvals sent to your phone or Slack.

## Category

Security

## Platforms

macOS and Linux. Windows is not supported yet. Needs Python 3.9 or newer on `PATH` (Hermes Agent uses its own Python).

## Privacy

Rules are evaluated on your machine. Installing makes no network calls, and nothing is sent anywhere unless you sign in or turn on anonymous install counts (`telemetry on`). Install counts carry only the event name, a random install ID, the marketplace, the agent's name and the plugin version: never a tool name, argument, path or command.

## Honest limits

A best-effort guard against a careless or overeager agent, not a security boundary against a malicious one: an agent that can edit its own harness settings or environment can turn it off or point AgentSentinel at a different config or state folder. Blocking the agent from AgentSentinel's own commands guards against mistakes, not against an agent that works around it. Sign in for approvals decided outside the agent's reach. The rules read each command and its arguments, not what it does once it runs, so they do not catch every way to destroy data (for example code run through `python -c`, commands built from variables, or `git reset --hard`). The full list: https://docs.agentsentinel.dev/plugins/default-rules#what-the-rules-dont-see

## Per marketplace

| Marketplace | Install | Approvals | Daily spend cap |
| --- | --- | --- | --- |
| Claude Code | `claude plugin marketplace add agent-sentinel/agent-plugins`, then `claude plugin install agentsentinel@agentsentinel` | Claude Code's own prompt | Not available (Claude Code does not report token usage to plugins) |
| Codex | `codex plugin marketplace add agent-sentinel/agent-plugins`, then `codex plugin add agentsentinel@agentsentinel`, then trust the hooks in `/hooks` | Allow once from your terminal | On |
| Cursor | Add `agent-sentinel/agent-plugins` in Cursor's plugin settings and install AgentSentinel | MCP tools: Cursor's prompt, per Cursor's documentation (not yet confirmed in a live session). Allow once for the rest | Not available (Cursor does not report token usage to plugins) |
| Grok Build | `grok plugin marketplace add agent-sentinel/agent-plugins`, then `grok plugin install agentsentinel --trust` | Allow once from your terminal | Not available (Grok Build does not report token usage to plugins) |
| Hermes Agent | `hermes plugins install agent-sentinel/agent-plugins/plugins/hermes --enable` | Hermes's own prompt | On |
| OpenClaw (ClawHub) | `openclaw plugins install agentsentinel-openclaw --accept-capabilities` | An approval request in the chat the run came from | Opt in (needs `allowConversationAccess`) |

Known false positive, for every listing: `DROP TABLE` inside a string (for example a commit message or a search pattern) is blocked, and so is `truncate` followed by a word in a shell command or database tool (for example `git commit -m "truncate old logs"`).
