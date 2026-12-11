# AgentSentinel for OpenClaw

Caps what your agent can spend and blocks destructive actions. Free, local, no account.

AgentSentinel checks every tool call your OpenClaw agent makes before it runs. Common destructive
commands such as dropping a database table or deleting a data volume are blocked. Payments,
refunds and transfers over your limit are blocked, and the ones under it wait for your approval
in the chat you are already using. Everything else runs as normal.

The check runs on your machine. Nothing is sent anywhere unless you sign in or turn on
telemetry, and installing the plugin makes no network calls.

## Requirements

- macOS or Linux
- OpenClaw 2026.12.7 or newer
- Python 3.9 or newer on your `PATH` (the check itself is a small bundled Python program). Without it, every tool call is blocked until you install it.

## Install

```sh
openclaw plugins install agentsentinel-openclaw --accept-capabilities
```

OpenClaw asks you to accept the plugin's capabilities: it registers a trusted tool policy, which
lets it see each tool call before other plugins can change it. The install enables the plugin
for you. If you manage `openclaw.json` yourself, keep it explicitly enabled:

```json
{ "plugins": { "entries": { "agentsentinel": { "enabled": true } } } }
```

Restart the Gateway after installing. To confirm it loaded:

```sh
openclaw plugins inspect agentsentinel --runtime
```

## What you will see

- **Allowed:** nothing. The tool runs.
- **Blocked:** the tool call fails with a short reason, for example
  `Blocked: exec would drop a database table (sql-drop).`
- **Needs approval:** OpenClaw shows an approval request titled "AgentSentinel" in the
  channel or app the run came from (Telegram, WhatsApp, Slack, Discord, the Control UI and the
  others OpenClaw supports). You can allow it once or deny it. If nobody answers within five
  minutes, the call is blocked. AgentSentinel never approves anything on its own.

## Unattended runs

Cron jobs and other runs that nobody started from a chat have no one to ask. When such a run
reaches a call that needs approval, AgentSentinel blocks it and says so. OpenClaw itself also
blocks plugin approvals it cannot route to a person, for example in non-interactive CLI runs.

Sign in with `openclaw agentsentinel login` if you want approvals for unattended runs sent to
your phone instead.

### Runs through the Codex harness

When OpenClaw runs your agent through the Codex harness with Codex approvals in report mode,
OpenClaw does not show AgentSentinel's approval request right away. It waits for Codex to ask for
approval of the same tool call and shows the request then. If your Codex approval settings let
that call run without asking, AgentSentinel's request is never shown, and the call can run
without your approval. Blocked calls are still blocked. For runs where AgentSentinel should be
able to ask you, keep Codex set to ask for approval of the tools those calls use.

## Spend tracking

Per-call limits (for example the largest refund one call may issue) work out of the box. Model
spend tracking needs OpenClaw to share token usage with the plugin, which OpenClaw only does when
you allow it:

```json
{
  "plugins": {
    "entries": {
      "agentsentinel": { "enabled": true, "hooks": { "allowConversationAccess": true } }
    }
  }
}
```

Restart the Gateway after changing this setting: the plugin decides whether to track spend when
the Gateway starts. The plugin reads only the model name and the token counts.

## If the check fails

If the check cannot run, crashes, takes longer than five seconds or gives an answer it cannot
read, the plugin decides safely on its own: reads and web fetches go ahead with a warning in the
Gateway log, and everything else is blocked with a message asking you to retry.

## Limits

- OpenClaw does not tell plugins the working directory of a command. Commands whose risk depends
  on where they run, such as `rm -rf` on a relative path, ask for approval rather than being
  judged by location.
- AgentSentinel checks the tool call as the agent made it. If another plugin's hook rewrites the
  call's arguments, OpenClaw runs the rewritten call without checking it again.
- AgentSentinel's hook runs before other plugins' hooks, and OpenClaw keeps the first approval
  request a call gets, so another plugin cannot replace AgentSentinel's request with its own. The
  exception is another plugin that also claims the highest possible priority: OpenClaw then runs
  the two in no guaranteed order, and AgentSentinel's request can be replaced by the other
  plugin's. A block from AgentSentinel always stands.
- Windows is not supported yet.

## Commands

```sh
openclaw agentsentinel status      # active rules, today's spend, sign-in and telemetry
openclaw agentsentinel doctor      # self-test the rules on this machine
openclaw agentsentinel login       # sign in (opens a browser; --no-browser prints a link)
openclaw agentsentinel logout
openclaw agentsentinel telemetry on|off|status
```

## Uninstall

```sh
openclaw plugins uninstall agentsentinel
```

## License

MIT
