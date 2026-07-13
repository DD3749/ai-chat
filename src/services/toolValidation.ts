import type { ToolCall } from '../types';
import type { ToolDefinition } from './toolsRegistry';

export const MAX_TOOL_CALL_ROUNDS = 3;

export interface ToolValidationResult {
  ok: boolean;
  args: Record<string, unknown>;
  error?: string;
}

export function parseToolArguments(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (isRecord(parsed)) return parsed;
  } catch {
    return {};
  }
  return {};
}

export function validateToolArguments(
  toolName: string,
  args: Record<string, unknown>,
  definitions: ToolDefinition[],
): ToolValidationResult {
  const toolDefinition = definitions.find((item) => item.function.name === toolName);
  if (!toolDefinition) {
    return { ok: false, args: {}, error: `Tool "${toolName}" is not registered.` };
  }

  const { properties, required } = toolDefinition.function.parameters;

  for (const key of required) {
    if (!(key in args)) {
      return { ok: false, args, error: `Missing required argument "${key}".` };
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const property = properties[key];
    if (!property) continue;
    if (!matchesJsonType(value, property.type)) {
      return {
        ok: false,
        args,
        error: `Argument "${key}" should be ${property.type}, got ${getJsonType(value)}.`,
      };
    }
  }

  return { ok: true, args };
}

export function recoverToolCallsFromText(
  content: string,
  createId: () => string = () => crypto.randomUUID(),
): ToolCall[] {
  const recovered: ToolCall[] = [];

  for (const value of extractJsonObjects(content)) {
    if (!isRecord(value)) continue;
    if (typeof value.name !== 'string' || !isRecord(value.arguments)) continue;

    recovered.push({
      id: createId(),
      name: value.name,
      arguments: JSON.stringify(value.arguments),
    });
  }

  return recovered;
}

function extractJsonObjects(text: string): unknown[] {
  const objects: unknown[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === '{') {
      if (depth === 0) start = index;
      depth += 1;
      continue;
    }

    if (char === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        try {
          objects.push(JSON.parse(text.slice(start, index + 1)) as unknown);
        } catch {
          // Ignore malformed JSON-like fragments emitted by local models.
        }
        start = -1;
      }
    }
  }

  return objects;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function matchesJsonType(value: unknown, expected: ToolDefinition['function']['parameters']['properties'][string]['type']): boolean {
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'object') return isRecord(value);
  return typeof value === expected;
}

function getJsonType(value: unknown): string {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}
