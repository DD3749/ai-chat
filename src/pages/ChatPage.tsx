import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, UIEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import ChatMessage from '../components/ChatMessage';
import { buildKnowledgeContext } from '../services/knowledgeBase';
import { llmClient } from '../services/llmClient';
import { executeGovernedTool } from '../services/toolGateway';
import { myTools } from '../services/toolsRegistry';
import {
  MAX_TOOL_CALL_ROUNDS,
  parseToolArguments,
  recoverToolCallsFromText,
  validateToolArguments,
} from '../services/toolValidation';
import { useChatStore } from '../stores/chatStore';
import { useKnowledgeStore } from '../stores/knowledgeStore';
import { useMonitorStore } from '../stores/monitorStore';
import { useSettingStore } from '../stores/settingStore';
import type { Message, ToolCall } from '../types';
import './ChatPage.css';

interface PendingToolApproval {
  name: string;
  args: Record<string, unknown>;
}

type AgentStatus =
  | 'idle'
  | 'preparing'
  | 'retrieving'
  | 'streaming'
  | 'tool_pending'
  | 'tool_running'
  | 'completed'
  | 'failed'
  | 'aborted';

interface AgentTraceEvent {
  id: string;
  label: string;
  detail?: string;
  createdAt: number;
}

const MAX_CONTEXT_MESSAGES = 10;
const MAX_RENDERED_MESSAGES = 160;

const agentStatusLabels: Record<AgentStatus, string> = {
  idle: '空闲',
  preparing: '准备上下文',
  retrieving: '检索知识库',
  streaming: '模型生成中',
  tool_pending: '等待工具授权',
  tool_running: '工具执行中',
  completed: '已完成',
  failed: '失败',
  aborted: '已停止',
};

const knowledgeAccept =
  '.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.css,.html,.xml,.yaml,.yml,text/*,application/json';

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatMetric(value: number | null) {
  return typeof value === 'number' ? `${value}ms` : '-';
}

function createSystemMessage(content: string): Message {
  return {
    id: crypto.randomUUID(),
    role: 'system',
    content,
    createdAt: Date.now(),
  };
}

