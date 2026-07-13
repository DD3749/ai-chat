import {
  formatMonitorEventsForLLM,
  skyMonitor,
  summarizeMonitorSnapshot,
} from '@interview/sky-monitor-sdk';

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<
        string,
        {
          type: 'string' | 'number' | 'boolean' | 'object' | 'array';
          description?: string;
        }
      >;
      required: string[];
    };
  };
}

export type ToolExecuteFn = (args: Record<string, unknown>) => Promise<unknown> | unknown;

export const myTools: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: '获取指定城市的当前天气信息。',
      parameters: {
        type: 'object',
        properties: {
          city: {
            type: 'string',
            description: '需要查询天气的城市名称，例如北京、上海、杭州。',
          },
        },
        required: ['city'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: '获取当前系统时间。',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_monitor_snapshot',
      description: '获取 Sky Monitor SDK 采集到的错误、性能、AI 流式链路和 Replay 采样，用于诊断当前 AI Chat 的运行状态。',
      parameters: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: '返回最近事件数量，默认 20，最大 60。',
          },
        },
        required: [],
      },
    },
  },
];

const mockWeather: Record<string, string> = {
  北京: '晴，气温 25 度，适合出行。',
  上海: '阴转小雨，气温 22 度，建议带伞。',
  杭州: '雷阵雨，气温 28 度，出门注意防雨。',
};

export const myToolHandlers: Record<string, ToolExecuteFn> = {
  get_weather: async (args) => {
    const city = typeof args.city === 'string' ? args.city : '未知城市';
    await new Promise((resolve) => setTimeout(resolve, 500));

    return {
      success: true,
      data: mockWeather[city] || `未找到 ${city} 的实时天气，当前返回兜底模拟数据：多云，约 20 度。`,
    };
  },

  get_current_time: () => ({
    success: true,
    time: new Date().toLocaleString(),
  }),

  get_monitor_snapshot: (args) => {
    const limit = typeof args.limit === 'number' ? Math.min(Math.max(Math.round(args.limit), 1), 60) : 20;
    const snapshot = skyMonitor.getSnapshot(limit);
    const insight = summarizeMonitorSnapshot(snapshot);

    skyMonitor.capture({
      type: 'tool:call',
      name: 'get_monitor_snapshot',
      payload: {
        limit,
        eventCount: snapshot.eventCount,
        riskLevel: insight.riskLevel,
      },
    });

    return {
      success: true,
      insight,
      sessionId: snapshot.sessionId,
      queueSize: snapshot.queueSize,
      eventsForLLM: formatMonitorEventsForLLM(snapshot.recentEvents),
    };
  },
};
