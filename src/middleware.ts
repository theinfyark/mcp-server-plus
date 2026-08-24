import type { AuthContext, AuthOptions, Middleware, RequestContext, ToolResult } from "./types.js";
import { AuthError, ForbiddenError } from "./types.js";

function clientCredential(meta: Record<string, unknown>): string {
  if (typeof meta.apiKey === "string" && meta.apiKey.trim()) {
    return meta.apiKey.trim();
  }
  if (typeof meta.authorization === "string" && meta.authorization.trim()) {
    return meta.authorization.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

/**
 * Resolve auth from request metadata.
 *
 * `MCP_API_KEY` / `options.apiKey` is the **expected** server secret only.
 * The client must still send `meta.apiKey` or `Authorization: Bearer …`.
 * The env var is never treated as a client-supplied credential.
 */
export function defaultAuth(options: AuthOptions = {}): {
  resolve: (meta: Record<string, unknown>) => Promise<AuthContext>;
} {
  return {
    async resolve(meta) {
      if (options.authenticate) {
        return options.authenticate(meta);
      }

      const expectedKey = options.apiKey || process.env.MCP_API_KEY;

      if (!expectedKey) {
        if (options.required) {
          return {
            authenticated: false,
            roles: [],
            scopes: [],
            claims: {},
          };
        }
        return {
          authenticated: true,
          roles: ["anonymous"],
          scopes: [],
          claims: {},
        };
      }

      const provided = clientCredential(meta);
      const ok = provided.length > 0 && provided === expectedKey;
      return {
        authenticated: ok,
        subject: ok ? "api-key" : undefined,
        roles: ok ? ["user"] : [],
        scopes: ok ? ["*"] : [],
        claims: {},
      };
    },
  };
}

export function createAuthMiddleware(options: AuthOptions = {}): Middleware {
  const auth = defaultAuth(options);
  return async (ctx, next) => {
    ctx.auth = await auth.resolve(ctx.meta);
    if (options.required && !ctx.auth.authenticated) {
      throw new AuthError("Valid API key required");
    }
    return next();
  };
}

export function assertAuthorized(
  ctx: RequestContext,
  roles?: string[],
  scopes?: string[],
): void {
  if (!ctx.auth) return;
  if (roles?.length) {
    const ok = roles.some((r) => ctx.auth!.roles.includes(r));
    if (!ok) throw new ForbiddenError(`Requires one of roles: ${roles.join(", ")}`);
  }
  if (scopes?.length) {
    const ok = scopes.every(
      (s) => ctx.auth!.scopes.includes(s) || ctx.auth!.scopes.includes("*"),
    );
    if (!ok) throw new ForbiddenError(`Requires scopes: ${scopes.join(", ")}`);
  }
}

export async function runMiddleware(
  stack: Middleware[],
  ctx: RequestContext,
  handler: () => Promise<ToolResult>,
): Promise<ToolResult> {
  let index = -1;
  const dispatch = async (i: number): Promise<ToolResult> => {
    if (i <= index) throw new Error("next() called multiple times");
    index = i;
    const mw = stack[i];
    if (!mw) return handler();
    return mw(ctx, () => dispatch(i + 1));
  };
  return dispatch(0);
}
