import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useChatStore } from './stores/chatStore';
import { useMonitorStore } from './stores/monitorStore';
import { useSettingStore } from './stores/settingStore';
import { useAuthStore } from './stores/authStore';
import {
  ErrorPlugin,
  HttpPlugin,
  PerformancePlugin,
  RRWebPlugin,
  RoutePlugin,
  SessionPlugin,
  skyMonitor,
} from '@interview/sky-monitor-sdk';
import Sidebar from './components/Sidebar';
import './App.css';

const ChatPage = lazy(() => import('./pages/ChatPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function AuthenticationGate() {
  const login = useAuthStore((state) => state.login);
  const status = useAuthStore((state) => state.status);
  const error = useAuthStore((state) => state.error);
  const [email, setEmail] = useState('admin@example.com');
  const [password, setPassword] = useState('');

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await login(email, password);
    } catch {
      // The store exposes the normalized error below the form.
    }
  };

  if (status === 'idle' || status === 'loading') {
    return <div className="auth-loading">正在恢复安全会话...</div>;
  }

  return (
    <main className="auth-shell">
      <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
        <div className="auth-brand">AI Chat</div>
        <h1>登录工作区</h1>
        <p>使用管理员配置的账号进入生产代理环境。</p>
        <label htmlFor="login-email">邮箱</label>
        <input
          id="login-email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <label htmlFor="login-password">密码</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {error && <div className="auth-error">{error}</div>}
        <button type="submit">登录</button>
      </form>
    </main>
  );
}

function ApplicationLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const loadConversations = useChatStore(state => state.loadConversations);
  const bindMonitor = useMonitorStore(state => state.bind);
  const connectionMode = useSettingStore((state) => state.connectionMode);
  const productionApiUrl = useSettingStore((state) => state.productionApiUrl);
  const catalogStatus = useSettingStore((state) => state.catalogStatus);
  const catalogError = useSettingStore((state) => state.catalogError);
  const syncRuntimeCatalog = useSettingStore((state) => state.syncRuntimeCatalog);
  const clearRuntimeCatalog = useSettingStore((state) => state.clearRuntimeCatalog);
  const authStatus = useAuthStore((state) => state.status);
  const initializeAuth = useAuthStore((state) => state.initialize);
  const resetAuth = useAuthStore((state) => state.reset);

  useEffect(() => {
    if (connectionMode === 'production-proxy') void initializeAuth();
    else resetAuth();
  }, [connectionMode, initializeAuth, productionApiUrl, resetAuth]);

  useEffect(() => {
    if (connectionMode === 'production-proxy' && authStatus === 'authenticated') {
      void syncRuntimeCatalog();
      return;
    }
    clearRuntimeCatalog();
  }, [authStatus, clearRuntimeCatalog, connectionMode, productionApiUrl, syncRuntimeCatalog]);

  useEffect(() => {
    loadConversations();
    
    // 跨页签刷新监听
    const syncChannel = new BroadcastChannel('ai_chat_sync');
    syncChannel.onmessage = (e) => {
      if (e.data?.type === 'DB_UPDATED') {
         loadConversations();
      }
    };
    return () => syncChannel.close();
  }, [loadConversations]);

  useEffect(() => {
    const unbindMonitor = bindMonitor();
    const apiRoot = productionApiUrl.trim().replace(/\/$/, '');
    skyMonitor.init({
      appId: 'ai-chat',
      env: import.meta.env.MODE,
      dsn: connectionMode === 'production-proxy' ? `${apiRoot}/api/monitor/report` : undefined,
      debug: import.meta.env.DEV,
      batchSize: 20,
      flushIntervalMs: 3_000,
      maxRetries: 3,
      plugins: [
        new SessionPlugin(),
        new ErrorPlugin(),
        new HttpPlugin({
          ignoreUrls: ['/api/monitor/report'],
          captureHeaders: false,
        }),
        new PerformancePlugin(),
        new RoutePlugin(),
        new RRWebPlugin(),
      ],
    });

    return () => {
      unbindMonitor();
      skyMonitor.destroy();
    };
  }, [bindMonitor, connectionMode, productionApiUrl]);

  useEffect(() => {
    if (authStatus === 'authenticated') void skyMonitor.flush();
  }, [authStatus]);

  if (connectionMode === 'production-proxy' && authStatus !== 'authenticated') {
    return <AuthenticationGate />;
  }

  if (connectionMode === 'production-proxy' && catalogStatus !== 'ready') {
    if (catalogStatus === 'error') {
      return (
        <main className="runtime-config-state">
          <h1>模型配置同步失败</h1>
          <p>{catalogError ?? '无法读取服务端模型目录'}</p>
          <button type="button" onClick={() => void syncRuntimeCatalog()}>
            <RefreshCw size={18} aria-hidden="true" />
            重新同步
          </button>
        </main>
      );
    }
    return <div className="auth-loading">正在同步服务端模型配置...</div>;
  }

  return (
    <div className="app-layout">
      <div className="mobile-topbar">
        <button
          className="mobile-menu-btn"
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label="打开导航"
        >
          <Menu size={21} aria-hidden="true" />
        </button>
      </div>
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          onClick={() => setSidebarOpen(false)}
          aria-label="关闭导航"
        />
      )}
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      
      {/* 主内容区随路由变化 */}
      <main className="main-content">
        <Suspense fallback={<div style={{ padding: '16px' }}>页面加载中...</div>}>
          <Routes>
            <Route path="/" element={<ChatPage />} />
            <Route path="/chat/:id" element={<ChatPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ApplicationLayout />
    </BrowserRouter>
  );
}
