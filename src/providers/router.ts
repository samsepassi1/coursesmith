import type {
  ModelRequest,
  ModelResponse,
  ProviderAdapter,
  ProviderHealth,
  ProviderId,
  RoleRoutingTable,
} from "./types.js";

export const DEFAULT_ROLE_ROUTING: RoleRoutingTable = {
  planner: ["claude", "openai-compat", "openai", "gemini", "grok", "mock"],
  researcher: ["gemini", "openai-compat", "grok", "openai", "claude", "mock"],
  author: ["openai", "openai-compat", "claude", "gemini", "grok", "mock"],
  visual_animator: ["gemini", "openai-compat", "claude", "openai", "mock"],
  critic: ["claude", "openai-compat", "openai", "gemini", "mock"],
  narrator_script: ["openai", "openai-compat", "claude", "mock"],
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
    options?: { allowMockFallback?: boolean; preferredProvider?: ProviderId }
  ): Promise<ModelResponse> {
    const allowMock = options?.allowMockFallback ?? false;
    const baseCandidates = this.routing[request.role] ?? ["mock"];
    const candidates = options?.preferredProvider
      ? [
          options.preferredProvider,
          ...baseCandidates.filter((p) => p !== options.preferredProvider),
        ]
      : baseCandidates;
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
