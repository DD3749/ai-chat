import { useSettingStore } from '../stores/settingStore';

export function isProductionProxyMode(): boolean {
  return useSettingStore.getState().connectionMode === 'production-proxy';
}

export function getProductionApiRoot(): string {
  return useSettingStore.getState().productionApiUrl.trim().replace(/\/$/, '');
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${getProductionApiRoot()}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error ?? `API_REQUEST_FAILED_${response.status}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
