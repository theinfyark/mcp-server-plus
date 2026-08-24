import { describe, it, expect } from "vitest";
import { z } from "zod";
import {
  createServer,
  toolResult,
} from "../src/index.js";
import { callTool, expectText } from "../src/testing.js";

describe("mcp-server-plus", () => {
  it("registers and invokes tools: server.tool('weather', weatherTool)", async () => {
    const weatherTool = {
      description: "Get weather",
      inputSchema: { city: z.string() },
      handler: async ({ city }: { city: string }) =>
        toolResult(`Weather in ${city}: sunny`),
    };

    const server = createServer({ name: "demo", version: "1.0.0" });
    server.tool("weather", weatherTool);

    const result = await callTool(server, "weather", { city: "Paris" });
    expect(expectText(result)).toBe("Weather in Paris: sunny");
    expect(server.listTools()).toEqual(["weather"]);
  });

  it("supports middleware and metrics", async () => {
    const seen: string[] = [];
    const server = createServer({ name: "mw", version: "1.0.0" });
    server.use(async (ctx, next) => {
      seen.push("before");
      const result = await next();
      seen.push("after");
      ctx.metrics.inc("custom");
      return result;
    });
    server.tool("ping", {
      handler: async () => toolResult("pong"),
    });

    await callTool(server, "ping");
    expect(seen).toEqual(["before", "after"]);
    expect(server.metricsSnapshot().toolCalls).toBe(1);
  });

  it("enforces auth when required", async () => {
    const server = createServer({
      name: "secure",
      version: "1.0.0",
      auth: { apiKey: "secret", required: true },
    });
    server.tool("secure-echo", {
      handler: async () => toolResult("ok"),
    });

    const denied = await callTool(server, "secure-echo", {}, {});
    expect(denied.isError).toBe(true);
    expect(denied.code).toBe("UNAUTHORIZED");
    expect(expectText(denied)).toMatch(/api key/i);

    const allowed = await callTool(server, "secure-echo", {}, { apiKey: "secret" });
    expect(allowed.isError).toBeFalsy();
    expect(expectText(allowed)).toBe("ok");
  });

  it("does not treat MCP_API_KEY as a client credential", async () => {
    const prev = process.env.MCP_API_KEY;
    process.env.MCP_API_KEY = "secret-from-env";
    try {
      const server = createServer({
        name: "secure",
        version: "1.0.0",
        auth: { apiKey: process.env.MCP_API_KEY, required: true },
      });
      server.tool("ping", { handler: async () => toolResult("ok") });

      const denied = await callTool(server, "ping", {}, {});
      expect(denied.isError).toBe(true);
      expect(denied.code).toBe("UNAUTHORIZED");

      const allowed = await callTool(
        server,
        "ping",
        {},
        { apiKey: "secret-from-env" },
      );
      expect(allowed.isError).toBeFalsy();
      expect(expectText(allowed)).toBe("ok");
    } finally {
      if (prev === undefined) delete process.env.MCP_API_KEY;
      else process.env.MCP_API_KEY = prev;
    }
  });

  it("enforces role-based authorization", async () => {
    const server = createServer({
      name: "rbac",
      version: "1.0.0",
      auth: {
        authenticate: async () => ({
          authenticated: true,
          roles: ["viewer"],
          scopes: [],
          claims: {},
        }),
      },
    });

    server.tool("admin-only", {
      roles: ["admin"],
      handler: async () => toolResult("nope"),
    });

    const result = await callTool(server, "admin-only");
    expect(result.isError).toBe(true);
    expect(expectText(result)).toMatch(/roles/i);
  });

  it("registers prompts and resources without throwing", () => {
    const server = createServer({ name: "regs", version: "1.0.0" });
    server.prompt("greet", {
      description: "Greet",
      arguments: [{ name: "name", required: true }],
      handler: async ({ name }) => ({
        messages: [
          { role: "user", content: { type: "text", text: `Hello ${name}` } },
        ],
      }),
    });
    server.resource("memo://x", {
      description: "memo",
      mimeType: "text/plain",
      handler: async (uri) => ({
        contents: [{ uri: uri.href, text: "hi", mimeType: "text/plain" }],
      }),
    });

    expect(server.listPrompts()).toEqual(["greet"]);
    expect(server.listResources()).toEqual(["memo://x"]);
  });

  it("rejects duplicate tools", () => {
    const server = createServer({ name: "dup", version: "1.0.0" });
    server.tool("a", { handler: async () => toolResult("1") });
    expect(() =>
      server.tool("a", { handler: async () => toolResult("2") }),
    ).toThrow(/already registered/i);
  });
});
