import type { AIProvider, Message, OpenAIAPIMode } from '../types';
import type { ToolDefinition } from './toolsRegistry';

export interface AIProxyRequest {
  userId: string;
  workspaceId: string;
  provider: AIProvider;
  model: string;
  apiMode?: OpenAIAPIMode;
  messages: Message[];
  tools?: ToolDefinition[];
}

export interface AIProxyPolicy {
  allowedModels: Partial<Record<AIProvider, string[]>>;
  maxPromptTokens: number;
  maxMessages: number;
  requireWorkspace: boolean;
  bannedToolNames: string[];
  highRiskToolNames: string[];
}

export interface AIProxyValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  estimatedPromptTokens: number;
}

export interface AIProxySafePayload {
  userId: string;
  workspaceId: string;
  provider: AIProvider;
  model: string;
  apiMode?: OpenAIAPIMode;
  messages: Message[];
  tools?: ToolDefinition[];
}

export interface AIRequestAuditRecord {
  requestId: string;
  userId: string;
  workspaceId: string;
  provider: AIProvider;
  model: string;
  apiMode?: OpenAIAPIMode;
  estimatedPromptTokens: number;
  messageCount: number;
  toolNames: string[];
  sanitizedPreview: string;
  createdAt: number;
}

export const DEFAULT_AI_PROXY_POLICY: AIProxyPolicy = {
  allowedModels: {
    ollama: ['qwen2.5-coder:7b'],
    openai: ['gpt-4o-mini'],
    deepseek: ['deepseek-chat'],
  },
  maxPromptTokens: 16_000,
  maxMessages: 40,
  requireWorkspace: true,
  bannedToolNames: ['run_shell', 'delete_file', 'send_email'],
  highRiskToolNames: ['get_monitor_snapshot'],
};

const sensitivePatterns = [
  /\bsk-[a-zA-Z0-9_-]{12,}\b/g,
  /\bBearer\s+[a-zA-Z0-9._-]+\b/gi,
  /\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/g,
  /([A-Z0-9._%+-]+)@([A-Z0-9.-]+\.[A-Z]{2,})/gi,
  /\b1[3-9]\d{9}\b/g,
];

export function redactSensitiveText(text: string): string {
  return sensitivePatterns.reduce(
    (current, pattern) => current.replace(pattern, '[REDACTED]'),
    text,
  );
}

export function estimatePromptTokens(messages: Pick<Message, 'content'>[]): number {
  const chars = messages.reduce((total, message) => total + message.content.length, 0);
  return Math.ceil(chars / 4);
}

export function validateAIProxyRequest(
  request: AIProxyRequest,
  policy: AIProxyPolicy = DEFAULT_AI_PROXY_POLICY,
): AIProxyValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const estimatedPromptTokens = estimatePromptTokens(request.messages);

  if (!request.userId.trim()) {
    errors.push('Missing userId.');
  }

  if (policy.requireWorkspace && !request.workspaceId.trim()) {
    errors.push('Missing workspaceId.');
  }

  const allowedModels = policy.allowedModels[request.provider] ?? [];
  if (allowedModels.length > 0 && !allowedModels.includes(request.model)) {
    errors.push(`Model "${request.model}" is not allowed for provider "${request.provider}".`);
  }

  if (request.messages.length > policy.maxMessages) {
    errors.push(`Message count ${request.messages.length} exceeds limit ${policy.maxMessages}.`);
  }

  if (estimatedPromptTokens > policy.maxPromptTokens) {
    errors.push(`Estimated prompt tokens ${estimatedPromptTokens} exceeds limit ${policy.maxPromptTokens}.`);
  }

  for (const tool of request.tools ?? []) {
    const toolName = tool.function.name;
    if (policy.bannedToolNames.includes(toolName)) {
      errors.push(`Tool "${toolName}" is banned by policy.`);
    }
    if (policy.highRiskToolNames.includes(toolName)) {
      warnings.push(`Tool "${toolName}" requires user confirmation and server audit.`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    estimatedPromptTokens,
  };
}

export function buildAIProxySafePayload(request: AIProxyRequest): AIProxySafePayload {
  return {
    userId: request.userId,
    workspaceId: request.workspaceId,
    provider: request.provider,
    model: request.model,
    apiMode: request.apiMode,
    messages: request.messages,
    tools: request.tools,
  };
}

export function createAIRequestAuditRecord(
  request: AIProxyRequest,
  requestId = createRequestId(),
): AIRequestAuditRecord {
  const preview = request.messages
    .slice(-3)
    .map((message) => `${message.role}: ${message.content}`)
    .join('\n');

  return {
    requestId,
    userId: request.userId,
    workspaceId: request.workspaceId,
    provider: request.provider,
    model: request.model,
    apiMode: request.apiMode,
    estimatedPromptTokens: estimatePromptTokens(request.messages),
    messageCount: request.messages.length,
    toolNames: (request.tools ?? []).map((tool) => tool.function.name),
    sanitizedPreview: redactSensitiveText(preview).slice(0, 1200),
    createdAt: Date.now(),
  };
}

function createRequestId(): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (randomUUID) return `ai_req_${randomUUID()}`;
  return `ai_req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}
