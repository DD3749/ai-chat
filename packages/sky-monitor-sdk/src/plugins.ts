import type { MonitorContext, MonitorPlugin } from './types';
import { normalizeFetchRequest, redactUrl, sanitizeHeaders, shouldIgnoreUrl } from './httpUtils';
import { createMonitorId } from './id';

function isBrowser() {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function getRoute() {
  if (!isBrowser()) return 'server';
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export class SessionPlugin implements MonitorPlugin {
  name = 'SessionPlugin';

  setup(context: MonitorContext) {
    context.capture({
      type: 'session:start',
      name: 'Session started',
      payload: {
        sessionId: context.getSessionId(),
        appId: context.appId,
        env: context.env,
        route: getRoute(),
      },
    });
  }
}

export class ErrorPlugin implements MonitorPlugin {
  name = 'ErrorPlugin';

  setup(context: MonitorContext) {
    if (!isBrowser()) return;

    const onError = (event: ErrorEvent) => {
      context.capture({
        type: 'error',
        name: event.message || 'window.onerror',
        severity: 'error',
        payload: {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
          stack: event.error instanceof Error ? event.error.stack : undefined,
        },
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      context.capture({
        type: 'promise:rejection',
        name: reason instanceof Error ? reason.message : 'Unhandled promise rejection',
        severity: 'error',
        payload: {
          reason: reason instanceof Error ? reason.stack : String(reason),
        },
      });
    };

    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }
}

export class PerformancePlugin implements MonitorPlugin {
  name = 'PerformancePlugin';

  setup(context: MonitorContext) {
    if (!isBrowser() || typeof PerformanceObserver === 'undefined') return;

    const observers: PerformanceObserver[] = [];

    const observe = (type: string, handler: (entry: PerformanceEntry) => void) => {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            handler(entry);
          }
        });
        observer.observe({ type, buffered: true });
        observers.push(observer);
      } catch {
        // Some browsers do not support every performance entry type.
      }
    };

    observe('navigation', (entry) => {
      const navigation = entry as PerformanceNavigationTiming;
      context.capture({
        type: 'performance',
        name: 'navigation',
        payload: {
          domContentLoaded: Math.round(navigation.domContentLoadedEventEnd),
          load: Math.round(navigation.loadEventEnd),
          ttfb: Math.round(navigation.responseStart - navigation.requestStart),
        },
      });
    });

    observe('paint', (entry) => {
      context.capture({
        type: 'performance',
        name: entry.name,
        payload: {
          startTime: Math.round(entry.startTime),
        },
      });
    });

    return () => observers.forEach((observer) => observer.disconnect());
  }
}

export interface HttpPluginOptions {
  ignoreUrls?: Array<string | RegExp>;
  captureHeaders?: boolean;
}

export class HttpPlugin implements MonitorPlugin {
  name = 'HttpPlugin';
  private readonly ignoreUrls: Array<string | RegExp>;
  private readonly captureHeaders: boolean;

  constructor(options: HttpPluginOptions = {}) {
    this.ignoreUrls = options.ignoreUrls ?? [];
    this.captureHeaders = options.captureHeaders ?? false;
  }

  setup(context: MonitorContext) {
    if (!isBrowser()) return;

    const originalFetch = window.fetch.bind(window);
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;
    const xhrMeta = new WeakMap<XMLHttpRequest, { method: string; url: string; startedAt?: number }>();
    const ignoreUrls = this.ignoreUrls;

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = normalizeFetchRequest(input, init);
      if (shouldIgnoreUrl(request.url, this.ignoreUrls)) {
        return originalFetch(input, init);
      }

      const startedAt = performance.now();
      try {
        const response = await originalFetch(input, init);
        context.capture({
          type: 'http:request',
          name: `${request.method} ${request.url}`,
          severity: response.ok ? 'info' : 'warning',
          payload: {
            source: 'fetch',
            url: request.url,
            method: request.method,
            status: response.status,
            duration: Math.round(performance.now() - startedAt),
            headers: this.captureHeaders ? sanitizeHeaders(init?.headers) : undefined,
          },
        });
        return response;
      } catch (err) {
        context.capture({
          type: 'http:error',
          name: `${request.method} ${request.url}`,
          severity: 'error',
          payload: {
            source: 'fetch',
            url: request.url,
            method: request.method,
            duration: Math.round(performance.now() - startedAt),
            error: err instanceof Error ? err.message : String(err),
          },
        });
        throw err;
      }
    };

