import { createMonitorId } from './id';
import { MonitorTransport } from './transport';
import type {
  MonitorCaptureInput,
  MonitorContext,
  MonitorEvent,
  MonitorPlugin,
  MonitorSDKConfig,
  MonitorSnapshot,
} from './types';

type EventListener = (event: MonitorEvent) => void;

const defaultConfig: MonitorSDKConfig = {
  appId: 'ai-chat',
  env: 'local',
  debug: false,
  sampleRate: 1,
  maxEvents: 300,
};

export class SkyMonitorSDK {
  private config: MonitorSDKConfig = defaultConfig;
  private sessionId = createMonitorId('session');
  private events: MonitorEvent[] = [];
  private listeners = new Set<EventListener>();
  private disposers: Array<() => void> = [];
  private transport: MonitorTransport | null = null;
  private initialized = false;

  init(config: MonitorSDKConfig): void {
    if (this.initialized) return;

    const sampleRate = config.sampleRate ?? defaultConfig.sampleRate ?? 1;
    const maxEvents = config.maxEvents ?? defaultConfig.maxEvents ?? 300;
    this.config = {
      ...defaultConfig,
      ...config,
      sampleRate: Number.isFinite(sampleRate)
        ? Math.min(1, Math.max(0, sampleRate))
        : 1,
      maxEvents: Number.isFinite(maxEvents)
        ? Math.min(10_000, Math.max(1, Math.floor(maxEvents)))
        : 300,
    };
    this.transport = new MonitorTransport({
      dsn: this.config.dsn,
      batchSize: this.config.batchSize,
      flushIntervalMs: this.config.flushIntervalMs,
      maxRetries: this.config.maxRetries,
    });
    this.initialized = true;

    const context = this.createContext();
    for (const plugin of this.config.plugins ?? []) {
      this.mountPlugin(plugin, context);
    }

    this.capture({
      type: 'sdk:init',
      name: 'Sky Monitor SDK initialized',
      payload: {
        appId: this.config.appId,
        env: this.config.env,
        pluginCount: this.config.plugins?.length ?? 0,
      },
    });
  }

  destroy(): void {
    for (const dispose of this.disposers.splice(0)) {
      dispose();
    }
    this.transport?.dispose();
    this.transport = null;
    this.initialized = false;
  }

  onEvent(listener: EventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  capture<TPayload = unknown>(input: MonitorCaptureInput<TPayload>): void {
    if ((this.config.sampleRate ?? 1) < Math.random()) return;

    const event: MonitorEvent<TPayload> = {
      id: createMonitorId('evt'),
      type: input.type,
      name: input.name,
      sessionId: this.sessionId,
      timestamp: Date.now(),
      severity: input.severity ?? 'info',
      traceId: input.traceId,
      tags: input.tags,
      payload: input.payload ?? ({} as TPayload),
    };

    this.events = [...this.events.slice(-((this.config.maxEvents ?? 300) - 1)), event];
    for (const listener of this.listeners) {
      listener(event);
    }

    void this.transport?.enqueue(event);
    if (this.config.debug) {
      console.info('[SkyMonitor]', event.type, event.name, event.payload);
    }
  }

  getRecentEvents(limit = 50): MonitorEvent[] {
    return this.events.slice(-limit);
  }

  getSnapshot(limit = 50): MonitorSnapshot {
    const recentEvents = this.getRecentEvents(limit);
    return {
      sessionId: this.sessionId,
      appId: this.config.appId,
      env: this.config.env ?? 'local',
      eventCount: this.events.length,
      queueSize: this.transport?.getQueueSize() ?? 0,
      recentEvents,
      aiStreamEvents: this.events.filter((event) => event.type.startsWith('ai_stream')).slice(-limit),
      errorEvents: this.events
        .filter((event) => event.severity === 'error' || event.type === 'error')
        .slice(-limit),
    };
  }

  clear(): void {
    this.events = [];
  }

  flush(): Promise<void> {
    return this.transport?.flush() ?? Promise.resolve();
  }

  private createContext(): MonitorContext {
    return {
      appId: this.config.appId,
      env: this.config.env ?? 'local',
      capture: (input) => this.capture(input),
      getSessionId: () => this.sessionId,
      now: () => Date.now(),
    };
  }

  private mountPlugin(plugin: MonitorPlugin, context: MonitorContext): void {
    try {
      const dispose = plugin.setup(context);
      if (typeof dispose === 'function') {
        this.disposers.push(dispose);
      }
    } catch (err) {
      this.capture({
        type: 'error',
        name: `Plugin setup failed: ${plugin.name}`,
        severity: 'error',
        payload: {
          message: err instanceof Error ? err.message : String(err),
        },
      });
    }
  }
}

export const skyMonitor = new SkyMonitorSDK();
