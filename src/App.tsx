import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useChatStore } from './stores/chatStore';
import { useMonitorStore } from './stores/monitorStore';
import {
  ErrorPlugin,
  HttpPlugin,
  PerformancePlugin,
  ReplayPlugin,
  RoutePlugin,
  SessionPlugin,
  skyMonitor,
} from './monitor-sdk';
import Sidebar from './components/Sidebar';
import './App.css';

const ChatPage = lazy(() => import('./pages/ChatPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function ApplicationLayout() {
  const loadConversations = useChatStore(state => state.loadConversations);
  const bindMonitor = useMonitorStore(state => state.bind);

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
    skyMonitor.init({
      appId: 'ai-chat',
      env: import.meta.env.MODE,
      debug: import.meta.env.DEV,
      plugins: [
        new SessionPlugin(),
        new ErrorPlugin(),
        new HttpPlugin({
          ignoreUrls: ['/api/monitor/report'],
          captureHeaders: false,
        }),
        new PerformancePlugin(),
        new RoutePlugin(),
        new ReplayPlugin(),
      ],
    });

    return () => {
      unbindMonitor();
    };
  }, [bindMonitor]);

  return (
    <div className="app-layout">
      {/* 侧边栏始终常驻在左侧 */}
      <Sidebar />
      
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
