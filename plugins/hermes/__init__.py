"""AgentSentinel for Hermes Agent: local spend and safety rules on every tool call.

The rules run in this process from the bundled copy in ``vendor/``. If that copy cannot be
loaded, reads and web lookups without an amount still run and everything else is blocked.
"""
from __future__ import annotations

_READS = frozenset({"read_file", "search_files", "web_search", "web_extract"})
_VALUE_KEYS = frozenset({"amount", "value", "price", "total"})
_BROKEN = (
    "Blocked: AgentSentinel could not load its rules, so it blocked {tool}. "
    "Reinstall the agentsentinel plugin."
)
_core = []


def _load():
    """The bundled in-process hooks, or None when the bundled copy cannot be imported."""
    if not _core:
        try:
            from .vendor.agentsentinel_local import hermes_plugin
        except Exception:  # noqa: BLE001 - a broken bundle must fail closed, not crash Hermes
            hermes_plugin = None
        _core.append(hermes_plugin)
    return _core[0]


def _fallback(tool_name, args):
    has_value = isinstance(args, dict) and any(str(k).lower() in _VALUE_KEYS for k in args)
    if tool_name in _READS and not has_value:
        return None
    return {"action": "block", "message": _BROKEN.format(tool=tool_name or "this call")}


def _pre_tool_call(tool_name="", args=None, **kwargs):
    core = _load()
    if core is None:
        return _fallback(tool_name, args)
    return core.pre_tool_call(tool_name, args, **kwargs)


def _post_api_request(**kwargs):
    core = _load()
    if core is not None:
        core.post_api_request(**kwargs)


def register(ctx):
    core = _load()  # import the rules now, not on the first tool call
    ctx.register_hook("pre_tool_call", _pre_tool_call)
    ctx.register_hook("post_api_request", _post_api_request)
    if core is not None:
        core.attach(ctx)  # `hermes agentsentinel <command>`, where this Hermes supports it
