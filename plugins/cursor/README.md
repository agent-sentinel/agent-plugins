# AgentSentinel for Cursor

Caps what your agent can spend and blocks destructive actions. Free, local, no account.

AgentSentinel checks the tool calls your agent's hooks see, before they run. Common destructive commands, such as dropping a database table, force-pushing the main branch or deleting a data volume, are blocked. Payments, refunds and deploys wait for your approval, and Stripe and Shopify refunds, payouts and payments over US$50 in a single action are blocked. Everything else runs as normal. The rules run on your machine.

## Install

Add `agent-sentinel/agent-plugins` in Cursor's plugin settings and install AgentSentinel, then restart Cursor. Requires macOS and Linux (Windows is not supported yet), with Python 3.9 or newer on `PATH`. Without a usable Python, every tool call is blocked until you install it.

## How it works here

Cursor hooks run the plugin's bundled launcher (`libexec/agentsentinel`) before shell commands, MCP tool calls and other tool calls Cursor reports to hooks. For MCP tools that need approval, the plugin asks Cursor to show its own prompt, which Cursor's documentation says it does for MCP calls (not yet confirmed in a live Cursor session). Other actions that need approval are blocked with an "allow once" command you run yourself in a terminal. The daily spend cap is not available, because Cursor does not report token usage to plugins. Details: https://docs.agentsentinel.dev/plugins/cursor

## Network and credentials

- Rules are evaluated on your machine. Installing makes no network calls, and nothing is sent anywhere unless you choose to.
- **Sign in (optional):** approvals can go to your phone or Slack. Signing in stores an AgentSentinel key in your AgentSentinel config folder (`~/.config/agentsentinel`), and the plugin then talks to AgentSentinel's own service. The agent is blocked from reading that key.
- **Install counts (off by default):** `telemetry on` sends three one-time events carrying only the event name, a random install ID, the marketplace, the agent's name and the plugin version: never a tool name, argument, path or command.
- No other credentials are read, and no other service is contacted.

## Limits

A best-effort guard against a careless or overeager agent, not a security boundary against a malicious one: an agent that can edit its own settings or environment can turn it off. The rules read each command and its arguments, not what it does once it runs, so they do not catch every way to destroy data (for example code run through `python -c`, or commands built from variables). The full list: https://docs.agentsentinel.dev/plugins/default-rules#what-the-rules-dont-see

`DROP TABLE` inside a string (for example a commit message) is blocked too, and so is `truncate` followed by a word in a shell command or database tool.

## More

- Documentation: https://docs.agentsentinel.dev/plugins/overview
- Default rules and how to change them: https://docs.agentsentinel.dev/plugins/default-rules
- Source and issues: https://github.com/agent-sentinel/agent-plugins
- License: MIT
