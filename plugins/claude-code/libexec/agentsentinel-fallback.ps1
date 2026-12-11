# No-Python fallback for bin/agentsentinel.cmd; same rules as the POSIX launcher's fallback.
# Only reads and web are allowed; everything else is denied in the harness's own format.
$Msg = 'AgentSentinel needs Python 3.9+ to check this action, so it was blocked. Install Python 3.9 or newer.'
$sub = if ($args.Count -gt 0) { $args[0] } else { '' }
$harness = ''
for ($i = 0; $i -lt $args.Count; $i++) {
  if ($args[$i] -eq '--harness' -and $i + 1 -lt $args.Count) { $harness = $args[$i + 1] }
  elseif ($args[$i] -like '--harness=*') { $harness = $args[$i].Substring(10) }
}
if ($sub -eq 'usage') { exit 0 }
if ($sub -ne 'check') { [Console]::Error.WriteLine($Msg); exit 2 }
$known = @('claude-code', 'codex', 'cursor', 'grok-build', 'hermes', 'generic', 'openclaw')
if ($known -notcontains $harness) {
  [Console]::Error.WriteLine("agentsentinel: unknown or missing --harness; blocked. $Msg"); exit 2
}
$inputText = [Console]::In.ReadToEnd()
$names = [regex]::Matches($inputText, '"(?:tool_name|toolName|tool)"\s*:\s*"([^"]*)"') | ForEach-Object { $_.Groups[1].Value }
$allowlist = @('Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'read_file', 'search_files', 'read', 'web_fetch')
$allow = $true
if (-not $names) { $allow = $false }
# A key whose value was not read in full (split across lines) or is empty: deny.
$nkeys = [regex]::Matches($inputText, '"(?:tool_name|toolName|tool)"\s*:').Count
if (@($names).Count -ne $nkeys) { $allow = $false }
foreach ($n in $names) { if ([string]::IsNullOrWhiteSpace($n)) { $allow = $false } }
foreach ($n in $names) { if ($allowlist -cnotcontains $n) { $allow = $false } }
if ($inputText -match '"hook_event_name"\s*:\s*"before(Shell|MCP)Execution"') { $allow = $false }
$nulls = '"rule_id": null, "limit": null, "remaining": null, "next_step": null'
if ($allow) {
  # Cursor's failClosed hooks block on empty output; an empty object is "no opinion".
  if ($harness -eq 'cursor') { Write-Output '{}' }
  if ($harness -eq 'generic' -or $harness -eq 'openclaw') {
    Write-Output "{`"decision`": `"allow`", `"reason_code`": `"evaluation_failed`", `"message`": `"Allowed: a read.`", $nulls, `"warnings`": [`"$Msg`"]}"
  }
  exit 0
}
switch ($harness) {
  { $_ -in 'claude-code', 'codex' } {
    Write-Output "{`"hookSpecificOutput`": {`"hookEventName`": `"PreToolUse`", `"permissionDecision`": `"deny`", `"permissionDecisionReason`": `"$Msg`"}}" }
  'cursor' { Write-Output "{`"permission`": `"deny`", `"user_message`": `"$Msg`", `"agent_message`": `"$Msg`"}" }
  'grok-build' { Write-Output "{`"decision`": `"deny`", `"reason`": `"$Msg`"}"; exit 2 }
  'hermes' { Write-Output "{`"action`": `"block`", `"message`": `"$Msg`"}" }
  default {
    Write-Output "{`"decision`": `"deny`", `"reason_code`": `"evaluation_failed`", `"message`": `"$Msg`", $nulls, `"warnings`": []}" }
}
exit 0
