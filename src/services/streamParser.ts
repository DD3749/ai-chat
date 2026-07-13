import type { ToolCall } from '../types';

export interface StreamLines {
  lines: string[];
  remainder: string;
}

export interface OpenAIToolCallDelta {
  index: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

export type OpenAIToolCallBuffer = Record<
  number,
  { id?: string; name: string; arguments: string }
>;

export interface OpenAIStreamLine {
  done: boolean;
  content?: string;
  toolCallDeltas: OpenAIToolCallDelta[];
}

interface OpenAIStreamPayload {
  choices?: Array<{
    delta?: {
      content?: string;
      tool_calls?: OpenAIToolCallDelta[];
    };
  }>;
}

interface OllamaToolCallPayload {
  function?: {
    name?: string;
    arguments?: Record<string, unknown>;
  };
}

interface OllamaStreamPayload {
  message?: {
    content?: string;
    tool_calls?: OllamaToolCallPayload[];
  };
}

export interface OllamaStreamLine {
  content?: string;
  toolCalls?: ToolCall[];
}

export interface ResponsesToolCallDelta {
  key: string;
  id?: string;
  name?: string;
  arguments?: string;
}

export type ResponsesToolCallBuffer = Record<
  string,
  { id?: string; name: string; arguments: string }
>;

export interface ResponsesStreamLine {
  done: boolean;
  content?: string;
  toolCallDeltas: ResponsesToolCallDelta[];
}

interface ResponsesStreamPayload {
  type?: string;
  delta?: string;
  arguments?: string;
  item_id?: string;
  output_index?: number;
  item?: {
    id?: string;
    type?: string;
    call_id?: string;
    name?: string;
    arguments?: string;
  };
}

export function splitStreamChunk(previous: string, chunk: string): StreamLines {
  const parts = (previous + chunk).split('\n');
  const remainder = parts.pop() ?? '';
  return { lines: parts, remainder };
}

export function parseOpenAIStreamLine(line: string): OpenAIStreamLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed === 'data: [DONE]') {
    return { done: true, toolCallDeltas: [] };
  }
  if (!trimmed.startsWith('data: ')) return null;

  const payload = JSON.parse(trimmed.slice(6)) as OpenAIStreamPayload;
  const delta = payload.choices?.[0]?.delta;

  return {
    done: false,
    content: delta?.content,
    toolCallDeltas: delta?.tool_calls ?? [],
  };
}

export function appendOpenAIToolCallDeltas(
  buffer: OpenAIToolCallBuffer,
  deltas: OpenAIToolCallDelta[],
): void {
  for (const delta of deltas) {
    if (!buffer[delta.index]) {
      buffer[delta.index] = { id: delta.id, name: '', arguments: '' };
    }
    if (delta.id) {
      buffer[delta.index].id = delta.id;
    }
    if (delta.function?.name) {
      buffer[delta.index].name = delta.function.name;
    }
    if (delta.function?.arguments) {
      buffer[delta.index].arguments += delta.function.arguments;
    }
  }
}

export function collectOpenAIToolCalls(
  buffer: OpenAIToolCallBuffer,
  createId: () => string = () => crypto.randomUUID(),
): ToolCall[] {
  return Object.values(buffer)
    .filter((toolCall) => toolCall.name.trim().length > 0)
    .map((toolCall) => ({
      id: toolCall.id || createId(),
      name: toolCall.name,
      arguments: toolCall.arguments || '{}',
    }));
}

export function parseOllamaStreamLine(
  line: string,
  createId: () => string = () => crypto.randomUUID(),
): OllamaStreamLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const payload = JSON.parse(trimmed) as OllamaStreamPayload;
  const content = payload.message?.content;
  const toolCalls = payload.message?.tool_calls?.map((toolCall) => ({
    id: createId(),
    name: toolCall.function?.name || 'unknown_tool',
    arguments: JSON.stringify(toolCall.function?.arguments ?? {}),
  }));

  if (!content && !toolCalls) return null;
  return { content, toolCalls };
}

export function parseResponsesStreamLine(line: string): ResponsesStreamLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed === 'data: [DONE]') {
    return { done: true, toolCallDeltas: [] };
  }
  if (!trimmed.startsWith('data: ')) return null;

  const payload = JSON.parse(trimmed.slice(6)) as ResponsesStreamPayload;
  const toolCallDeltas: ResponsesToolCallDelta[] = [];

  if (payload.type === 'response.output_text.delta') {
    return { done: false, content: payload.delta, toolCallDeltas };
  }

  if (payload.type === 'response.output_item.added' || payload.type === 'response.output_item.done') {
    const item = payload.item;
    if (item?.type === 'function_call') {
      toolCallDeltas.push({
        key: item.id ?? String(payload.output_index ?? toolCallDeltas.length),
        id: item.call_id ?? item.id,
        name: item.name,
        arguments: item.arguments,
      });
    }
  }

  if (
    payload.type === 'response.function_call_arguments.delta' ||
    payload.type === 'response.function_call_arguments.done'
  ) {
    toolCallDeltas.push({
      key: payload.item_id ?? String(payload.output_index ?? 0),
      arguments: payload.delta ?? payload.arguments ?? '',
    });
  }

  return {
    done: payload.type === 'response.completed',
    toolCallDeltas,
  };
}

export function appendResponsesToolCallDeltas(
  buffer: ResponsesToolCallBuffer,
  deltas: ResponsesToolCallDelta[],
): void {
  for (const delta of deltas) {
    if (!buffer[delta.key]) {
      buffer[delta.key] = { id: delta.id, name: '', arguments: '' };
    }
    if (delta.id) {
      buffer[delta.key].id = delta.id;
    }
    if (delta.name) {
      buffer[delta.key].name = delta.name;
    }
    if (delta.arguments) {
      buffer[delta.key].arguments += delta.arguments;
    }
  }
}

export function collectResponsesToolCalls(
  buffer: ResponsesToolCallBuffer,
  createId: () => string = () => crypto.randomUUID(),
): ToolCall[] {
  return Object.values(buffer)
    .filter((toolCall) => toolCall.name.trim().length > 0)
    .map((toolCall) => ({
      id: toolCall.id || createId(),
      name: toolCall.name,
      arguments: toolCall.arguments || '{}',
    }));
}
