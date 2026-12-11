# AgentSentinel for Hermes Agent

Caps what your agent can spend and blocks destructive actions. Free, local, no account.

AgentSentinel checks the tool calls your agent's hooks see, before they run. Common destructive commands, such as dropping a database table, force-pushing the main branch or deleting a data volume, are blocked. Payments, refunds and deploys wait for your approval, and Stripe and Shopify refunds, payouts and payments over US$50 in a single action are blocked. Everything else runs as normal. The rules run on your machine.

## Install

```sh
hermes plugins install agent-sentinel/agent-plugins/plugins/hermes --enable
```

Then start a new Hermes session. The plugin runs inside Hermes and uses Hermes's own Python.

## How it works here

The plugin registers a `pre_tool_call` hook that checks each tool call, and a `post_api_request` hook that counts the agent's model spend for the daily cap (US$10 by default). Actions that need approval go to Hermes's own approval prompt. Under `--yolo`, `approvals.mode: off`, cron jobs and other unattended runs, where Hermes would skip its prompt, those actions are blocked instead of let through. It adds `hermes agentsentinel status`, `login`, `logout` and `telemetry`. Details: https://docs.agentsentinel.dev/plugins/hermes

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
