# ai-chat 项目全链路构建说明书

> 本文讲解 `study/demo-mastery` 的前端构建过程。当前 `production` 分支的服务端与部署架构以 `docs/PRODUCTION_ARCHITECTURE.md` 为准。

本文目标是把项目的构建思路、代码结构、关键实现与设计取舍一次性讲清楚，帮助你达到两个效果：

1. 能解释这个项目是如何从 0 到 1 构建出来的
2. 能解释每段关键代码为什么这么写，而不是只会描述功能

## 1. 项目定位与设计目标

这个项目是一个纯前端 AI Chat 应用，核心目标不是做一个聊天界面，而是验证前端在没有后端兜底时，是否能独立承载以下复杂能力：

1. 流式通信与分片容错
2. Tool Calling 闭环执行
3. 本地长期持久化
4. 跨标签页数据同步
5. 高频更新下的性能与一致性
6. 可构建、可 lint 的工程质量底线

这套目标决定了项目架构必须优先保证稳定性和可维护性，而不是先堆 UI。

## 2. 技术选型与选择理由

### 2.1 React + TypeScript + Vite

选择原因：

1. React 适合组件化构建复杂交互。
2. TypeScript 让消息结构、工具调用结构、配置结构可被静态约束。
3. Vite 启动快、构建快，适合高频迭代。

### 2.2 Zustand

选择原因：

1. 代码体量小，避免 Redux 模板开销。
2. 订阅粒度细，适合流式输出这种高频更新场景。
3. 与 persist 中间件配合简单，设置状态可直接持久化。

### 2.3 IndexedDB + idb

选择原因：

1. 聊天历史长期增长，localStorage 的容量与同步阻塞风险较高。
2. IndexedDB 异步、容量更大，更适合会话与消息存储。
3. idb 封装了原生 API，代码可读性更高。

### 2.4 react-markdown + rehype-highlight

选择原因：

1. LLM 回复大量包含 markdown 和代码块。
2. 需要在前端直接完成渲染和高亮。
3. 为避免首屏体积过大，后续配合手动分包。

## 3. 目录结构与职责拆分

src 目录主要分为 6 层：

1. pages：页面级编排。ChatPage 负责主流程，SettingsPage 负责配置。
2. components：纯展示组件。Sidebar 和 ChatMessage。
3. stores：状态容器。chatStore 处理会话，settingStore 处理模型配置。
4. services：基础服务。db 持久化、llmClient 网络层、toolsRegistry 工具定义。
5. types：全局类型定义。
6. App/main：应用入口与路由组织。

拆分原则：

1. 页面层负责流程，不直接处理底层协议细节。
2. 服务层负责外部系统交互，不关心页面展示。
3. store 负责状态生命周期，不嵌入网络协议解析逻辑。

## 4. 启动流程是如何串起来的

### 4.1 main 层

应用由 main.tsx 启动，createRoot 挂载根组件并启用 StrictMode。

为什么这样写：

1. StrictMode 有助于开发期暴露副作用问题。
2. 根组件职责最小化，避免把业务逻辑放在入口。

### 4.2 App 层

App.tsx 做三件事：

1. 提供 BrowserRouter。
2. 懒加载 ChatPage 和 SettingsPage，降低首屏同步开销。
3. 在布局层监听 BroadcastChannel，实现跨标签页同步刷新。

为什么这样写：

1. 懒加载把页面依赖拆离首包，首屏更轻。
2. 同步监听放在应用布局层，保证所有页面共享同一刷新策略。
3. Sidebar 常驻，主内容区通过路由切换，提高交互连续性。

## 5. 类型系统怎么设计，为什么这么设计

types/index.ts 定义了 Role、Message、ToolCall、Conversation、Settings 等核心模型。

关键设计点：

1. ToolCall.arguments 固定为字符串，保持与主流模型协议一致。
2. Message.role 支持 tool，支持工具消息回填上下文。
3. Message.name 在 tool 消息中用于承载 tool_call_id。

为什么这样写：

1. 模型侧协议与前端数据结构必须可映射，不能依赖隐式约定。
2. 统一类型后，页面和服务层都能复用，减少重复定义。
3. 对接不同厂商时，靠映射函数做协议转换，不污染业务层。

## 6. 设置状态链路如何构建

