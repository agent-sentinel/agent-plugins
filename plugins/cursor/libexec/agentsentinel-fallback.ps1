# No-Python fallback for bin/agentsentinel.cmd; same rules as the POSIX launcher's fallback.
# Every call is denied in the harness's own format: without Python nothing can be inspected.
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
$null = [Console]::In.ReadToEnd()
# No usable Python: nothing can be inspected, so every call is denied, reads included.
$nulls = '"rule_id": null, "limit": null, "remaining": null, "next_step": null'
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
