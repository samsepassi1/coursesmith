import type {
  ModelRequest,
  ModelResponse,
  ModelRole,
  ProviderAdapter,
  ProviderHealth,
  ProviderId,
  RoleRoutingTable,
} from "./types.js";

export const DEFAULT_ROLE_ROUTING: RoleRoutingTable = {
  planner: ["claude", "openai", "gemini", "grok", "mock"],
  researcher: ["gemini", "grok", "openai", "claude", "mock"],
  author: ["openai", "claude", "gemini", "grok", "mock"],
  visual_animator: ["gemini", "claude", "openai", "mock"],
  critic: ["claude", "openai", "gemini", "mock"],
  narrator_script: ["openai", "claude", "mock"],
};

/**
 * Routes semantic pipeline roles to ordered provider fallbacks so pipeline nodes
 * never hardcode a specific vendor.
 */
export class ModelRoleRouter {
  private readonly adapters = new Map<ProviderId, ProviderAdapter>();
  private readonly routing: RoleRoutingTable;

  constructor(
    adapters: ProviderAdapter[],
    routing: RoleRoutingTable = DEFAULT_ROLE_ROUTING
  ) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.id, adapter);
    }
    this.routing = routing;
  }

  async doctor(): Promise<ProviderHealth[]> {
    const checks = Array.from(this.adapters.values()).map((a) => a.healthCheck());
    return Promise.all(checks);
  }

  async complete(
    request: ModelRequest,
    options?: { allowMockFallback?: boolean }
  ): Promise<ModelResponse> {
    const allowMock = options?.allowMockFallback ?? false;
    const candidates = this.routing[request.role] ?? ["mock"];
    const errors: string[] = [];

    for (const providerId of candidates) {
      if (providerId === "mock" && !allowMock) {
        continue;
      }
      const adapter = this.adapters.get(providerId);
      if (!adapter) {
        continue;
      }
      try {
        return await adapter.complete(request);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`${providerId}: ${message}`);
      }
    }

    throw new Error(
      `All providers failed for role "${request.role}". Errors: ${errors.join(" | ") || "none configured"}`
    );
  }
}
