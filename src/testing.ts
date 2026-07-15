import type { McpKitServer } from "./create-server.js";
import type { ToolResult } from "./types.js";

/**
 * Testing helpers — invoke tools without a live transport.
 */
export async function callTool(
  server: McpKitServer,
  name: string,
  args: Record<string, unknown> = {},
  meta: Record<string, unknown> = {},
): Promise<ToolResult> {
  return server.invokeTool(name, args, meta);
}

export function expectText(result: ToolResult): string {
  const part = result.content.find((c) => c.type === "text");
  if (!part) throw new Error("Expected text content in tool result");
  return part.text;
}
