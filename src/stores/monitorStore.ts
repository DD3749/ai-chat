import { create } from 'zustand';
import {
  aiMonitor,
  summarizeMonitorSnapshot,
  type MonitorEvent,
  type MonitorInsight,
} from '@dd3749/ai-monitor-sdk';

interface MonitorState {
  events: MonitorEvent[];
  insight: MonitorInsight;
  queueSize: number;
  bind: () => () => void;
  refresh: () => void;
  clear: () => void;
}

function createInsight(): MonitorInsight {
  return summarizeMonitorSnapshot(aiMonitor.getSnapshot(60));
}

export const useMonitorStore = create<MonitorState>((set, get) => ({
  events: aiMonitor.getRecentEvents(60),
  insight: createInsight(),
  queueSize: aiMonitor.getSnapshot().queueSize,

  bind: () => {
    get().refresh();
    return aiMonitor.onEvent(() => {
      const snapshot = aiMonitor.getSnapshot(60);
      set({
        events: snapshot.recentEvents,
        insight: summarizeMonitorSnapshot(snapshot),
        queueSize: snapshot.queueSize,
      });
    });
  },

  refresh: () => {
    const snapshot = aiMonitor.getSnapshot(60);
    set({
      events: snapshot.recentEvents,
      insight: summarizeMonitorSnapshot(snapshot),
      queueSize: snapshot.queueSize,
    });
  },

  clear: () => {
    aiMonitor.clear();
    set({
      events: [],
      insight: createInsight(),
      queueSize: 0,
    });
  },
}));
