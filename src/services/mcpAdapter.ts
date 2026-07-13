import type { ToolDefinition } from './toolsRegistry';

type SupportedToolType = ToolDefinition['function']['parameters']['properties'][string]['type'];

export interface MCPJsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, MCPJsonSchema>;
  required?: string[];
}

export interface MCPTool {
  name: string;
  description?: string;
  inputSchema?: MCPJsonSchema;
}

export interface MCPToolCallRequest {
  jsonrpc: '2.0';
  id: string;
  method: 'tools/call';
  params: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

const supportedTypes = new Set<SupportedToolType>([
  'string',
  'number',
  'boolean',
  'object',
  'array',
]);

export function mcpToolToToolDefinition(tool: MCPTool): ToolDefinition {
  const inputSchema = tool.inputSchema ?? { type: 'object', properties: {}, required: [] };

  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description || `MCP tool: ${tool.name}`,
      parameters: {
        type: 'object',
        properties: normalizeProperties(inputSchema.properties ?? {}),
        required: Array.isArray(inputSchema.required) ? inputSchema.required : [],
      },
    },
  };
}

export function mcpToolsToToolDefinitions(tools: MCPTool[]): ToolDefinition[] {
  return tools.map(mcpToolToToolDefinition);
}

export function buildMCPToolCallRequest(
  toolName: string,
  args: Record<string, unknown>,
  id: string = crypto.randomUUID(),
): MCPToolCallRequest {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name: toolName,
      arguments: args,
    },
  };
}

function normalizeProperties(
  properties: Record<string, MCPJsonSchema>,
): ToolDefinition['function']['parameters']['properties'] {
  return Object.fromEntries(
    Object.entries(properties).map(([key, schema]) => [
      key,
      {
        type: normalizeType(schema),
        ...(schema.description ? { description: schema.description } : {}),
      },
    ]),
  );
}

function normalizeType(schema: MCPJsonSchema): SupportedToolType {
  const rawType = Array.isArray(schema.type) ? schema.type.find((item) => item !== 'null') : schema.type;
  if (rawType === 'integer') return 'number';
  if (rawType && supportedTypes.has(rawType as SupportedToolType)) {
    return rawType as SupportedToolType;
  }
  if (schema.properties) return 'object';
  return 'string';
}
