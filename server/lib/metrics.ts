function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function labelsToString(labels: Record<string, string>): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  return `{${entries.map(([key, value]) => `${key}="${escapeLabel(value)}"`).join(',')}}`;
}

interface MetricValue {
  labels: Record<string, string>;
  value: number;
}

export class MetricsRegistry {
  private readonly counters = new Map<string, Map<string, MetricValue>>();

  increment(name: string, labels: Record<string, string>, amount = 1): void {
    const family = this.counters.get(name) ?? new Map<string, MetricValue>();
    const key = JSON.stringify(Object.entries(labels).sort(([left], [right]) => left.localeCompare(right)));
    const current = family.get(key);
    family.set(key, { labels, value: (current?.value ?? 0) + amount });
    this.counters.set(name, family);
  }

  render(): string {
    const lines = [
      '# HELP process_uptime_seconds Process uptime in seconds.',
      '# TYPE process_uptime_seconds gauge',
      `process_uptime_seconds ${process.uptime().toFixed(3)}`,
      '# HELP nodejs_heap_size_used_bytes Used V8 heap size in bytes.',
      '# TYPE nodejs_heap_size_used_bytes gauge',
      `nodejs_heap_size_used_bytes ${process.memoryUsage().heapUsed}`,
    ];

    for (const [name, values] of [...this.counters.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      lines.push(`# TYPE ${name} counter`);
      for (const metric of values.values()) {
        lines.push(`${name}${labelsToString(metric.labels)} ${metric.value}`);
      }
    }
    return `${lines.join('\n')}\n`;
  }
}
