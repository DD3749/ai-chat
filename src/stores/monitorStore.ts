import { create } from 'zustand';
import {
  skyMonitor,
  summarizeMonitorSnapshot,
  type MonitorEvent,
  type MonitorInsight,
} from '@interview/sky-monitor-sdk';

interface MonitorState {
  events: MonitorEvent[];
  insight: MonitorInsight;
  queueSize: number;
  bind: () => () => void;
  refresh: () => void;
  clear: () => void;
}

function createInsight(): MonitorInsight {
  return summarizeMonitorSnapshot(skyMonitor.getSnapshot(60));
}

export const useMonitorStore = create<MonitorState>((set, get) => ({
  events: skyMonitor.getRecentEvents(60),
  insight: createInsight(),
  queueSize: skyMonitor.getSnapshot().queueSize,

  bind: () => {
    get().refresh();
    return skyMonitor.onEvent(() => {
      const snapshot = skyMonitor.getSnapshot(60);
      set({
        events: snapshot.recentEvents,
        insight: summarizeMonitorSnapshot(snapshot),
        queueSize: snapshot.queueSize,
      });
    });
  },

  refresh: () => {
    const snapshot = skyMonitor.getSnapshot(60);
    set({
      events: snapshot.recentEvents,
      insight: summarizeMonitorSnapshot(snapshot),
      queueSize: snapshot.queueSize,
    });
  },

  clear: () => {
    skyMonitor.clear();
    set({
      events: [],
      insight: createInsight(),
      queueSize: 0,
    });
  },
}));