settingStore.ts 使用 Zustand + persist 维护 provider、model、apiKey、baseUrl。

设计动机：

1. 设置数据体量小，放 localStorage 足够。
2. 配置需要跨页面共享，store 是天然共享点。
3. 用户刷新页面后配置要保留，persist 比手写同步逻辑更稳。

代码上的关键动作：

1. setProvider 控制当前模型供应商。
2. setModel、setApiKey、setBaseUrl 都做浅层不可变更新。
3. 默认 Ollama 地址走本地代理路径，降低跨域门槛。

## 7. 会话状态链路如何构建

chatStore.ts 是项目主状态中心，管理 conversations、activeId、loading 与全部会话动作。

### 7.1 loadConversations

从 IndexedDB 拉取并回填内存。

为什么这样写：

1. 页面刷新后优先从本地恢复，避免空白状态。
2. activeId 在首次加载时自动选首个会话，保证可用默认焦点。

### 7.2 createConversation / deleteConversation / addMessage

每个动作都采用同一套路：

1. 先写 DB。
2. 再更新内存 state。
3. 最后通过 BroadcastChannel 广播 DB_UPDATED。

为什么这样写：

1. 以 DB 为真实源，避免多标签页出现先后不一致。
2. 广播让其他标签页被动刷新，减少轮询。

### 7.3 updateLatestMessage 与 persistLatestMessage 两段式

这是后期修复的关键设计：

1. updateLatestMessage 只负责流式阶段实时刷新 UI。
2. persistLatestMessage 在阶段结束后把最后一条 assistant 消息持久化到 DB，并同步内存。

为什么这样写：

1. 实时体验要求高，UI 必须快。
2. 数据可靠性要求高，最终态必须落库。
3. 两段式拆分比“每个分片都写 DB”更平衡性能和一致性。

## 8. 持久化层如何实现

db.ts 封装了所有 IndexedDB 访问。

### 8.1 initDB

只初始化一次 dbPromise，并在 upgrade 阶段创建 conversations store 与 by-date 索引。

为什么这样写：

1. 单例连接避免重复 open 开销。
2. 按 updatedAt 建索引，便于按最近会话排序。

### 8.2 getAllConversations

读取索引后 reverse，使最新会话排前。

为什么这样写：

1. 聊天产品里最新会话优先展示是默认交互预期。

### 8.3 addMessage

在事务里读取会话、追加消息、更新 updatedAt、写回。

为什么这样写：

1. 保证会话与消息更新原子化。
2. 避免“消息加了但时间没更新”的 UI 排序异常。

### 8.4 updateLatestAssistantMessage

更新最后一条 assistant 消息 content 与可选 tool_calls。

为什么这样写：

1. 对应流式阶段结束后的最终一致性写入。
2. 精准更新最后一条可避免整段重建和误覆盖。

## 9. 网络层如何支持多供应商与流式

llmClient.ts 负责供应商适配、流式读取、工具调用信息拼装。

### 9.1 统一入口 chat

流程：

1. 从 settingStore 读取 provider、model、baseUrl、apiKey。
2. 把 Message 映射成各厂商可接受的 payload。
3. 按 provider 分发到 streamOllamaChat 或 streamOpenAIChat。

为什么这样写：

1. 页面层只关心 messages 与结果，不关心厂商差异。
2. 供应商切换不影响上层流程。

### 9.2 payload 映射

关键映射点：

1. assistant 的 tool_calls 需要透传。
2. role=tool 的消息需要 tool_call_id，项目中借位使用 name 字段承载。

为什么这样写：

1. 与模型协议对齐。
2. 避免在 Message 结构里引入额外冗余字段。

### 9.3 Ollama 流式处理

采用 reader + decoder + buffer 拼接，逐行 JSON.parse。

为什么这样写：

1. 分片可能截断。
2. 保留残片可保证只 parse 完整 JSON。
3. 检测到 tool_calls 时可提前返回，让上层进入工具流程。

### 9.4 OpenAI/DeepSeek SSE 处理

核心点：

1. 识别 data: 前缀和 [DONE] 终止。
2. delta.content 累加文本并回调 onUpdate。
3. delta.tool_calls 按 index 累加 arguments，解决参数被分段传输问题。

为什么这样写：

