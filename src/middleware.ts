import type { AuthContext, AuthOptions, Middleware, RequestContext, ToolResult } from "./types.js";
import { AuthError, ForbiddenError } from "./types.js";

export function defaultAuth(options: AuthOptions = {}): {
  resolve: (meta: Record<string, unknown>) => Promise<AuthContext>;
} {
  return {
    async resolve(meta) {
      if (options.authenticate) {
        return options.authenticate(meta);
      }

      if (!options.apiKey) {
        return {
          authenticated: true,
          roles: ["anonymous"],
          scopes: [],
          claims: {},
        };
      }

      const provided =
        (typeof meta.apiKey === "string" && meta.apiKey) ||
        (typeof meta.authorization === "string" &&
          meta.authorization.replace(/^Bearer\s+/i, "")) ||
        process.env.MCP_API_KEY;

      const ok = provided === options.apiKey;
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
