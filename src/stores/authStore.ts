import { create } from 'zustand';
import { getProductionApiRoot } from '../services/apiClient';

export interface AuthPrincipal {
  userId: string;
  email: string;
  workspaceId: string;
  role: 'member' | 'admin';
}

type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'unauthenticated';

interface AuthState {
  status: AuthStatus;
  principal: AuthPrincipal | null;
  error: string | null;
  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reset: () => void;
}

async function readPrincipal(response: Response): Promise<AuthPrincipal> {
  const payload = await response.json() as { principal: AuthPrincipal };
  return payload.principal;
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'idle',
  principal: null,
  error: null,

  initialize: async () => {
    set({ status: 'loading', error: null });
    try {
      const response = await fetch(`${getProductionApiRoot()}/api/auth/session`, {
        credentials: 'include',
      });
      if (response.status === 401) {
        set({ status: 'unauthenticated', principal: null });
        return;
      }
      if (!response.ok) throw new Error(`SESSION_REQUEST_FAILED_${response.status}`);
      set({ status: 'authenticated', principal: await readPrincipal(response) });
    } catch (error) {
      set({
        status: 'unauthenticated',
        principal: null,
        error: error instanceof Error ? error.message : '会话恢复失败',
      });
    }
  },

  login: async (email, password) => {
    set({ status: 'loading', error: null });
    try {
      const response = await fetch(`${getProductionApiRoot()}/api/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error ?? 'LOGIN_FAILED');
      }
      set({ status: 'authenticated', principal: await readPrincipal(response) });
    } catch (error) {
      set({
        status: 'unauthenticated',
        principal: null,
        error: error instanceof Error ? error.message : '登录失败',
      });
      throw error;
    }
  },

  logout: async () => {
    await fetch(`${getProductionApiRoot()}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
    set({ status: 'unauthenticated', principal: null, error: null });
  },

  reset: () => set({ status: 'idle', principal: null, error: null }),
}));
