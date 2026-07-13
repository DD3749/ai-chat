export interface NormalizedHttpRequest {
  url: string;
  method: string;
}

const sensitiveQueryKeys = new Set([
  'access_token',
  'api_key',
  'apikey',
  'authorization',
  'code',
  'key',
  'password',
  'secret',
  'token',
]);

const sensitiveHeaderKeys = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'set-cookie',
  'x-api-key',
]);

export function redactUrl(rawUrl: string, base = 'http://localhost'): string {
  try {
    const url = new URL(rawUrl, base);
    for (const key of [...url.searchParams.keys()]) {
      if (sensitiveQueryKeys.has(key.toLowerCase())) {
        url.searchParams.set(key, '[REDACTED]');
      }
    }

    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      return url.toString();
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return rawUrl.replace(/([?&](?:token|key|secret|password|code)=)[^&]+/gi, '$1[REDACTED]');
  }
}

export function sanitizeHeaders(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};

  const entries = headers instanceof Headers
    ? [...headers.entries()]
    : Array.isArray(headers)
      ? headers
      : Object.entries(headers);

  return Object.fromEntries(
    entries.map(([key, value]) => [
      key,
      sensitiveHeaderKeys.has(key.toLowerCase()) ? '[REDACTED]' : String(value),
    ]),
  );
}

export function normalizeFetchRequest(input: RequestInfo | URL, init?: RequestInit): NormalizedHttpRequest {
  if (typeof input === 'string') {
    return {
      url: redactUrl(input),
      method: init?.method?.toUpperCase() ?? 'GET',
    };
  }

  if (input instanceof URL) {
    return {
      url: redactUrl(input.toString()),
      method: init?.method?.toUpperCase() ?? 'GET',
    };
  }

  return {
    url: redactUrl(input.url),
    method: (init?.method ?? input.method ?? 'GET').toUpperCase(),
  };
}

export function shouldIgnoreUrl(url: string, ignoreUrls: Array<string | RegExp> = []): boolean {
  return ignoreUrls.some((matcher) => {
    if (typeof matcher === 'string') return url.includes(matcher);
    return matcher.test(url);
  });
}