    XMLHttpRequest.prototype.open = function patchedOpen(
      method: string,
      url: string | URL,
      async?: boolean,
      username?: string | null,
      password?: string | null,
    ) {
      const normalizedUrl = redactUrl(String(url));
      xhrMeta.set(this, { method: method.toUpperCase(), url: normalizedUrl });
      return originalXHROpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    };

    XMLHttpRequest.prototype.send = function patchedSend(body?: Document | XMLHttpRequestBodyInit | null) {
      const meta = xhrMeta.get(this);
      if (!meta || shouldIgnoreUrl(meta.url, ignoreUrls)) {
        return originalXHRSend.call(this, body);
      }

      meta.startedAt = performance.now();
      const onLoadEnd = () => {
        context.capture({
          type: 'http:request',
          name: `${meta.method} ${meta.url}`,
          severity: this.status >= 400 ? 'warning' : 'info',
          payload: {
            source: 'xhr',
            url: meta.url,
            method: meta.method,
            status: this.status,
            duration: Math.round(performance.now() - (meta.startedAt ?? performance.now())),
          },
        });
      };

      const onError = () => {
        context.capture({
          type: 'http:error',
          name: `${meta.method} ${meta.url}`,
          severity: 'error',
          payload: {
            source: 'xhr',
            url: meta.url,
            method: meta.method,
            status: this.status,
            duration: Math.round(performance.now() - (meta.startedAt ?? performance.now())),
          },
        });
      };

      this.addEventListener('loadend', onLoadEnd, { once: true });
      this.addEventListener('error', onError, { once: true });
      return originalXHRSend.call(this, body);
    };

    return () => {
      window.fetch = originalFetch;
      XMLHttpRequest.prototype.open = originalXHROpen;
      XMLHttpRequest.prototype.send = originalXHRSend;
    };
  }
}

export class RoutePlugin implements MonitorPlugin {
  name = 'RoutePlugin';
  private previousRoute = getRoute();

  setup(context: MonitorContext) {
    if (!isBrowser()) return;

    const emitRouteChange = (trigger: string) => {
      const nextRoute = getRoute();
      if (nextRoute === this.previousRoute) return;
      context.capture({
        type: 'route:change',
        name: 'SPA route changed',
        payload: {
          from: this.previousRoute,
          to: nextRoute,
          trigger,
        },
      });
      this.previousRoute = nextRoute;
    };

    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;

    history.pushState = function patchedPushState(...args) {
      const result = originalPushState.apply(this, args);
      window.dispatchEvent(new Event('sky-monitor-route-push'));
      return result;
    };

    history.replaceState = function patchedReplaceState(...args) {
      const result = originalReplaceState.apply(this, args);
      window.dispatchEvent(new Event('sky-monitor-route-replace'));
      return result;
    };

    const onPush = () => emitRouteChange('pushState');
    const onReplace = () => emitRouteChange('replaceState');
    const onPop = () => emitRouteChange('popstate');

    window.addEventListener('sky-monitor-route-push', onPush);
    window.addEventListener('sky-monitor-route-replace', onReplace);
    window.addEventListener('popstate', onPop);

    return () => {
      history.pushState = originalPushState;
      history.replaceState = originalReplaceState;
      window.removeEventListener('sky-monitor-route-push', onPush);
      window.removeEventListener('sky-monitor-route-replace', onReplace);
      window.removeEventListener('popstate', onPop);
    };
  }
}

export interface ReplayPluginOptions {
  mutationThrottleMs?: number;
  interactionThrottleMs?: number;
}

