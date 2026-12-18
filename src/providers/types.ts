export type ProviderId =
  | "claude"
  | "openai"
  | "gemini"
  | "grok"
  | "openai-compat"
  | "mock";

export type ModelRole =
  | "planner"
  | "researcher"
  | "author"
  | "visual_animator"
  | "critic"
  | "narrator_script";

export interface ModelRequest {
  role: ModelRole;
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  temperature?: number;
  seed?: number;
}

export interface ModelResponse {
  provider: ProviderId;
  model: string;
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export interface ProviderHealth {
  provider: ProviderId;
  available: boolean;
  mode: "api" | "cli" | "mock";
  detail: string;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly model: string;
  readonly mode: "api" | "cli" | "mock";
  healthCheck(): Promise<ProviderHealth>;
  complete(request: ModelRequest): Promise<ModelResponse>;
}

export type RoleRoutingTable = Record<ModelRole, ProviderId[]>;