1. 工具参数通常是分片到多帧的，不累加会得到无效 JSON。
2. index 维度缓存是为了稳定组装多工具并发返回场景。

### 9.5 类型收敛

项目后期把 any 改成明确接口，如 ProviderMessagePayload、OpenAIToolCallDelta。

为什么这样写：

1. 降低运行时类型误判。
2. 让 lint 与 build 成为可执行质量门槛。

## 10. Tool Registry 如何设计

toolsRegistry.ts 定义了两层：

1. myTools：给模型看的函数描述（名称、参数 schema、说明）。
2. myToolHandlers：前端本地执行实现。

为什么这样写：

1. 工具声明与执行分离，便于后续扩展。
2. 模型可见信息和本地实现职责不同，拆分更清晰。

参数处理策略：

1. handler 入参统一为 Record<string, unknown>。
2. 内部再做类型窄化，避免直接信任模型输入。

## 11. ChatPage 为什么是流程核心

ChatPage.tsx 承担了编排职责，是整个项目最复杂文件。

### 11.1 输入发送流程

步骤：

1. 校验空输入与并发生成状态。
2. 若无会话则创建新会话并导航。
3. 写入用户消息。
4. 启动 generateReply 递归流程。

为什么这样写：

1. 空状态可直接提问，降低用户路径复杂度。
2. 保证每次提问都挂到真实会话 ID。

### 11.2 generateReply 递归流程

每一轮做四件事：

1. 先插入 assistant 占位消息。
2. 调用 llmClient.chat，流式回调实时刷最后一条内容。
3. 结束后调用 persistLatestMessage 落库最终态。
4. 如果有工具调用，则执行工具并回填上下文，再递归下一轮。

为什么这样写：

1. 占位消息让 UI 立即可见，避免“网络中”空白。
2. 持久化放在阶段结束后，减少 DB 高频写入。
3. 工具调用本质多轮推理，递归比多层循环状态更直观。

### 11.3 工具参数容错

parseToolArguments 会尝试 JSON.parse，失败时返回空对象。

为什么这样写：

1. 模型输出不可信。
2. 避免一个工具参数异常拖垮整轮流程。

### 11.4 本地模型文本泄漏兜底

当 tool_calls 为空但文本中出现 name/arguments 结构时，使用正则提取。

为什么这样写：

1. 部分本地模型会把工具调用当普通文本输出。
2. 兜底提取能提高成功率，减少人工重试。

### 11.5 停止生成与滚动策略

1. AbortController 用于中断请求。
2. autoScrollAllowed 根据用户滚动位置决定是否自动贴底。

为什么这样写：

1. 用户需要可控停止。
2. 高频流式下强制 smooth 滚动会影响体验。

### 11.6 上下文窗口控制

每轮发送前仅保留最近 10 条历史。

为什么这样写：

1. 控制 token 成本与时延。
2. 降低上下文过长导致的失败风险。

## 12. 展示层组件为什么这样拆

### 12.1 Sidebar

职责：

1. 展示会话列表。
2. 新建、切换、删除会话。
3. 跳转设置页。

为什么这样写：

1. 左侧导航是稳定结构，不应和聊天主流程耦合。
2. URL 参数与 activeId 双判断，减少导航状态错位。

### 12.2 ChatMessage

职责：

1. 区分 user、assistant、tool 三类消息渲染。
2. assistant 使用 markdown 渲染与代码高亮。

为什么这样写：

1. 渲染逻辑统一收口，页面层只负责遍历。
2. 把 markdown 重依赖限制在消息组件，利于分包。

### 12.3 SettingsPage

职责：

1. 切换 provider。
2. 配置模型、API Key、Base URL。

为什么这样写：

1. 配置是独立业务上下文，单页维护更清晰。
2. Ollama 特殊说明直接在 UI 告知代理逻辑，降低误配置。

## 13. 构建与工程化是如何收敛的

### 13.1 TypeScript 配置

关键点：

1. verbatimModuleSyntax 强化类型导入边界。
2. moduleResolution=bundler 对齐 Vite。
3. noUnusedLocals/noUnusedParameters 防止无效代码沉积。

### 13.2 ESLint 配置

关键点：

1. 使用 typescript-eslint 推荐规则。
2. 配合 react-hooks 规则约束 hooks 使用。
3. 以 lint 全通过作为提交门槛。