export class ReplayPlugin implements MonitorPlugin {
  name = 'ReplayPlugin';
  private readonly mutationThrottleMs: number;
  private readonly interactionThrottleMs: number;
  private lastMutationAt = 0;
  private lastInteractionAt = 0;

  constructor(options: ReplayPluginOptions = {}) {
    this.mutationThrottleMs = options.mutationThrottleMs ?? 1200;
    this.interactionThrottleMs = options.interactionThrottleMs ?? 400;
  }

  setup(context: MonitorContext) {
    if (!isBrowser() || typeof MutationObserver === 'undefined') return;

    const observer = new MutationObserver((records) => {
      const now = context.now();
      if (now - this.lastMutationAt < this.mutationThrottleMs) return;
      this.lastMutationAt = now;

      const changedNodes = records.reduce((total, record) => total + record.addedNodes.length + record.removedNodes.length, 0);
      context.capture({
        type: 'replay:mutation',
        name: 'DOM mutation sampled',
        payload: {
          route: getRoute(),
          recordCount: records.length,
          changedNodes,
        },
      });
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });

    const onInteraction = (event: Event) => {
      const now = context.now();
      if (now - this.lastInteractionAt < this.interactionThrottleMs) return;
      this.lastInteractionAt = now;

      const target = event.target instanceof HTMLElement ? event.target : null;
      context.capture({
        type: 'replay:interaction',
        name: event.type,
        payload: {
          route: getRoute(),
          tagName: target?.tagName,
          role: target?.getAttribute('role') ?? undefined,
          testId: target?.dataset?.testid,
        },
      });
    };

    window.addEventListener('click', onInteraction, true);
    window.addEventListener('input', onInteraction, true);
    window.addEventListener('scroll', onInteraction, true);

    return () => {
      observer.disconnect();
      window.removeEventListener('click', onInteraction, true);
      window.removeEventListener('input', onInteraction, true);
      window.removeEventListener('scroll', onInteraction, true);
    };
  }
}

export interface RRWebPluginOptions {
  flushIntervalMs?: number;
  maxSegmentEvents?: number;
}

export class RRWebPlugin implements MonitorPlugin {
  name = 'RRWebPlugin';
  private readonly flushIntervalMs: number;
  private readonly maxSegmentEvents: number;

  constructor(options: RRWebPluginOptions = {}) {
    this.flushIntervalMs = Math.min(60_000, Math.max(1_000, options.flushIntervalMs ?? 5_000));
    this.maxSegmentEvents = Math.min(500, Math.max(1, Math.floor(options.maxSegmentEvents ?? 30)));
  }

  setup(context: MonitorContext) {
    if (!isBrowser()) return;
    let events: unknown[] = [];
    let stopped = false;
    let stopRecording: (() => void) | undefined;
    const maxSegmentEvents = this.maxSegmentEvents;

    const flush = () => {
      if (events.length === 0) return;
      const segment = events;
      events = [];
      context.capture({
        type: 'replay:segment',
        name: 'rrweb segment',
        payload: {
          segmentId: createMonitorId('replay'),
          eventCount: segment.length,
          events: segment,
        },
      });
    };

    const timer = window.setInterval(flush, this.flushIntervalMs);
    void import('rrweb').then(({ record }) => {
      if (stopped) return;
      stopRecording = record({
        emit(event) {
          events.push(event);
          if (events.length >= maxSegmentEvents) flush();
        },
        maskAllInputs: true,
        maskTextSelector: '.message-content, .knowledge-panel, [data-private="true"]',
        blockClass: 'sky-monitor-block',
        slimDOMOptions: true,
        recordCanvas: false,
        collectFonts: false,
        inlineImages: false,
        checkoutEveryNms: 60_000,
      });
    }).catch((error: unknown) => {
      context.capture({
        type: 'error',
        name: 'rrweb recorder failed to load',
        severity: 'warning',
        payload: { message: error instanceof Error ? error.message : String(error) },
      });
    });

    return () => {
      stopped = true;
      window.clearInterval(timer);
      stopRecording?.();
      flush();
    };
  }
}
