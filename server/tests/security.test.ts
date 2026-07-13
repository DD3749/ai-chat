import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DailyTokenQuota,
  estimateMessageTokens,
  estimateTokens,
  redactSensitiveText,
  sanitizeUnknown,
  SlidingWindowRateLimiter,
} from '../lib/security';
import { loadConfig } from '../config';

test('redacts provider keys, bearer tokens, emails and phone numbers', () => {
  const source = 'Bearer abc.def_123 sk-this-is-a-secret-key user@example.com 13800138000';
  const output = redactSensitiveText(source);
  assert.equal(output.includes('sk-this-is-a-secret-key'), false);
  assert.equal(output.includes('user@example.com'), false);
  assert.equal(output.includes('13800138000'), false);
  assert.deepEqual(sanitizeUnknown({ ApiKey: 'secret-value' }), { ApiKey: '[REDACTED]' });
});

test('token estimates include non-ASCII text and tool-call arguments', () => {
  assert.equal(estimateTokens('abcdefgh'), 2);
  assert.equal(estimateTokens('中文测试'), 4);
  assert.ok(estimateMessageTokens([{
    content: '',
    tool_calls: [{ name: 'search', arguments: 'x'.repeat(400) }],
  }]) >= 100);
});

test('sliding-window limiter returns retry delay after the limit', () => {
  const limiter = new SlidingWindowRateLimiter(2, 1_000);
  assert.equal(limiter.consume('user', 1_000).allowed, true);
  assert.equal(limiter.consume('user', 1_100).allowed, true);
  const denied = limiter.consume('user', 1_200);
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 800);
  assert.equal(limiter.consume('user', 2_100).allowed, true);
});

test('daily token quota resets on a new UTC day', () => {
  const quota = new DailyTokenQuota(100);
  assert.deepEqual(quota.consume('user', 60, new Date('2026-07-13T01:00:00Z')), {
    allowed: true,
    remaining: 40,
  });
  assert.equal(quota.consume('user', 41, new Date('2026-07-13T02:00:00Z')).allowed, false);
  assert.equal(quota.consume('user', 90, new Date('2026-07-14T01:00:00Z')).allowed, true);
});

test('production configuration fails closed without auth, session and metrics secrets', () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: 'production' }),
    /AUTH_MODE=demo is disabled/,
  );
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      AUTH_MODE: 'local',
      SESSION_SECRET: 'a'.repeat(32),
      BOOTSTRAP_ADMIN_PASSWORD_HASH: 'hash',
    }),
    /METRICS_TOKEN/,
  );
  assert.throws(
    () => loadConfig({
      NODE_ENV: 'production',
      AUTH_MODE: 'local',
      SESSION_SECRET: 'a'.repeat(32),
      BOOTSTRAP_ADMIN_PASSWORD_HASH: 'hash',
      METRICS_TOKEN: 'm'.repeat(24),
    }),
    /TOOL_CAPABILITY_SECRET/,
  );
});
