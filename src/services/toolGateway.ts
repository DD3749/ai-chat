import { apiRequest, isProductionProxyMode } from './apiClient';
import { myToolHandlers } from './toolsRegistry';

export async function executeGovernedTool(
  toolName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!isProductionProxyMode()) {
    const handler = myToolHandlers[toolName];
    if (!handler) throw new Error('工具调用失败：未找到对应工具处理函数。');
    return handler(args);
  }

  const authorization = await apiRequest<{ capability: string }>('/api/tools/authorize', {
    method: 'POST',
    body: JSON.stringify({ toolName, args, userConfirmed: true }),
  });
  const execution = await apiRequest<{ result: unknown }>('/api/tools/execute', {
    method: 'POST',
    body: JSON.stringify({ capability: authorization.capability, args }),
  });
  return execution.result;
}
