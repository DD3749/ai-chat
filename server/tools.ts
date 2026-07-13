import { z } from 'zod';
import type { MonitorEventStore } from './lib/monitorEventStore';

export type ToolName =
  | 'get_weather'
  | 'get_current_time'
  | 'get_monitor_snapshot';

interface JsonSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
}

export interface ServerToolDefinition {
  name: ToolName;
  description: string;
  parameters: JsonSchema;
}

const toolDefinitions: Record<ToolName, ServerToolDefinition> = {
  get_weather: {
    name: 'get_weather',
    description: 'Get current weather information for a city.',
    parameters: {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          description: 'City name, for example Beijing or Shanghai.',
        },
      },
      required: ['city'],
      additionalProperties: false,
    },
  },
  get_current_time: {
    name: 'get_current_time',
    description: 'Get the current server time.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
  get_monitor_snapshot: {
    name: 'get_monitor_snapshot',
    description: 'Get a recent AI Chat monitoring summary for incident diagnosis.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: ['number', 'null'],
          description: 'Maximum event count, or null to use the default.',
        },
      },
      required: ['limit'],
      additionalProperties: false,
    },
  },
};

export const SERVER_TOOL_NAMES = Object.freeze(
  Object.keys(toolDefinitions) as ToolName[],
);

export function selectServerTools(enabledNames: readonly ToolName[]) {
  return enabledNames.map((name) => toolDefinitions[name]);
}

export function toChatCompletionTools(enabledNames: readonly ToolName[]) {
  return selectServerTools(enabledNames).map((tool) => ({
    type: 'function' as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: true,
    },
  }));
}

export function toResponsesTools(enabledNames: readonly ToolName[]) {
  return selectServerTools(enabledNames).map((tool) => ({
    type: 'function' as const,
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
    strict: true,
  }));
}

const toolArgumentSchemas: Record<ToolName, z.ZodType<Record<string, unknown>>> = {
  get_weather: z.object({ city: z.string().trim().min(1).max(80) }).strict(),
  get_current_time: z.object({}).strict(),
  get_monitor_snapshot: z
    .object({ limit: z.number().int().min(1).max(60).nullable().default(null) })
    .strict(),
};

export function validateServerToolArguments(
  name: ToolName,
  args: unknown,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  const parsed = toolArgumentSchemas[name].safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((issue) => issue.message).join('; '),
    };
  }
  return { ok: true, args: parsed.data };
}

const weatherFallback: Record<string, string> = {
  北京: '晴，25°C，适合出行。',
  上海: '阴转小雨，22°C，建议带伞。',
  杭州: '雷阵雨，28°C，注意防雨。',
};

export async function executeServerTool(
  name: ToolName,
  args: Record<string, unknown>,
  workspaceId: string,
  monitorStore: MonitorEventStore,
): Promise<unknown> {
  if (name === 'get_current_time') {
    return { success: true, time: new Date().toISOString(), timezone: 'UTC' };
  }

  if (name === 'get_weather') {
    const city = String(args.city);
    return {
      success: true,
      source: 'demo-weather-adapter',
      city,
      weather: weatherFallback[city] ?? `${city}：多云，约 20°C。`,
    };
  }

  const limit = typeof args.limit === 'number' ? args.limit : 20;
  return {
    success: true,
    summary: await monitorStore.summary(workspaceId),
    recentEvents: await monitorStore.recent(workspaceId, limit),
  };
}
