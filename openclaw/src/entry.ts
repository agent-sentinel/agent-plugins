/**
 * The plugin entry shape OpenClaw loads. Same result as `definePluginEntry` and
 * `emptyPluginConfigSchema` from `openclaw/plugin-sdk/plugin-entry` (openclaw 2026.12.7), kept
 * local so the plugin has no runtime dependency and needs nothing installed or fetched.
 */
import type { ConfigSchema, PluginApi } from "./types.js";

export type PluginEntry = {
  id: string;
  name: string;
  description: string;
  configSchema: ConfigSchema;
  register: (api: PluginApi) => void;
};

/** Accepts no config: `undefined` or an empty object. */
export function emptyPluginConfigSchema(): ConfigSchema {
  const error = (message: string) => ({ success: false, error: { issues: [{ path: [], message }] } });
  return {
    safeParse(value: unknown) {
      if (value === undefined) return { success: true, data: undefined };
      if (!value || typeof value !== "object" || Array.isArray(value)) return error("expected config object");
      if (Object.keys(value).length > 0) return error("config must be empty");
      return { success: true, data: value };
    },
    jsonSchema: { type: "object", additionalProperties: false, properties: {} },
  };
}

export function definePluginEntry(options: Omit<PluginEntry, "configSchema"> & { configSchema?: ConfigSchema }): PluginEntry {
  return {
    id: options.id,
    name: options.name,
    description: options.description,
    configSchema: options.configSchema ?? emptyPluginConfigSchema(),
    register: options.register,
  };
}
