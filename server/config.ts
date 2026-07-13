import { resolve } from 'node:path';
import { z } from 'zod';

const booleanFromEnv = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: booleanFromEnv,
  CORS_ORIGINS: z.string().default('http://127.0.0.1:5173,http://localhost:5173'),
  AUTH_MODE: z.enum(['demo', 'local']).default('demo'),
  ALLOW_INSECURE_DEMO_AUTH: booleanFromEnv,
  SESSION_SECRET: z.string().optional(),
  SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(604800).default(28800),
  BOOTSTRAP_ADMIN_EMAIL: z.string().email().default('admin@example.com'),
  BOOTSTRAP_ADMIN_PASSWORD_HASH: z.string().optional(),
  BOOTSTRAP_WORKSPACE_ID: z.string().min(3).max(80).default('workspace_demo'),
  AI_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(10000).default(20),
  AI_DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1000).default(100000),
  AI_MAX_MESSAGES: z.coerce.number().int().min(1).max(500).default(80),
  AI_MAX_PROMPT_TOKENS: z.coerce.number().int().min(100).default(32000),
  UPSTREAM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(120000),
  MOCK_LLM: booleanFromEnv,
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_MODELS: z.string().default('gpt-5.6'),
  OPENAI_API_MODE: z.enum(['chat-completions', 'responses']).default('responses'),
  DEEPSEEK_API_KEY: z.string().optional(),
  DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com/v1'),
  DEEPSEEK_MODELS: z.string().default('deepseek-chat'),
  OLLAMA_BASE_URL: z.string().url().default('http://127.0.0.1:11434'),
  OLLAMA_MODELS: z.string().default('qwen2.5-coder:7b'),
  AUDIT_LOG_PATH: z.string().default('data/audit.jsonl'),
  MONITOR_STORE_PATH: z.string().default('data/monitor-events.jsonl'),
  KNOWLEDGE_STORE_PATH: z.string().default('data/knowledge.json'),
  KNOWLEDGE_MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(10 * 1024 * 1024).default(1048576),
  KNOWLEDGE_MAX_FILES_PER_WORKSPACE: z.coerce.number().int().min(1).max(10000).default(100),
  SERVE_STATIC: booleanFromEnv,
  STATIC_DIR: z.string().default('dist'),
  METRICS_TOKEN: z.string().optional(),
  TOOL_CAPABILITY_SECRET: z.string().optional(),
  EPHEMERAL_STORES: booleanFromEnv,
});

export type RuntimeEnv = z.input<typeof envSchema>;

export interface ProviderRuntimeConfig {
  baseUrl: string;
  apiKey?: string;
  models: ReadonlySet<string>;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  logLevel: string;
  trustProxy: boolean;
  corsOrigins: ReadonlySet<string>;
  authMode: 'demo' | 'local';
  sessionSecret: string;
  sessionTtlSeconds: number;
  bootstrapAdminEmail: string;
  bootstrapAdminPasswordHash?: string;
  bootstrapWorkspaceId: string;
  aiRequestsPerMinute: number;
  aiDailyTokenBudget: number;
  aiMaxMessages: number;
  aiMaxPromptTokens: number;
  upstreamTimeoutMs: number;
  mockLlm: boolean;
  openaiApiMode: 'chat-completions' | 'responses';
  providers: {
    openai: ProviderRuntimeConfig;
    deepseek: ProviderRuntimeConfig;
    ollama: ProviderRuntimeConfig;
  };
  auditLogPath: string;
  monitorStorePath: string;
  knowledgeStorePath: string;
  knowledgeMaxFileBytes: number;
  knowledgeMaxFilesPerWorkspace: number;
  serveStatic: boolean;
  staticDir: string;
  metricsToken?: string;
  toolCapabilitySecret: string;
  ephemeralStores: boolean;
}

