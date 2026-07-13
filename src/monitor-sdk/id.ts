export function createMonitorId(prefix: string): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (randomUUID) return `${prefix}_${randomUUID()}`;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}
