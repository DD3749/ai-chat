import type { CSSProperties, ChangeEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useSettingStore } from '../stores/settingStore';
import { useAuthStore } from '../stores/authStore';
import type { AIProvider, ConnectionMode, OpenAIAPIMode } from '../types';

const providerOptions: Array<{ value: AIProvider; label: string }> = [
  { value: 'openai', label: 'OpenAI API' },
  { value: 'deepseek', label: 'DeepSeek API' },
  { value: 'ollama', label: '本地大模型 (Ollama)' },
];

export default function SettingsPage() {
  const connectionMode = useSettingStore((state) => state.connectionMode);
  const productionApiUrl = useSettingStore((state) => state.productionApiUrl);
  const provider = useSettingStore((state) => state.provider);
  const model = useSettingStore((state) => state.models[state.provider]);
  const apiKey = useSettingStore((state) =>
    state.provider === 'ollama' ? '' : state.apiKeys[state.provider],
  );
  const baseUrl = useSettingStore((state) => state.baseUrl[state.provider]);
  const openAIAPIMode = useSettingStore((state) => state.apiMode.openai);
  const runtimeCatalog = useSettingStore((state) => state.runtimeCatalog);
  const setConnectionMode = useSettingStore((state) => state.setConnectionMode);
  const setProductionApiUrl = useSettingStore((state) => state.setProductionApiUrl);
  const setProvider = useSettingStore((state) => state.setProvider);
  const setModel = useSettingStore((state) => state.setModel);
  const setApiKey = useSettingStore((state) => state.setApiKey);
  const setBaseUrl = useSettingStore((state) => state.setBaseUrl);
  const setOpenAIAPIMode = useSettingStore((state) => state.setOpenAIAPIMode);
  const principal = useAuthStore((state) => state.principal);
  const logout = useAuthStore((state) => state.logout);
  const providerRuntime = runtimeCatalog?.providers[provider];
  const isProductionProxy = connectionMode === 'production-proxy';

  const handleProviderChange = (event: ChangeEvent<HTMLSelectElement>) => {
    setProvider(event.target.value as AIProvider);
  };

  return (
    <div className="page-container settings-page">
      <div className="settings-heading">
        <div>
          <span className="settings-eyebrow">Runtime</span>
          <h1>系统设置</h1>
        </div>
        <span className={`runtime-badge ${connectionMode}`}>
          {connectionMode === 'production-proxy' ? '生产代理' : '本地直连'}
        </span>
      </div>

      <section className="setting-card">
        <h2>连接模式</h2>
        <div className="mode-segment" role="group" aria-label="连接模式">
          {([
            ['production-proxy', '生产代理'],
            ['local-direct', '本地直连'],
          ] as Array<[ConnectionMode, string]>).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={connectionMode === value ? 'active' : ''}
              onClick={() => setConnectionMode(value)}
            >
              {label}
            </button>
          ))}
        </div>

        {connectionMode === 'production-proxy' ? (
          <div className="form-group">
            <label htmlFor="production-api-url">后端 API 地址</label>
            <input
              id="production-api-url"
              type="url"
              placeholder="同源部署时留空"
              value={productionApiUrl}
              onChange={(event) => setProductionApiUrl(event.target.value)}
              style={inputStyle}
            />
            <small>密钥、模型白名单、限流和审计由服务端统一管理。</small>
          </div>
        ) : (
          <p className="settings-notice">
            本地直连用于学习和离线调试。API Key 仅保存在当前页面内存，刷新后会清空。
          </p>
        )}
      </section>

      {connectionMode === 'production-proxy' && principal && (
        <section className="setting-card session-section">
          <h2>工作区会话</h2>
          <dl>
            <div><dt>账号</dt><dd>{principal.email}</dd></div>
            <div><dt>工作区</dt><dd>{principal.workspaceId}</dd></div>
            <div><dt>角色</dt><dd>{principal.role}</dd></div>
          </dl>
          <button type="button" className="session-logout" onClick={() => void logout()}>
            退出登录
          </button>
        </section>
      )}

      <section className="setting-card">
        <h2>模型配置</h2>
        <div className="form-group">
          <label htmlFor="provider">AI 引擎</label>
          <select id="provider" value={provider} onChange={handleProviderChange} style={inputStyle}>
            {providerOptions.map((option) => {
              const available = runtimeCatalog?.providers[option.value].available ?? true;
              return (
                <option
                  key={option.value}
                  value={option.value}
                  disabled={isProductionProxy && !available}
                >
                  {option.label}{isProductionProxy && !available ? '（服务端未配置）' : ''}
                </option>
              );
            })}
          </select>
        </div>

        {connectionMode === 'local-direct' && provider !== 'ollama' && (
          <div className="form-group">
            <label htmlFor="api-key">API Key</label>
            <input
              id="api-key"
              type="password"
              autoComplete="off"
              placeholder="sk-..."
              value={apiKey}
              onChange={(event) => setApiKey(provider, event.target.value)}
              style={inputStyle}
            />
          </div>
        )}

        <div className="form-group">
          <label htmlFor="model">模型名称 (Model ID)</label>
          {isProductionProxy ? (
            <select
              id="model"
              value={model}
              onChange={(event) => setModel(provider, event.target.value)}
              style={inputStyle}
            >
              {(providerRuntime?.models ?? []).map((modelId) => (
                <option key={modelId} value={modelId}>{modelId}</option>
              ))}
            </select>
          ) : (
            <input
              id="model"
              type="text"
              value={model}
              onChange={(event) => setModel(provider, event.target.value)}
              style={inputStyle}
            />
          )}
          {isProductionProxy && <small>选项来自服务端模型白名单。</small>}
        </div>

        {provider === 'openai' && (
          <div className="form-group">
            <label htmlFor="openai-api-mode">OpenAI API 模式</label>
            <select
              id="openai-api-mode"
              value={openAIAPIMode}
              onChange={(event) => setOpenAIAPIMode(event.target.value as OpenAIAPIMode)}
              disabled={isProductionProxy}
              style={inputStyle}
            >
              {isProductionProxy ? (
                <option value={openAIAPIMode}>
                  {openAIAPIMode === 'responses' ? 'Responses API' : 'Chat Completions'}
                </option>
              ) : (
                <>
                  <option value="chat-completions">Chat Completions</option>
                  <option value="responses">Responses API</option>
                </>
              )}
            </select>
            {isProductionProxy && <small>由服务端策略统一选择。</small>}
          </div>
        )}

        {connectionMode === 'local-direct' && (
          <div className="form-group">
            <label htmlFor="base-url">API Base URL</label>
            <input
              id="base-url"
              type="text"
              value={baseUrl}
              onChange={(event) => setBaseUrl(provider, event.target.value)}
              style={inputStyle}
            />
          </div>
        )}

        <div className="settings-persist-status" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>
            {isProductionProxy
              ? `服务端配置已同步${runtimeCatalog?.mockLlm ? '（Mock LLM）' : ''} · 偏好已自动保存`
              : '本地偏好已自动保存'}
          </span>
        </div>
      </section>
    </div>
  );
}

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  marginTop: '8px',
  borderRadius: '6px',
  border: '1px solid #cbd5e1',
  fontSize: '14px',
};
