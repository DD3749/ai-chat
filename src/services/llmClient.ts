import type { AIProvider, Message, OpenAIAPIMode, ToolCall } from '../types';
import { startAIStreamTrace } from '@interview/sky-monitor-sdk';
import { useSettingStore } from '../stores/settingStore';
import { myTools, type ToolDefinition } from './toolsRegistry';
import {
  appendOpenAIToolCallDeltas,
  appendResponsesToolCallDeltas,
  collectOpenAIToolCalls,
  collectResponsesToolCalls,
  parseOllamaStreamLine,
  parseOpenAIStreamLine,
  parseResponsesStreamLine,
  splitStreamChunk,
  type OpenAIToolCallBuffer,
  type ResponsesToolCallBuffer,
} from './streamParser';

export interface ChatOptions {
  messages: Message[];
  signal?: AbortSignal;
  onUpdate?: (content: string) => void;
}

export interface ChatResult {
  content: string;
  tool_calls?: ToolCall[];
}

interface ProviderMessagePayload {
  role: Message['role'];
  content?: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

type ResponsesInputItem =
  | { role: 'user' | 'assistant' | 'system'; content: string }
  | { type: 'function_call'; call_id: string; name: string; arguments: string }
  | { type: 'function_call_output'; call_id: string; output: string };

interface ResponsesToolDefinition {
  type: 'function';
  name: string;
  description: string;
  parameters: ToolDefinition['function']['parameters'];
}

function toProviderMessages(messages: Message[]): ProviderMessagePayload[] {
  return messages.map((message): ProviderMessagePayload => {
    const base: ProviderMessagePayload = { role: message.role };
    if (message.content) base.content = message.content;
    if (message.role === 'assistant' && message.tool_calls) {
      base.tool_calls = message.tool_calls;
    }
    if (message.role === 'tool' && message.name) {
      base.tool_call_id = message.name;
    }
    return base;
  });
}

function toResponsesInput(messages: Message[]): ResponsesInputItem[] {
  const input: ResponsesInputItem[] = [];

  for (const message of messages) {
    if (message.role === 'tool' && message.name) {
      input.push({
        type: 'function_call_output',
        call_id: message.name,
        output: message.content,
      });
      continue;
    }

    if (message.role === 'assistant' && message.tool_calls) {
      for (const toolCall of message.tool_calls) {
        input.push({
          type: 'function_call',
          call_id: toolCall.id,
          name: toolCall.name,
          arguments: toolCall.arguments,
        });
      }
    }

    if (message.role !== 'tool' && message.content) {
      input.push({
        role: message.role === 'assistant' || message.role === 'system' ? message.role : 'user',
        content: message.content,
      });
    }
  }

  return input;
}

function toResponsesTools(tools: ToolDefinition[]): ResponsesToolDefinition[] {
  return tools.map((tool) => ({
    type: 'function',
    name: tool.function.name,
    description: tool.function.description,
    parameters: tool.function.parameters,
  }));
}

function closeStreamTraceOnError(
  streamTrace: ReturnType<typeof startAIStreamTrace>,
  err: unknown,
): void {
  if (err instanceof Error && err.name === 'AbortError') {
    streamTrace.abort();
    return;
  }
  streamTrace.fail(err);
}

export const llmClient = {
  async chat({ messages, signal, onUpdate }: ChatOptions): Promise<ChatResult> {
    const state = useSettingStore.getState();
    const provider = state.provider;
    const baseUrl = state.baseUrl[provider];
    const model = state.models[provider];

    if (state.connectionMode === 'production-proxy') {
      return this.streamProductionProxy(
        state.productionApiUrl,
        provider,
        state.apiMode.openai,
        model,
        messages,
        signal,
        onUpdate,
      );
    }

    if (provider === 'ollama') {
      return this.streamOllamaChat(baseUrl, model, toProviderMessages(messages), signal, onUpdate);
    }

    const apiKey = state.apiKeys[provider as 'openai' | 'deepseek'];
    if (!apiKey) {
      throw new Error(`请先在设置中配置 ${provider} 的 API Key`);
    }

    if (provider === 'openai' && state.apiMode.openai === 'responses') {
      return this.streamOpenAIResponses(baseUrl, model, apiKey, toResponsesInput(messages), signal, onUpdate);
    }

    return this.streamOpenAIChat(baseUrl, model, apiKey, toProviderMessages(messages), signal, onUpdate);
  },

  async streamProductionProxy(
    apiUrl: string,
    provider: AIProvider,
    apiMode: OpenAIAPIMode,
    model: string,
    messages: Message[],
    signal?: AbortSignal,
    onUpdate?: (content: string) => void,
  ): Promise<ChatResult> {
    const apiRoot = apiUrl.trim().replace(/\/$/, '');
    const endpoint = `${apiRoot}/api/ai/chat`;
    const streamTrace = startAIStreamTrace({
      provider: `gateway-${provider}`,
      model,
      endpoint,
    });

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          model,
          apiMode: provider === 'openai' ? apiMode : 'chat-completions',
          messages,
          enabledTools: myTools.map((tool) => tool.function.name),
        }),
        signal,
      });
      streamTrace.markResponse(response.status);

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string; traceId?: string }
          | null;
        const reason = payload?.error ?? `HTTP_${response.status}`;
        const traceId = payload?.traceId ? ` (trace: ${payload.traceId})` : '';
        throw new Error(`AI 网关请求失败：${reason}${traceId}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('AI 网关响应体为空');

      const decoder = new TextDecoder();
      let fullText = '';
      let buffer = '';
      const openAIToolCalls: OpenAIToolCallBuffer = {};
      const responsesToolCalls: ResponsesToolCallBuffer = {};

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        streamTrace.recordChunk(value);
        const next = splitStreamChunk(buffer, decoder.decode(value, { stream: true }));
        buffer = next.remainder;

        for (const line of next.lines) {
          try {
            if (provider === 'ollama') {
              const parsed = parseOllamaStreamLine(line);
              if (!parsed) continue;
              if (parsed.content) {
                fullText += parsed.content;
                onUpdate?.(fullText);
              }
              if (parsed.toolCalls) {
                streamTrace.complete();
                return { content: fullText, tool_calls: parsed.toolCalls };
              }
              continue;
            }

            if (provider === 'openai' && apiMode === 'responses') {
              const parsed = parseResponsesStreamLine(line);
              if (!parsed || parsed.done) continue;
              if (parsed.content) {
                fullText += parsed.content;
                onUpdate?.(fullText);
              }
              appendResponsesToolCallDeltas(responsesToolCalls, parsed.toolCallDeltas);
              continue;
            }

            const parsed = parseOpenAIStreamLine(line);
            if (!parsed || parsed.done) continue;
            if (parsed.content) {
              fullText += parsed.content;
              onUpdate?.(fullText);
            }
            appendOpenAIToolCallDeltas(openAIToolCalls, parsed.toolCallDeltas);
          } catch {
            console.debug('Gateway stream line skipped');
          }
        }
      }

      streamTrace.complete();
      const collectedTools =
        provider === 'openai' && apiMode === 'responses'
          ? collectResponsesToolCalls(responsesToolCalls)
          : collectOpenAIToolCalls(openAIToolCalls);
      return collectedTools.length > 0
        ? { content: fullText, tool_calls: collectedTools }
        : { content: fullText };
    } catch (error) {
      closeStreamTraceOnError(streamTrace, error);
      throw error;
    }
  },

  async streamOllamaChat(
    baseUrl: string,
    model: string,
    messages: ProviderMessagePayload[],
    signal?: AbortSignal,
    onUpdate?: (content: string) => void,
  ): Promise<ChatResult> {
    const streamTrace = startAIStreamTrace({
      provider: 'ollama',
      model,
      endpoint: `${baseUrl}/api/chat`,
    });

    try {
      const response = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          tools: myTools,
        }),
        signal,
      });
      streamTrace.markResponse(response.status);

      if (!response.ok) throw new Error('Ollama 请求失败');

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Ollama response body is empty');

      const decoder = new TextDecoder();
      let fullText = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        streamTrace.recordChunk(value);
        const next = splitStreamChunk(buffer, decoder.decode(value, { stream: true }));
        buffer = next.remainder;

        for (const line of next.lines) {
          try {
            const parsed = parseOllamaStreamLine(line);
            if (!parsed) continue;
            if (parsed.content) {
              fullText += parsed.content;
              onUpdate?.(fullText);
            }
            if (parsed.toolCalls) {
              streamTrace.complete();
              return { content: fullText, tool_calls: parsed.toolCalls };
            }
          } catch {
            console.log('JSON Parse Skip:', line);
          }
        }
      }

      streamTrace.complete();
      return { content: fullText };
    } catch (err) {
      closeStreamTraceOnError(streamTrace, err);
      throw err;
    }
  },

  async streamOpenAIChat(
    baseUrl: string,
    model: string,
    apiKey: string,
    messages: ProviderMessagePayload[],
    signal?: AbortSignal,
    onUpdate?: (content: string) => void,
  ): Promise<ChatResult> {
    const streamTrace = startAIStreamTrace({
      provider: 'openai-compatible',
      model,
      endpoint: `${baseUrl}/chat/completions`,
    });

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          tools: myTools,
          tool_choice: 'auto',
        }),
        signal,
      });
      streamTrace.markResponse(response.status);

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`API 错误: ${response.status} - ${errText}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('API response body is empty');

      const decoder = new TextDecoder();
      let fullText = '';
      let buffer = '';
      const toolCallParams: OpenAIToolCallBuffer = {};

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        streamTrace.recordChunk(value);
        const next = splitStreamChunk(buffer, decoder.decode(value, { stream: true }));
        buffer = next.remainder;

        for (const line of next.lines) {
          const trimmed = line.trim();
          try {
            const parsed = parseOpenAIStreamLine(trimmed);
            if (!parsed || parsed.done) continue;
            if (parsed.content) {
              fullText += parsed.content;
              onUpdate?.(fullText);
            }
            if (parsed.toolCallDeltas.length > 0) {
              appendOpenAIToolCallDeltas(toolCallParams, parsed.toolCallDeltas);
            }
          } catch {
            console.log('SSE Parse Skip:', trimmed);
          }
        }
      }

      const collectedTools = collectOpenAIToolCalls(toolCallParams);
      streamTrace.complete();
      if (collectedTools.length > 0) {
        return { content: fullText, tool_calls: collectedTools };
      }

      return { content: fullText };
    } catch (err) {
      closeStreamTraceOnError(streamTrace, err);
      throw err;
    }
  },

  async streamOpenAIResponses(
    baseUrl: string,
    model: string,
    apiKey: string,
    input: ResponsesInputItem[],
    signal?: AbortSignal,
    onUpdate?: (content: string) => void,
  ): Promise<ChatResult> {
    const streamTrace = startAIStreamTrace({
      provider: 'openai-responses',
      model,
      endpoint: `${baseUrl}/responses`,
    });

    try {
      const response = await fetch(`${baseUrl}/responses`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input,
          stream: true,
          tools: toResponsesTools(myTools),
        }),
        signal,
      });
      streamTrace.markResponse(response.status);

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Responses API 错误: ${response.status} - ${errText}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Responses API response body is empty');

      const decoder = new TextDecoder();
      let fullText = '';
      let buffer = '';
      const toolCallParams: ResponsesToolCallBuffer = {};

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        streamTrace.recordChunk(value);
        const next = splitStreamChunk(buffer, decoder.decode(value, { stream: true }));
        buffer = next.remainder;

        for (const line of next.lines) {
          const trimmed = line.trim();
          try {
            const parsed = parseResponsesStreamLine(trimmed);
            if (!parsed || parsed.done) continue;
            if (parsed.content) {
              fullText += parsed.content;
              onUpdate?.(fullText);
            }
            if (parsed.toolCallDeltas.length > 0) {
              appendResponsesToolCallDeltas(toolCallParams, parsed.toolCallDeltas);
            }
          } catch {
            console.log('Responses SSE Parse Skip:', trimmed);
          }
        }
      }

      const collectedTools = collectResponsesToolCalls(toolCallParams);
      streamTrace.complete();
      if (collectedTools.length > 0) {
        return { content: fullText, tool_calls: collectedTools };
      }

      return { content: fullText };
    } catch (err) {
      closeStreamTraceOnError(streamTrace, err);
      throw err;
    }
  },
};
