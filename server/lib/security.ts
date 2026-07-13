import { createHash } from 'node:crypto';

const sensitivePatterns: RegExp[] = [
  /bearer\s+[a-z0-9._-]+/gi,
  /sk-[a-z0-9_-]{12,}/gi,
  /\b[a-z0-9_-]{20,}\.[a-z0-9_-]{20,}\.[a-z0-9_-]{20,}\b/gi,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,
  /(?:\+?86[-\s]?)?1[3-9]\d{9}/g,
];

export function redactSensitiveText(value: string): string {
  return sensitivePatterns.reduce(
    (current, pattern) => current.replace(pattern, '[REDACTED]'),
    value,
  );
}

const sensitiveKeys = new Set([
  'authorization',
  'cookie',
  'password',
  'secret',
  'token',
  'apikey',
  'api_key',
  'access_token',
  'x-api-key',
]);

export function sanitizeUnknown(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]';
  if (typeof value === 'string') return redactSensitiveText(value).slice(0, 10_000);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => sanitizeUnknown(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, 100)
        .map(([key, item]) => [
          key,
          sensitiveKeys.has(key) || sensitiveKeys.has(key.toLowerCase())
            ? '[REDACTED]'
            : sanitizeUnknown(item, depth + 1),
        ]),
    );
  }
  return String(value).slice(0, 1_000);
}

export function estimateTokens(text: string): number {
  let asciiCharacters = 0;
  let nonAsciiCharacters = 0;
  for (const character of text) {
    if (character.codePointAt(0)! <= 0x7f) asciiCharacters += 1;
    else nonAsciiCharacters += 1;
  }
  return Math.max(1, Math.ceil(asciiCharacters / 4) + nonAsciiCharacters);
}

export function estimateMessageTokens(messages: Array<{
  content?: string;
  name?: string;
  tool_calls?: Array<{ name?: string; arguments?: string }>;
}>): number {
  return messages.reduce((total, message) => {
    const toolText = (message.tool_calls ?? [])
      .map((toolCall) => `${toolCall.name ?? ''}${toolCall.arguments ?? ''}`)
      .join('');
    return total + estimateTokens(`${message.name ?? ''}${message.content ?? ''}${toolText}`);
  }, 0);
}

export function createSafePreview(messages: Array<{ content?: string }>, maxLength = 500): string {
  const text = messages
    .map((message) => message.content ?? '')
    .filter(Boolean)
    .join('\n')
    .slice(0, maxLength);
  return redactSensitiveText(text);
}

export function stableHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

interface WindowEntry {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly entries = new Map<string, WindowEntry>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  consume(key: string, now = Date.now()): { allowed: boolean; retryAfterMs: number } {
    const cutoff = now - this.windowMs;
    const timestamps = (this.entries.get(key)?.timestamps ?? []).filter(
      (timestamp) => timestamp > cutoff,
    );

    if (timestamps.length >= this.limit) {
      return {
        allowed: false,
        retryAfterMs: Math.max(1, timestamps[0] + this.windowMs - now),
      };
    }

    timestamps.push(now);
    this.entries.set(key, { timestamps });
    return { allowed: true, retryAfterMs: 0 };
  }
}

interface DailyUsage {
  day: string;
  tokens: number;
}

export class DailyTokenQuota {
  private readonly usage = new Map<string, DailyUsage>();

  constructor(private readonly limit: number) {}

  consume(key: string, tokens: number, now = new Date()): { allowed: boolean; remaining: number } {
    const day = now.toISOString().slice(0, 10);
    const current = this.usage.get(key);
    const used = current?.day === day ? current.tokens : 0;

    if (used + tokens > this.limit) {
      return { allowed: false, remaining: Math.max(0, this.limit - used) };
    }

    const next = used + tokens;
    this.usage.set(key, { day, tokens: next });
    return { allowed: true, remaining: this.limit - next };
  }
}
