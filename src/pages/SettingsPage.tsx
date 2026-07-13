import { useSettingStore } from '../stores/settingStore';
import type { AIProvider, OpenAIAPIMode } from '../types';

export default function SettingsPage() {
  const {
    provider,
    setProvider,
    models,
    setModel,
    apiKeys,
    setApiKey,
    baseUrl,
    setBaseUrl,
    apiMode,
    setOpenAIAPIMode,
  } = useSettingStore();

  const handleProviderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setProvider(e.target.value as AIProvider);
  };

  return (
    <div className="page-container">
      <h1 style={{ marginBottom: 30 }}>系统设置</h1>

      <div className="setting-card">
        <h3>默认 AI 引擎</h3>
        <select
          value={provider}
          onChange={handleProviderChange}
          style={inputStyle}
        >
          <option value="ollama">本地大模型 (Ollama)</option>
          <option value="deepseek">DeepSeek API</option>
          <option value="openai">OpenAI API</option>
        </select>
      </div>

      <div className="setting-card">
        <h3>当前引擎配置 ({provider.toUpperCase()})</h3>

        {provider !== 'ollama' && (
          <div className="form-group">
            <label>API Key</label>
            <input
              type="password"
              placeholder="sk-..."
              value={apiKeys[provider as 'openai' | 'deepseek']}
              onChange={(e) => setApiKey(provider, e.target.value)}
              style={inputStyle}
            />
          </div>
        )}

        <div className="form-group">
          <label>模型名称 (Model ID)</label>
          <input
            type="text"
            value={models[provider]}
            onChange={(e) => setModel(provider, e.target.value)}
            style={inputStyle}
          />
        </div>

        {provider === 'openai' && (
          <div className="form-group">
            <label>OpenAI API Mode</label>
            <select
              value={apiMode.openai}
              onChange={(e) => setOpenAIAPIMode(e.target.value as OpenAIAPIMode)}
              style={inputStyle}
            >
              <option value="chat-completions">Chat Completions</option>
              <option value="responses">Responses API</option>
            </select>
            <small style={{ color: '#64748b' }}>
              Responses API 作为新版适配层，适合展示工具调用和流式事件解析能力。
            </small>
          </div>
        )}

        <div className="form-group">
          <label>API Base URL</label>
          <input
            type="text"
            value={baseUrl[provider]}
            onChange={(e) => setBaseUrl(provider, e.target.value)}
            style={inputStyle}
          />
          {provider === 'ollama' && (
            <small style={{ color: '#64748b' }}>
              * Ollama 默认通过 Vite 代理 /api/ollama 解决跨域。
            </small>
          )}
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px',
  marginTop: '8px',
  marginBottom: '16px',
  borderRadius: '6px',
  border: '1px solid #cbd5e1',
  fontSize: '14px',
};
