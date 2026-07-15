import type { ZodRawShape } from "zod";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface TextContent {
  type: "text";
  text: string;
}

export interface ToolResult {
  content: TextContent[];
  isError?: boolean;
  [key: string]: unknown;
}

export interface MetricsSnapshot {
  toolCalls: number;
  toolErrors: number;
  promptGets: number;
  resourceReads: number;
  byTool: Record<string, { calls: number; errors: number; totalMs: number }>;
}

export interface RequestContext {
  requestId: string;
  toolName?: string;
  auth?: AuthContext;
  meta: Record<string, unknown>;
  metrics: Metrics;
  log: Logger;
}

export interface AuthContext {
  authenticated: boolean;
  subject?: string;
  roles: string[];
  scopes: string[];
  claims: Record<string, unknown>;
}

export interface Logger {
  debug: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

export interface Metrics {
  inc: (key: string, by?: number) => void;
  observeTool: (name: string, ms: number, ok: boolean) => void;
  snapshot: () => MetricsSnapshot;
}

export type Middleware = (
  ctx: RequestContext,
  next: () => Promise<ToolResult>,
) => Promise<ToolResult>;

export type ToolHandler<TArgs extends Record<string, unknown> = Record<string, unknown>> = (
  args: TArgs,
  ctx: RequestContext,
) => Promise<ToolResult> | ToolResult;

export interface ToolDefinition<TArgs extends Record<string, unknown> = Record<string, unknown>> {
  description?: string;
  title?: string;
  inputSchema?: ZodRawShape;
  handler: ToolHandler<TArgs>;
  /** Required roles (any) */
  roles?: string[];
  /** Required scopes (all) */
  scopes?: string[];
}

export interface PromptDefinition {
  description?: string;
  /** Declarative args (converted to Zod for SDK registerPrompt). */
  arguments?: Array<{ name: string; description?: string; required?: boolean }>;
  /** Optional Zod raw shape for prompt args (SDK 1.29+ argsSchema). */
  argsSchema?: ZodRawShape;
  handler: (
    args: Record<string, string | undefined>,
    ctx: RequestContext,
  ) => Promise<{ messages: Array<{ role: "user" | "assistant" | "system"; content: { type: "text"; text: string } }> }> | {
    messages: Array<{ role: "user" | "assistant" | "system"; content: { type: "text"; text: string } }>;
  };
}

/** Resource content must include either `text` or `blob` (MCP ReadResourceResult). */
export type ResourceContents =
  | { uri: string; text: string; mimeType?: string; _meta?: Record<string, unknown> }
  | { uri: string; blob: string; mimeType?: string; _meta?: Record<string, unknown> };

export interface ResourceDefinition {
  name?: string;
  description?: string;
  mimeType?: string;
  handler: (
    uri: URL,
    ctx: RequestContext,
  ) => Promise<{ contents: ResourceContents[] }> | { contents: ResourceContents[] };
}

export interface AuthOptions {
  /** Static API key expected in ctx.meta.apiKey or Authorization */
  apiKey?: string;
  /** Resolve auth from raw headers / env */
  authenticate?: (meta: Record<string, unknown>) => AuthContext | Promise<AuthContext>;
  /** If true, unauthenticated tool calls fail */
  required?: boolean;
}

export interface CreateServerOptions {
  name: string;
  version: string;
  instructions?: string;
  auth?: AuthOptions;
  logger?: Logger;
  middleware?: Middleware[];
}

export class McpKitError extends Error {
  readonly code: string;
  constructor(message: string, code = "MCP_KIT_ERROR") {
    super(message);
    this.name = "McpKitError";
    this.code = code;
  }
}

export class AuthError extends McpKitError {
  constructor(message = "Unauthorized") {
    super(message, "UNAUTHORIZED");
    this.name = "AuthError";
  }
}

export class ForbiddenError extends McpKitError {
  constructor(message = "Forbidden") {
    super(message, "FORBIDDEN");
    this.name = "ForbiddenError";
  }
}
