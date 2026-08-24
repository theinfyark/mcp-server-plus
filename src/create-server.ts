import { randomUUID } from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type {
  AuthOptions,
  CreateServerOptions,
  Logger,
  Middleware,
  PromptDefinition,
  RequestContext,
  ResourceDefinition,
  ToolDefinition,
  ToolResult,
} from "./types.js";
import { AuthError, ForbiddenError, McpKitError } from "./types.js";
import { createLogger, createMetrics } from "./observability.js";
import {
  assertAuthorized,
  createAuthMiddleware,
  runMiddleware,
} from "./middleware.js";

function textResult(text: string, isError = false): ToolResult {
  return { content: [{ type: "text", text }], isError };
}

/**
 * High-level MCP server builder.
 *
 * @example
 * ```ts
 * const server = createMcpServer({ name: "demo", version: "1.0.0" });
 * server.tool("weather", weatherTool);
 * await server.start();
 * ```
 */
export class McpKitServer {
  readonly name: string;
  readonly version: string;
  private readonly mcp: McpServer;
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly prompts = new Map<string, PromptDefinition>();
  private readonly resources = new Map<string, ResourceDefinition>();
  private readonly middleware: Middleware[] = [];
  private readonly logger: Logger;
  private readonly metrics = createMetrics();
  private readonly auth?: AuthOptions;
  private started = false;

  constructor(options: CreateServerOptions) {
    this.name = options.name;
    this.version = options.version;
    this.logger = options.logger ?? createLogger(options.name);
    this.auth = options.auth;
    this.middleware.push(...(options.middleware ?? []));
    if (options.auth) {
      this.middleware.unshift(createAuthMiddleware(options.auth));
    }

    this.mcp = new McpServer({
      name: options.name,
      version: options.version,
      ...(options.instructions ? { instructions: options.instructions } : {}),
    });
  }

  /** Add middleware around tool invocations. */
  use(mw: Middleware): this {
    this.middleware.push(mw);
    return this;
  }

  /**
   * Register a tool.
   *
   * @example
   * server.tool("weather", weatherTool);
   */
  tool<TArgs extends Record<string, unknown> = Record<string, unknown>>(
    name: string,
    definition: ToolDefinition<TArgs>,
  ): this {
    if (this.tools.has(name)) {
      throw new McpKitError(`Tool already registered: ${name}`, "DUPLICATE_TOOL");
    }
    this.tools.set(name, definition as ToolDefinition);

    this.mcp.registerTool(
      name,
      {
        title: definition.title ?? name,
        description: definition.description ?? name,
        ...(definition.inputSchema ? { inputSchema: definition.inputSchema } : {}),
      },
      async (args, _extra) => {
        return this.invokeTool(name, (args ?? {}) as Record<string, unknown>);
      },
    );

    return this;
  }

  /** Register a prompt template. */
  prompt(name: string, definition: PromptDefinition): this {
    if (this.prompts.has(name)) {
      throw new McpKitError(`Prompt already registered: ${name}`, "DUPLICATE_PROMPT");
    }
    this.prompts.set(name, definition);

    // SDK 1.29+ requires Zod raw shapes for registerPrompt argsSchema
    let argsSchema = definition.argsSchema;
    if (!argsSchema && definition.arguments?.length) {
      const shape: Record<string, z.ZodTypeAny> = {};
      for (const a of definition.arguments) {
        let field = z.string();
        if (a.description) field = field.describe(a.description);
        shape[a.name] = a.required ? field : field.optional();
      }
      argsSchema = shape;
    }

    this.mcp.registerPrompt(
      name,
      {
        title: name,
        description: definition.description ?? name,
        ...(argsSchema && Object.keys(argsSchema).length ? { argsSchema } : {}),
      },
      async (args) => {
        this.metrics.inc("promptGets");
        const ctx = this.createContext({ meta: {} });
        const result = await definition.handler(
          (args ?? {}) as Record<string, string | undefined>,
          ctx,
        );
        // MCP GetPromptResult messages use role user|assistant (no system)
        return {
          messages: result.messages.map((m) => ({
            role: (m.role === "system" ? "user" : m.role) as "user" | "assistant",
            content: m.content,
          })),
        };
      },
    );

    return this;
  }