### 13.3 Vite 配置

关键点：

1. server.proxy 把 /api/ollama 转到本地 11434，解决浏览器跨域。
2. manualChunks 拆分 markdown-vendor 与 react-vendor，减少首包压力。

### 13.4 路由懒加载

在 App 层用 lazy + Suspense 加载 ChatPage 和 SettingsPage。

为什么这样写：

1. 首屏仅加载必要路由与框架依赖。
2. 页面级依赖延后加载，提高首屏响应速度。

## 14. 关键设计权衡（面试最重要）

### 14.1 为什么不是每个流式分片都写 DB

1. 每帧写 DB 会增加 IO 压力。
2. 对用户体验价值不大。
3. 采用“实时内存更新 + 结束态落库”更平衡。

### 14.2 为什么 Tool Calling 用递归

1. 模型可能连续触发多轮工具。
2. 递归天然表达“直到无工具调用才结束”。
3. 控制流更清晰，便于调试。

### 14.3 为什么用正则兜底解析工具 JSON

1. 现实模型行为不稳定。
2. 工程目标是成功率，不是理论完美。
3. 兜底仅在标准 tool_calls 缺失时触发，风险可控。

### 14.4 为什么把供应商适配放在 llmClient

1. 页面层不应知道 OpenAI/Ollama 格式差异。
2. 供应商扩展时只动网络层。
3. 业务流程保持稳定，降低维护成本。

## 15. 当前已完成与未完成边界

已完成：

1. 流式通信、工具调用、持久化、多标签同步。
2. 流式一致性修复（最终态落库）。
3. lint 与 build 通过。
4. 路由懒加载与手动分包。

可继续迭代：

1. 对话摘要压缩与长期上下文策略。
2. 工具权限控制与安全审计。
3. 错误分类、重试策略与可观测性埋点。
4. 单元测试与端到端测试补充。

## 16. 一句话总结构建思路

先用清晰的数据模型和状态边界搭好骨架，再把高风险能力（流式、工具调用、持久化一致性）逐个落地，最后用 lint、build、分包和懒加载把工程质量收敛到可交付水平。

这就是这个项目“为什么这样构建、为什么这样写代码”的完整逻辑。

## 17. 每一步对应代码（可直接背诵）

下面按“从启动到消息闭环”的顺序，把每一步的关键代码贴出来。

### 第 1 步：应用启动与根挂载

