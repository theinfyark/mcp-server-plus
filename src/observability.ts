import type { Logger, Metrics, MetricsSnapshot } from "./types.js";

export function createLogger(name = "mcp-server-plus"): Logger {
  const prefix = `[${name}]`;
  return {
    debug: (...args) => console.debug(prefix, ...args),
    info: (...args) => console.info(prefix, ...args),
    warn: (...args) => console.warn(prefix, ...args),
    error: (...args) => console.error(prefix, ...args),
  };
}

export function createMetrics(): Metrics {
  const byTool: MetricsSnapshot["byTool"] = {};
  let toolCalls = 0;
  let toolErrors = 0;
  let promptGets = 0;
  let resourceReads = 0;
  const counters: Record<string, number> = {};

  return {
    inc(key, by = 1) {
      counters[key] = (counters[key] ?? 0) + by;
      if (key === "promptGets") promptGets += by;
      if (key === "resourceReads") resourceReads += by;
    },
    observeTool(name, ms, ok) {
      toolCalls += 1;
      if (!ok) toolErrors += 1;
      const row = byTool[name] ?? { calls: 0, errors: 0, totalMs: 0 };
      row.calls += 1;
      if (!ok) row.errors += 1;
      row.totalMs += ms;
      byTool[name] = row;
    },
    snapshot() {
      return {
        toolCalls,
        toolErrors,
        promptGets,
        resourceReads,
        byTool: { ...byTool },
        ...counters,
      } as MetricsSnapshot;
    },
  };
}