  /** Register a static resource URI. */
  resource(uri: string, definition: ResourceDefinition): this {
    if (this.resources.has(uri)) {
      throw new McpKitError(`Resource already registered: ${uri}`, "DUPLICATE_RESOURCE");
    }
    this.resources.set(uri, definition);

    this.mcp.registerResource(
      definition.name ?? uri,
      uri,
      {
        description: definition.description,
        mimeType: definition.mimeType,
      },
      async (url) => {
        this.metrics.inc("resourceReads");
        const ctx = this.createContext({ meta: {} });
        const result = await definition.handler(url, ctx);
        // Normalize to MCP ReadResourceResult (text | blob discriminant)
        return {
          contents: result.contents.map((item) => {
            if ("blob" in item && item.blob !== undefined) {
              return {
                uri: item.uri,
                blob: item.blob,
                ...(item.mimeType ? { mimeType: item.mimeType } : {}),
              };
            }
            return {
              uri: item.uri,
              text: "text" in item && item.text !== undefined ? item.text : "",
              ...(item.mimeType ? { mimeType: item.mimeType } : {}),
            };
          }),
        };
      },
    );

    return this;
  }

  /** In-process tool invocation (great for tests). */
  async invokeTool(
    name: string,
    args: Record<string, unknown> = {},
    meta: Record<string, unknown> = {},
  ): Promise<ToolResult> {
    const definition = this.tools.get(name);
    if (!definition) {
      throw new McpKitError(`Unknown tool: ${name}`, "UNKNOWN_TOOL");
    }

    const ctx = this.createContext({ toolName: name, meta });
    const started = Date.now();

    try {
      const result = await runMiddleware(this.middleware, ctx, async () => {
        assertAuthorized(ctx, definition.roles, definition.scopes);
        return definition.handler(args, ctx);
      });
      this.metrics.observeTool(name, Date.now() - started, !result.isError);
      this.logger.debug("tool.ok", name, `${Date.now() - started}ms`);
      return result;
    } catch (err) {
      this.metrics.observeTool(name, Date.now() - started, false);
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error("tool.error", name, message);
      const result = textResult(message, true);
      if (err instanceof AuthError || err instanceof ForbiddenError) {
        result.code = err.code;
      }
      return result;
    }
  }

  metricsSnapshot() {
    return this.metrics.snapshot();
  }

  listTools() {
    return [...this.tools.keys()];
  }

  listPrompts() {
    return [...this.prompts.keys()];
  }

  listResources() {
    return [...this.resources.keys()];
  }

  /** Underlying SDK server (advanced). */
  get sdk(): McpServer {
    return this.mcp;
  }

  /**
   * Start over stdio (default MCP transport).
   * Streaming is handled by the MCP transport layer.
   */
  async start(): Promise<void> {
    if (this.started) return;
    const transport = new StdioServerTransport();
    await this.mcp.connect(transport);
    this.started = true;
    this.logger.info(`MCP server "${this.name}" listening on stdio`);
  }

  private createContext(input: {
    toolName?: string;
    meta: Record<string, unknown>;
  }): RequestContext {
    return {
      requestId: randomUUID(),
      toolName: input.toolName,
      meta: input.meta,
      metrics: this.metrics,
      log: this.logger,
    };
  }
}

/** Factory matching the toolkit DX. */
export function createMcpServer(options: CreateServerOptions): McpKitServer {
  return new McpKitServer(options);
}

/** Alias used in docs / examples. */
export const createServer = createMcpServer;

export function toolResult(text: string, isError = false): ToolResult {
  return textResult(text, isError);
}