代码位置：[src/main.tsx](src/main.tsx#L6)

```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
	<StrictMode>
		<App />
	</StrictMode>,
)
```

要点：StrictMode 只在开发期启用额外检查，帮助发现副作用。

### 第 2 步：路由入口、懒加载、跨标签同步

代码位置：[src/App.tsx](src/App.tsx#L7)、[src/App.tsx](src/App.tsx#L8)、[src/App.tsx](src/App.tsx#L18)

```tsx
import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { useChatStore } from './stores/chatStore';
import Sidebar from './components/Sidebar';

const ChatPage = lazy(() => import('./pages/ChatPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function ApplicationLayout() {
	const loadConversations = useChatStore(state => state.loadConversations);

	useEffect(() => {
		loadConversations();

		const syncChannel = new BroadcastChannel('ai_chat_sync');
		syncChannel.onmessage = (e) => {
			if (e.data?.type === 'DB_UPDATED') {
				 loadConversations();
			}
		};
		return () => syncChannel.close();
	}, [loadConversations]);

	return (
		<div className="app-layout">
			<Sidebar />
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
```

要点：路由级 lazy 降低首屏体积；BroadcastChannel 做跨页签增量同步。

### 第 3 步：核心类型约束

代码位置：[src/types/index.ts](src/types/index.ts#L1)、[src/types/index.ts](src/types/index.ts#L3)、[src/types/index.ts](src/types/index.ts#L9)、[src/types/index.ts](src/types/index.ts#L18)、[src/types/index.ts](src/types/index.ts#L26)

```ts
export type Role = 'user' | 'assistant' | 'system' | 'tool';

export interface ToolCall {
	id: string;
	name: string;
	arguments: string;
}

export interface Message {
	id: string;
	role: Role;
	content: string;
	name?: string;
	tool_calls?: ToolCall[];
	createdAt: number;
}

export interface Conversation {
	id: string;
	title: string;
	messages: Message[];
	createdAt: number;
	updatedAt: number;
}

export type AIProvider = 'ollama' | 'openai' | 'deepseek';
```

要点：Message + ToolCall 是整个数据链路协议核心。

### 第 4 步：设置状态（provider/model/key/baseUrl）

代码位置：[src/stores/settingStore.ts](src/stores/settingStore.ts#L30)、[src/stores/settingStore.ts](src/stores/settingStore.ts#L35)、[src/stores/settingStore.ts](src/stores/settingStore.ts#L37)、[src/stores/settingStore.ts](src/stores/settingStore.ts#L40)、[src/stores/settingStore.ts](src/stores/settingStore.ts#L43)

```ts
export const useSettingStore = create<SettingState>()(
	persist(
		(set) => ({
			...defaultSettings,
			setProvider: (provider) => set({ provider }),
			setModel: (provider, model) =>
				set((state) => ({ models: { ...state.models, [provider]: model } })),
			setApiKey: (provider, key) =>
				set((state) => ({ apiKeys: { ...state.apiKeys, [provider]: key } })),
			setBaseUrl: (provider, url) =>
				set((state) => ({ baseUrl: { ...state.baseUrl, [provider]: url } })),
		}),
		{
			name: 'ai-chat-settings',
			storage: createJSONStorage(() => localStorage),
		}
	)
);
```

要点：配置类状态放 localStorage，刷新后不丢。

### 第 5 步：会话状态（增删改查 + 同步广播）

代码位置：[src/stores/chatStore.ts](src/stores/chatStore.ts#L5)、[src/stores/chatStore.ts](src/stores/chatStore.ts#L27)、[src/stores/chatStore.ts](src/stores/chatStore.ts#L72)

```ts
const syncChannel = new BroadcastChannel('ai_chat_sync');

export const useChatStore = create<ChatState>((set, get) => ({
	conversations: [],
	activeId: null,
	loading: false,

	loadConversations: async () => {
		set({ loading: true });
		try {
			const data = await dbService.getAllConversations();
			set({ conversations: data });
			if (data.length > 0 && !get().activeId) {
				set({ activeId: data[0].id });
			}
		} finally {
			set({ loading: false });
		}
	},

	addMessage: async (conversationId, message) => {
		await dbService.addMessage(conversationId, message);
		set((state) => ({
			conversations: state.conversations.map(c =>
				c.id === conversationId
					? { ...c, messages: [...c.messages, message], updatedAt: Date.now() }
					: c
			)
		}));
		syncChannel.postMessage({ type: 'DB_UPDATED' });
	},
}));
```

要点：先写 DB，再更新内存，再广播，顺序固定。

### 第 6 步：流式阶段实时更新 + 结束态落库

代码位置：[src/stores/chatStore.ts](src/stores/chatStore.ts#L85)、[src/stores/chatStore.ts](src/stores/chatStore.ts#L106)

```ts
updateLatestMessage: (conversationId, content) => {
	const { conversations } = get();
	set({
		conversations: conversations.map(c => {
			if (c.id === conversationId) {
				const newMessages = [...c.messages];
				const lastMsg = newMessages[newMessages.length - 1];
				if (lastMsg && lastMsg.role === 'assistant') {
					newMessages[newMessages.length - 1] = { ...lastMsg, content };
				}
				return { ...c, messages: newMessages };
			}
			return c;
		})
	});
},

persistLatestMessage: async (conversationId, content, toolCalls) => {
	await dbService.updateLatestAssistantMessage(conversationId, content, toolCalls);
	set((state) => ({
		conversations: state.conversations.map((c) => {
			if (c.id !== conversationId) return c;
			const newMessages = [...c.messages];
			const lastMsg = newMessages[newMessages.length - 1];
			if (lastMsg && lastMsg.role === 'assistant') {
				newMessages[newMessages.length - 1] = {
					...lastMsg,
					content,
					...(toolCalls ? { tool_calls: toolCalls } : {})
				};
			}
			return { ...c, messages: newMessages, updatedAt: Date.now() };
		})
	}));
	syncChannel.postMessage({ type: 'DB_UPDATED' });
}
```

要点：这就是“体验与一致性分离”的核心实现。

### 第 7 步：IndexedDB 封装与最终态写入

代码位置：[src/services/db.ts](src/services/db.ts#L18)、[src/services/db.ts](src/services/db.ts#L77)

```ts
export const initDB = () => {
	if (!dbPromise) {
		dbPromise = openDB<ChatDB>(DB_NAME, DB_VERSION, {
			upgrade(db) {
				if (!db.objectStoreNames.contains('conversations')) {
					const store = db.createObjectStore('conversations', { keyPath: 'id' });
					store.createIndex('by-date', 'updatedAt');
				}
			},
		});
	}
	return dbPromise;
};

async updateLatestAssistantMessage(conversationId: string, content: string, toolCalls?: ToolCall[]) {
	const db = await initDB();
	const tx = db.transaction('conversations', 'readwrite');
	const store = tx.objectStore('conversations');
	const conv = await store.get(conversationId);

	if (conv && conv.messages.length > 0) {
		const latestIndex = conv.messages.length - 1;
		const latest = conv.messages[latestIndex];
		if (latest.role === 'assistant') {
			conv.messages[latestIndex] = {
				...latest,
				content,
				...(toolCalls ? { tool_calls: toolCalls } : {})
			};
			conv.updatedAt = Date.now();
			await store.put(conv);
		}
	}

	await tx.done;
}
```

要点：updateLatestAssistantMessage 是流式一致性补丁的落点。

### 第 8 步：网络层统一入口与 payload 适配

代码位置：[src/services/llmClient.ts](src/services/llmClient.ts#L41)、[src/services/llmClient.ts](src/services/llmClient.ts#L51)

```ts
async chat({ messages, signal, onUpdate }: ChatOptions): Promise<ChatResult> {
	const state = useSettingStore.getState();
	const provider = state.provider;
	const baseUrl = state.baseUrl[provider];
	const model = state.models[provider];
	const apiKey = state.apiKeys[provider as 'openai' | 'deepseek'];

	const formattedMessages = messages.map((m): ProviderMessagePayload => {
		const base: ProviderMessagePayload = { role: m.role };
		if (m.content) base.content = m.content;
		if (m.role === 'assistant' && m.tool_calls) base.tool_calls = m.tool_calls;
		if (m.role === 'tool' && m.name) base.tool_call_id = m.name;
		return base;
	});

	if (provider === 'ollama') {
		return this.streamOllamaChat(baseUrl, model, formattedMessages, signal, onUpdate);
	}
	if (!apiKey) throw new Error(`请先在设置中配置 ${provider} 的 API Key`);
	return this.streamOpenAIChat(baseUrl, model, apiKey, formattedMessages, signal, onUpdate);
}
```

要点：上层不感知厂商协议差异，适配统一放在 llmClient。

### 第 9 步：OpenAI/DeepSeek SSE 分片解析

代码位置：[src/services/llmClient.ts](src/services/llmClient.ts#L167)、[src/services/llmClient.ts](src/services/llmClient.ts#L173)、[src/services/llmClient.ts](src/services/llmClient.ts#L207)

```ts
const reader = response.body!.getReader();
const decoder = new TextDecoder();
let fullText = '';
let buffer = '';
const toolCallParams: Record<number, { id?: string; name: string; arguments: string }> = {};

while (true) {
	const { done, value } = await reader.read();
	if (done) break;

	buffer += decoder.decode(value, { stream: true });
	const lines = buffer.split('\n');
	buffer = lines.pop() || '';

	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === '' || trimmed === 'data: [DONE]') continue;
		if (trimmed.startsWith('data: ')) {
			const data = JSON.parse(trimmed.slice(6));
			const delta = data.choices?.[0]?.delta;
			if (delta?.content) {
				fullText += delta.content;
				onUpdate?.(fullText);
			}
			if (delta?.tool_calls) {
				for (const tc of delta.tool_calls) {
					const idx = tc.index;
					if (!toolCallParams[idx]) {
						toolCallParams[idx] = { id: tc.id, name: '', arguments: '' };
					}
					if (tc.id) toolCallParams[idx].id = tc.id;
					if (tc.function?.name) toolCallParams[idx].name = tc.function.name;
					if (tc.function?.arguments) toolCallParams[idx].arguments += tc.function.arguments;
				}
			}
		}
	}
}
```

要点：tool 参数是分片累计，不是一次性完整返回。

### 第 10 步：工具协议定义与处理器注册

代码位置：[src/services/toolsRegistry.ts](src/services/toolsRegistry.ts#L19)、[src/services/toolsRegistry.ts](src/services/toolsRegistry.ts#L51)

```ts
export const myTools: ToolDefinition[] = [
	{
		type: "function",
		function: {
			name: "get_weather",
			description: "获取特定城市的当前天气信息",
			parameters: {
				type: "object",
				properties: {
					city: { type: "string", description: "需要查询天气的城市名称" },
				},
				required: ["city"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "get_current_time",
			description: "获取当前的系统时间",
			parameters: { type: "object", properties: {}, required: [] },
		},
	}
];

export const myToolHandlers: Record<string, ToolExecuteFn> = {
	get_weather: async (args) => {
		const city = typeof args.city === 'string' ? args.city : '未知城市';
		await new Promise(resolve => setTimeout(resolve, 800));
		return { success: true, data: `${city} 天气查询结果` };
	},
	get_current_time: () => ({ success: true, time: new Date().toLocaleString() })
};
```

要点：声明给模型看，handler 给前端执行，职责分离。

### 第 11 步：ChatPage 递归闭环核心

代码位置：[src/pages/ChatPage.tsx](src/pages/ChatPage.tsx#L93)、[src/pages/ChatPage.tsx](src/pages/ChatPage.tsx#L148)、[src/pages/ChatPage.tsx](src/pages/ChatPage.tsx#L184)

```ts
const generateReply = async (convId: string, currentContext: Message[]) => {
	const aiMessagePlaceholder: Message = {
		id: crypto.randomUUID(),
		role: 'assistant',
		content: '',
		createdAt: Date.now() + 1
	};
	await addMessage(convId, aiMessagePlaceholder);

	const chatResult = await llmClient.chat({
		messages: currentContext,
		signal: abortControllerRef.current?.signal,
		onUpdate: (partialContent) => updateLatestMessage(convId, partialContent)
	});

	const toolCalls: ToolCall[] = [...(chatResult.tool_calls || [])];
	await persistLatestMessage(convId, chatResult.content, toolCalls.length > 0 ? toolCalls : undefined);

	if (toolCalls.length > 0) {
		const assistantMsgWithTool = { ...aiMessagePlaceholder, content: chatResult.content, tool_calls: toolCalls };
		const nextContext = [...currentContext, assistantMsgWithTool];

		for (const tool of toolCalls) {
			const handler = myToolHandlers[tool.name];
			let toolResult = '工具调用失败：未找到对应工具处理函数';
			if (handler) {
				const args = parseToolArguments(tool.arguments);
				toolResult = JSON.stringify(await handler(args));
			}
			const toolMsg: Message = {
				id: crypto.randomUUID(),
				role: 'tool',
				name: tool.id,
				content: toolResult,
				createdAt: Date.now() + 2
			};
			await addMessage(convId, toolMsg);
			nextContext.push(toolMsg);
		}

		await generateReply(convId, nextContext);
	}
};
```

要点：这段就是“可执行 Agent 闭环”的主战场。

### 第 12 步：构建优化（分包 + 代理）

代码位置：[vite.config.ts](vite.config.ts#L10)、[vite.config.ts](vite.config.ts#L32)

```ts
export default defineConfig({
	plugins: [react()],
	build: {
		rollupOptions: {
			output: {
				manualChunks(id) {
					if (
						id.includes('react-markdown') ||
						id.includes('rehype-highlight') ||
						id.includes('highlight.js')
					) {
						return 'markdown-vendor';
					}
					if (
						id.includes('node_modules/react/') ||
						id.includes('react-dom') ||
						id.includes('react-router-dom')
					) {
						return 'react-vendor';
					}
					return undefined;
				},
			},
		},
	},
	server: {
		proxy: {
			'/api/ollama': {
				target: 'http://127.0.0.1:11434',
				changeOrigin: true,
				rewrite: (path) => path.replace(/^\/api\/ollama/, ''),
			},
		},
	},
})
```

要点：代理解决本地跨域；manualChunks 控制首包结构。