export default function ChatPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const conversations = useChatStore((state) => state.conversations);
  const activeId = useChatStore((state) => state.activeId);
  const setActiveId = useChatStore((state) => state.setActiveId);
  const createConversation = useChatStore((state) => state.createConversation);
  const addMessage = useChatStore((state) => state.addMessage);
  const updateLatestMessage = useChatStore((state) => state.updateLatestMessage);
  const persistLatestMessage = useChatStore((state) => state.persistLatestMessage);

  const provider = useSettingStore((state) => state.provider);
  const openAIAPIMode = useSettingStore((state) => state.apiMode.openai);

  const knowledgeFiles = useKnowledgeStore((state) => state.files);
  const knowledgeHits = useKnowledgeStore((state) => state.lastHits);
  const knowledgeLoading = useKnowledgeStore((state) => state.loading);
  const knowledgeError = useKnowledgeStore((state) => state.error);
  const loadKnowledgeBase = useKnowledgeStore((state) => state.loadKnowledgeBase);
  const addKnowledgeFile = useKnowledgeStore((state) => state.addKnowledgeFile);
  const deleteKnowledgeFile = useKnowledgeStore((state) => state.deleteKnowledgeFile);
  const clearKnowledgeBase = useKnowledgeStore((state) => state.clearKnowledgeBase);
  const searchKnowledge = useKnowledgeStore((state) => state.searchKnowledge);
  const clearLastHits = useKnowledgeStore((state) => state.clearLastHits);
  const knowledgeChunkCount = useMemo(
    () => knowledgeFiles.reduce((total, file) => total + file.chunkCount, 0),
    [knowledgeFiles],
  );
  const monitorEvents = useMonitorStore((state) => state.events);
  const monitorInsight = useMonitorStore((state) => state.insight);
  const monitorQueueSize = useMonitorStore((state) => state.queueSize);
  const clearMonitorEvents = useMonitorStore((state) => state.clear);

  const [input, setInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [autoScrollAllowed, setAutoScrollAllowed] = useState(true);
  const [pendingToolApproval, setPendingToolApproval] = useState<PendingToolApproval | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>('idle');
  const [traceEvents, setTraceEvents] = useState<AgentTraceEvent[]>([]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const approvalResolverRef = useRef<((allowed: boolean) => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pendingAssistantUpdateRef = useRef<{ convId: string; content: string } | null>(null);
  const updateFrameRef = useRef<number | null>(null);

  const currentConv = useMemo(
    () => conversations.find((conversation) => conversation.id === id),
    [conversations, id],
  );
  const currentMessages = useMemo(() => currentConv?.messages ?? [], [currentConv]);
  const renderedMessages = useMemo(
    () => currentMessages.slice(-MAX_RENDERED_MESSAGES),
    [currentMessages],
  );
  const hiddenMessageCount = currentMessages.length - renderedMessages.length;
  const modelBadge = provider === 'openai' ? `${provider} / ${openAIAPIMode}` : provider;

  const addTrace = useCallback((label: string, detail?: string) => {
    setTraceEvents((events) => [
      ...events.slice(-19),
      {
        id: crypto.randomUUID(),
        label,
        detail,
        createdAt: Date.now(),
      },
    ]);
  }, []);

  const resetTrace = useCallback((label: string, detail?: string) => {
    setTraceEvents([
      {
        id: crypto.randomUUID(),
        label,
        detail,
        createdAt: Date.now(),
      },
    ]);
  }, []);

  const flushAssistantUpdate = useCallback(() => {
    if (updateFrameRef.current !== null) {
      cancelAnimationFrame(updateFrameRef.current);
      updateFrameRef.current = null;
    }

    const pending = pendingAssistantUpdateRef.current;
    if (!pending) return;
    updateLatestMessage(pending.convId, pending.content);
    pendingAssistantUpdateRef.current = null;
  }, [updateLatestMessage]);

  const scheduleAssistantUpdate = useCallback(
    (convId: string, content: string) => {
      pendingAssistantUpdateRef.current = { convId, content };
      if (updateFrameRef.current !== null) return;

      updateFrameRef.current = requestAnimationFrame(() => {
        updateFrameRef.current = null;
        const pending = pendingAssistantUpdateRef.current;
        if (!pending) return;
        updateLatestMessage(pending.convId, pending.content);
        pendingAssistantUpdateRef.current = null;
      });
    },
    [updateLatestMessage],
  );

  useEffect(() => {
    if (id && id !== activeId) {
      setActiveId(id);
    }
  }, [id, activeId, setActiveId]);

  useEffect(() => {
    void loadKnowledgeBase();
  }, [loadKnowledgeBase]);

  useEffect(() => {
    if (autoScrollAllowed) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [currentMessages, isGenerating, autoScrollAllowed]);

  useEffect(() => () => {
    abortControllerRef.current?.abort();
    approvalResolverRef.current?.(false);
    approvalResolverRef.current = null;
    flushAssistantUpdate();
  }, [flushAssistantUpdate]);

  const requestToolApproval = useCallback(
    (name: string, args: Record<string, unknown>) =>
      new Promise<boolean>((resolve) => {
        approvalResolverRef.current = resolve;
        setAgentStatus('tool_pending');
        addTrace('等待工具权限确认', name);
        setPendingToolApproval({ name, args });
      }),
    [addTrace],
  );

  const settleToolApproval = useCallback(
    (allowed: boolean) => {
      approvalResolverRef.current?.(allowed);
      approvalResolverRef.current = null;
      addTrace(allowed ? '工具权限已允许' : '工具权限已拒绝', pendingToolApproval?.name);
      setPendingToolApproval(null);
    },
    [addTrace, pendingToolApproval],
  );

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
    setAutoScrollAllowed(scrollHeight - scrollTop - clientHeight < 50);
  };

  const handleKnowledgeFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files ?? []);
    if (selectedFiles.length === 0) return;

    setAgentStatus('preparing');
    addTrace('开始上传文件', `${selectedFiles.length} 个`);

    for (const file of selectedFiles) {
      try {
        await addKnowledgeFile(file);
        addTrace('文件已加入知识库', `${file.name} / ${formatBytes(file.size)}`);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : '文件上传失败';
        addTrace('文件上传失败', `${file.name}: ${errorMessage}`);
      }
    }

    event.target.value = '';
    setAgentStatus('idle');
  };

  const handleDeleteKnowledgeFile = async (fileId: string, fileName: string) => {
    await deleteKnowledgeFile(fileId);
    addTrace('移除知识文件', fileName);
  };

  const handleClearKnowledgeBase = async () => {
    await clearKnowledgeBase();
    clearLastHits();
    addTrace('知识库已清空');
  };

  const generateReply = useCallback(
    async function runGenerateReply(
      convId: string,
      currentContext: Message[],
      toolRound = 0,
    ): Promise<void> {
      const aiMessagePlaceholder: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        createdAt: Date.now() + 1,
      };

      await addMessage(convId, aiMessagePlaceholder);

      let chatResult;
      try {
        setAgentStatus('streaming');
        addTrace('请求模型生成', `第 ${toolRound + 1} 轮`);

        chatResult = await llmClient.chat({
          messages: currentContext,
          signal: abortControllerRef.current?.signal,
          onUpdate: (partialContent) => {
            scheduleAssistantUpdate(convId, partialContent);
          },
        });

        flushAssistantUpdate();
        updateLatestMessage(convId, chatResult.content);
      } catch (err: unknown) {
        flushAssistantUpdate();
        const isAbortError = err instanceof Error && err.name === 'AbortError';
        if (isAbortError) {
          setAgentStatus('aborted');
          addTrace('生成已停止');
        } else {
          const errorMessage = err instanceof Error ? err.message : '未知错误';
          setAgentStatus('failed');
          addTrace('模型请求失败', errorMessage);
          updateLatestMessage(convId, `请求失败：${errorMessage}`);
        }
        return;
      }

      const toolCalls: ToolCall[] = [
        ...(chatResult.tool_calls || []),
        ...recoverToolCallsFromText(chatResult.content),
      ];

      let assistantContent = chatResult.content;
      if (toolCalls.length > 0 && toolRound >= MAX_TOOL_CALL_ROUNDS) {
        assistantContent = chatResult.content
          ? `${chatResult.content}\n\n[系统提示] 工具调用已达到最大轮数，已停止继续递归。`
          : '[系统提示] 工具调用已达到最大轮数，已停止继续递归。';
        updateLatestMessage(convId, assistantContent);
        addTrace('工具轮数触顶', `${MAX_TOOL_CALL_ROUNDS} 轮`);
      }

      await persistLatestMessage(
        convId,
        assistantContent,
        toolCalls.length > 0 ? toolCalls : undefined,
      );

      if (toolCalls.length === 0 || toolRound >= MAX_TOOL_CALL_ROUNDS) {
        setAgentStatus('completed');
        addTrace('回答完成');
        return;
      }

      const assistantMsgWithTool: Message = {
        ...aiMessagePlaceholder,
        content: assistantContent,
        tool_calls: toolCalls,
      };
      const nextContext = [...currentContext, assistantMsgWithTool];

      for (const tool of toolCalls) {
        const toolDefinition = myTools.find((item) => item.function.name === tool.name);
        let toolResult = JSON.stringify({
          success: false,
          error: '工具调用失败：未找到对应工具处理函数。',
        });

        if (!toolDefinition) {
          addTrace('工具不存在', tool.name);
        } else {
          const args = parseToolArguments(tool.arguments);
          const validation = validateToolArguments(tool.name, args, myTools);

          if (!validation.ok) {
            toolResult = JSON.stringify({ success: false, error: validation.error });
            addTrace('工具参数校验失败', validation.error);
          } else {
            const approved = await requestToolApproval(tool.name, validation.args);
            if (!approved) {
              toolResult = JSON.stringify({ success: false, error: '用户拒绝执行该工具。' });
            } else {
              setAgentStatus('tool_running');
              addTrace('执行工具', tool.name);
              updateLatestMessage(convId, `[系统提示] 正在调用工具 ${tool.name} ...`);
              toolResult = JSON.stringify(await executeGovernedTool(tool.name, validation.args));
              addTrace('工具执行完成', tool.name);
            }
          }
        }

        const toolMsg: Message = {
          id: crypto.randomUUID(),
          role: 'tool',
          name: tool.id,
          content: toolResult,
          createdAt: Date.now() + 2,
        };

        await addMessage(convId, toolMsg);
        nextContext.push(toolMsg);
      }

      await runGenerateReply(convId, nextContext, toolRound + 1);
    },
    [
      addMessage,
      addTrace,
      flushAssistantUpdate,
      persistLatestMessage,
      requestToolApproval,
      scheduleAssistantUpdate,
      updateLatestMessage,
    ],
  );

  const handleSend = async () => {
    const question = input.trim();
    if (!question || isGenerating) return;

    resetTrace('收到用户问题', question.slice(0, 80));
    setAgentStatus('preparing');
    setIsGenerating(true);
    setAutoScrollAllowed(true);
    abortControllerRef.current = new AbortController();

    try {
      let targetConvId = id ?? null;
      let historyToSend: Message[] = [];

      if (!targetConvId) {
        targetConvId = await createConversation(`${question.slice(0, 15)}...`);
        navigate(`/chat/${targetConvId}`);
      } else {
        const conversation = conversations.find((item) => item.id === targetConvId);
        if (!conversation) throw new Error('当前会话不存在，请重新选择会话。');
        historyToSend = conversation.messages.slice(-MAX_CONTEXT_MESSAGES);
      }

      setAgentStatus('retrieving');
      let retrievedHits = [] as Awaited<ReturnType<typeof searchKnowledge>>;
      if (knowledgeChunkCount > 0) {
        try {
          retrievedHits = await searchKnowledge(question, 4);
        } catch (error) {
          addTrace(
            '知识库检索降级',
            error instanceof Error ? error.message : '检索服务不可用',
          );
        }
      }
      const knowledgeContext = buildKnowledgeContext(retrievedHits);
      const knowledgeMessages = knowledgeContext ? [createSystemMessage(knowledgeContext)] : [];
      addTrace(
        '知识库检索',
        retrievedHits.length > 0
          ? `命中 ${retrievedHits.length} 个片段`
          : knowledgeChunkCount > 0
            ? '未命中或已降级'
            : '无本地知识文件',
      );

      const userMessage: Message = {
        id: crypto.randomUUID(),
        role: 'user',
        content: question,
        createdAt: Date.now(),
      };

      await addMessage(targetConvId, userMessage);
      setInput('');
      await generateReply(targetConvId, [...knowledgeMessages, ...historyToSend, userMessage]);
    } catch (error) {
      const isAbortError = error instanceof Error && error.name === 'AbortError';
      setAgentStatus(isAbortError ? 'aborted' : 'failed');
      addTrace(
        isAbortError ? '发送已停止' : '发送流程失败',
        error instanceof Error ? error.message : '未知错误',
      );
    } finally {
      flushAssistantUpdate();
      setIsGenerating(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
    if (pendingToolApproval) {
      settleToolApproval(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  return (
    <div className="chat-page">
      <header className="chat-header">
        <div className="title">{currentConv ? currentConv.title : '新的对话'}</div>
        <div className="model-badge">引擎：{modelBadge}</div>
      </header>

      <div className="chat-workspace">
        <div className="messages-area" onScroll={handleScroll}>
          {hiddenMessageCount > 0 && (
            <div className="history-window-notice">
              已隐藏较早 {hiddenMessageCount} 条消息，以降低长会话 DOM 压力。
            </div>
          )}

          {currentMessages.length === 0 ? (
            <div className="empty-chat-state">
              <h2>你好，有什么我可以帮你？</h2>
              <p>本地知识库、流式响应、工具确认和 Agent Trace 已就绪。</p>
            </div>
          ) : (
            renderedMessages.map((message) => (
              <ChatMessage key={message.id} message={message} />
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        <aside className="agent-trace-panel" aria-label="Agent trace">
          <div className="agent-trace-header">
            <div>
              <span>Agent Trace</span>
              <strong>{agentStatusLabels[agentStatus]}</strong>
            </div>
            <i className={`agent-status-dot ${agentStatus}`} />
          </div>
          <ol className="agent-trace-list">
            {traceEvents.length === 0 ? (
              <li className="agent-trace-empty">等待下一次请求</li>
            ) : (
              traceEvents.map((event) => (
                <li key={event.id}>
                  <time>
                    {new Date(event.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </time>
                  <div>
                    <strong>{event.label}</strong>
                    {event.detail && <span>{event.detail}</span>}
                  </div>
                </li>
              ))
            )}
          </ol>

          <section className="monitor-sdk-panel" aria-label="Sky Monitor SDK">
            <div className="monitor-sdk-head">
              <div>
                <span>Sky Monitor SDK</span>
                <strong className={`monitor-risk ${monitorInsight.riskLevel}`}>
                  {monitorInsight.riskLevel}
                </strong>
              </div>
              <button type="button" onClick={clearMonitorEvents}>
                清空
              </button>
            </div>

            <div className="monitor-metrics">
              <div>
                <span>Events</span>
                <strong>{monitorInsight.eventCount}</strong>
              </div>
              <div>
                <span>TTFT</span>
                <strong>{formatMetric(monitorInsight.avgTTFT)}</strong>
              </div>
              <div>
                <span>TTLB</span>
                <strong>{formatMetric(monitorInsight.avgTTLB)}</strong>
              </div>
              <div>
                <span>Stall</span>
                <strong>{monitorInsight.stallCount}</strong>
              </div>
            </div>

            <p>{monitorInsight.summary}</p>
            <div className="monitor-queue">离线队列：{monitorQueueSize}</div>

            <div className="monitor-event-list">
              {monitorEvents.slice(-5).map((event) => (
                <div key={event.id} className={`monitor-event ${event.severity}`}>
                  <span>{event.type}</span>
                  <strong>{event.name}</strong>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>

      <div className="input-area-container">
        <section className="knowledge-panel" aria-label="Knowledge base">
          <div className="knowledge-panel-head">
            <div>
              <strong>知识库</strong>
              <span>
                {knowledgeFiles.length} 个文件 / {knowledgeChunkCount} 个片段
              </span>
            </div>
            <div className="knowledge-actions">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={knowledgeLoading}
              >
                上传文件
              </button>
              <button
                type="button"
                onClick={() => void handleClearKnowledgeBase()}
                disabled={knowledgeFiles.length === 0 || knowledgeLoading}
              >
                清空
              </button>
            </div>
          </div>

          <input
            ref={fileInputRef}
            className="knowledge-file-input"
            type="file"
            accept={knowledgeAccept}
            multiple
            onChange={(event) => void handleKnowledgeFileChange(event)}
          />

          {knowledgeError && <div className="knowledge-error">{knowledgeError}</div>}

          {knowledgeFiles.length > 0 && (
            <div className="knowledge-file-list">
              {knowledgeFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  className="knowledge-file-chip"
                  title="移除文件"
                  onClick={() => void handleDeleteKnowledgeFile(file.id, file.name)}
                >
                  <span>{file.name}</span>
                  <em>{file.chunkCount} 段</em>
                </button>
              ))}
            </div>
          )}

          {knowledgeHits.length > 0 && (
            <div className="knowledge-hit-list">
              {knowledgeHits.map((hit) => (
                <span key={hit.id}>
                  {hit.fileName} · 片段 {hit.index + 1}
                </span>
              ))}
            </div>
          )}
        </section>

        <div className="input-toolbar">
          {isGenerating && (
            <button className="stop-btn" type="button" onClick={handleStop}>
              停止生成
            </button>
          )}
        </div>
        <div className="input-wrapper">
          <textarea
            className="chat-textarea"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入你的问题... (Shift + Enter 换行)"
            rows={2}
          />
          <button
            className="send-btn"
            type="button"
            onClick={() => void handleSend()}
            disabled={!input.trim() || isGenerating}
          >
            发送
          </button>
        </div>
      </div>

      {pendingToolApproval && (
        <div className="tool-approval-backdrop" role="presentation">
          <div className="tool-approval-dialog" role="dialog" aria-modal="true">
            <div className="tool-approval-kicker">Tool Permission</div>
            <h3>允许模型调用工具？</h3>
            <p>模型请求执行受控工具，确认后才会把工具结果回填给模型继续推理。</p>
            <div className="tool-approval-meta">
              <span>工具</span>
              <strong>{pendingToolApproval.name}</strong>
            </div>
            <pre>{JSON.stringify(pendingToolApproval.args, null, 2)}</pre>
            <div className="tool-approval-actions">
              <button className="tool-deny-btn" type="button" onClick={() => settleToolApproval(false)}>
                拒绝
              </button>
              <button className="tool-allow-btn" type="button" onClick={() => settleToolApproval(true)}>
                允许执行
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