const splitCsv = (value: string): string[] =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.parse(env);
  const isProduction = parsed.NODE_ENV === 'production';

  if (isProduction && parsed.AUTH_MODE === 'demo' && !parsed.ALLOW_INSECURE_DEMO_AUTH) {
    throw new Error('AUTH_MODE=demo is disabled in production. Configure AUTH_MODE=local.');
  }

  if (isProduction && (!parsed.SESSION_SECRET || parsed.SESSION_SECRET.length < 32)) {
    throw new Error('SESSION_SECRET must contain at least 32 characters in production.');
  }

  if (isProduction && parsed.AUTH_MODE === 'local' && !parsed.BOOTSTRAP_ADMIN_PASSWORD_HASH) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD_HASH is required when AUTH_MODE=local.');
  }

  if (isProduction && (!parsed.METRICS_TOKEN || parsed.METRICS_TOKEN.length < 24)) {
    throw new Error('METRICS_TOKEN must contain at least 24 characters in production.');
  }

  if (isProduction && (!parsed.TOOL_CAPABILITY_SECRET || parsed.TOOL_CAPABILITY_SECRET.length < 32)) {
    throw new Error('TOOL_CAPABILITY_SECRET must contain at least 32 characters in production.');
  }

  const sessionSecret =
    parsed.SESSION_SECRET ?? 'local-development-only-secret-change-me';

  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
    trustProxy: parsed.TRUST_PROXY,
    corsOrigins: new Set(splitCsv(parsed.CORS_ORIGINS)),
    authMode: parsed.AUTH_MODE,
    sessionSecret,
    sessionTtlSeconds: parsed.SESSION_TTL_SECONDS,
    bootstrapAdminEmail: parsed.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(),
    bootstrapAdminPasswordHash: parsed.BOOTSTRAP_ADMIN_PASSWORD_HASH,
    bootstrapWorkspaceId: parsed.BOOTSTRAP_WORKSPACE_ID,
    aiRequestsPerMinute: parsed.AI_REQUESTS_PER_MINUTE,
    aiDailyTokenBudget: parsed.AI_DAILY_TOKEN_BUDGET,
    aiMaxMessages: parsed.AI_MAX_MESSAGES,
    aiMaxPromptTokens: parsed.AI_MAX_PROMPT_TOKENS,
    upstreamTimeoutMs: parsed.UPSTREAM_TIMEOUT_MS,
    mockLlm: parsed.MOCK_LLM,
    openaiApiMode: parsed.OPENAI_API_MODE,
    providers: {
      openai: {
        baseUrl: parsed.OPENAI_BASE_URL.replace(/\/$/, ''),
        apiKey: parsed.OPENAI_API_KEY,
        models: new Set(splitCsv(parsed.OPENAI_MODELS)),
      },
      deepseek: {
        baseUrl: parsed.DEEPSEEK_BASE_URL.replace(/\/$/, ''),
        apiKey: parsed.DEEPSEEK_API_KEY,
        models: new Set(splitCsv(parsed.DEEPSEEK_MODELS)),
      },
      ollama: {
        baseUrl: parsed.OLLAMA_BASE_URL.replace(/\/$/, ''),
        models: new Set(splitCsv(parsed.OLLAMA_MODELS)),
      },
    },
    auditLogPath: resolve(parsed.AUDIT_LOG_PATH),
    monitorStorePath: resolve(parsed.MONITOR_STORE_PATH),
    knowledgeStorePath: resolve(parsed.KNOWLEDGE_STORE_PATH),
    knowledgeMaxFileBytes: parsed.KNOWLEDGE_MAX_FILE_BYTES,
    knowledgeMaxFilesPerWorkspace: parsed.KNOWLEDGE_MAX_FILES_PER_WORKSPACE,
    serveStatic: parsed.SERVE_STATIC,
    staticDir: resolve(parsed.STATIC_DIR),
    metricsToken: parsed.METRICS_TOKEN,
    toolCapabilitySecret: parsed.TOOL_CAPABILITY_SECRET ?? sessionSecret,
    ephemeralStores: parsed.EPHEMERAL_STORES,
  };
}
