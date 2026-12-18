import type {
  ModelRequest,
  ModelResponse,
  ProviderAdapter,
  ProviderHealth,
  ProviderId,
} from "./types.js";

/**
 * Deterministic offline mock adapter used for tests, CI cassettes, and zero-key previews.
 */
export class MockProviderAdapter implements ProviderAdapter {
  readonly id: ProviderId = "mock";
  readonly model = "coursesmith-mock-v1";
  readonly mode = "mock" as const;

  async healthCheck(): Promise<ProviderHealth> {
    return {
      provider: this.id,
      available: true,
      mode: this.mode,
      detail: "Deterministic offline mock provider ready",
    };
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const payload = JSON.stringify({
      role: request.role,
      seed: request.seed ?? 1,
      summary: `Mock output for ${request.role}`,
    });
    return {
      provider: this.id,
      model: this.model,
      text: payload,
      inputTokens: Math.ceil(request.userPrompt.length / 4),
      outputTokens: Math.ceil(payload.length / 4),
      costUsd: 0,
    };
  }
}

export interface OpenAICompatConfig {
  id: ProviderId;
  model: string;
  baseUrl: string;
  apiKeyEnv: string;
  usdPer1kInput?: number;
  usdPer1kOutput?: number;
}

/**
 * Generic OpenAI-compatible HTTP adapter covering OpenAI/Codex, xAI Grok,
 * NanoGPT, OpenRouter, Ollama, and vLLM endpoints.
 */
export class OpenAICompatibleAdapter implements ProviderAdapter {
  readonly id: ProviderId;
  readonly model: string;
  readonly mode = "api" as const;
  private readonly baseUrl: string;
  private readonly apiKeyEnv: string;
  private readonly usdPer1kInput: number;
  private readonly usdPer1kOutput: number;

  constructor(config: OpenAICompatConfig) {
    this.id = config.id;
    this.model = config.model;
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKeyEnv = config.apiKeyEnv;
    this.usdPer1kInput = config.usdPer1kInput ?? 0.002;
    this.usdPer1kOutput = config.usdPer1kOutput ?? 0.008;
  }

  async healthCheck(): Promise<ProviderHealth> {
    const hasKey = Boolean(process.env[this.apiKeyEnv]);
    return {
      provider: this.id,
      available: hasKey,
      mode: this.mode,
      detail: hasKey
        ? `Configured via ${this.apiKeyEnv} (${this.model})`
        : `Missing environment variable ${this.apiKeyEnv}`,
    };
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const apiKey = process.env[this.apiKeyEnv];
    if (!apiKey) {
      throw new Error(`Provider "${this.id}" unavailable: ${this.apiKeyEnv} is not set`);
    }

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: request.temperature ?? 0.3,
        max_tokens: request.maxTokens ?? 2048,
        response_format: request.jsonMode ? { type: "json_object" } : undefined,
        messages: [
          { role: "system", content: request.systemPrompt },
          { role: "user", content: request.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Provider "${this.id}" HTTP ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    const inputTokens = data.usage?.prompt_tokens ?? 0;
    const outputTokens = data.usage?.completion_tokens ?? 0;
    const costUsd =
      (inputTokens / 1000) * this.usdPer1kInput +
      (outputTokens / 1000) * this.usdPer1kOutput;

    return {
      provider: this.id,
      model: this.model,
      text,
      inputTokens,
      outputTokens,
      costUsd,
    };
  }
}

export function createDefaultAdapters(): ProviderAdapter[] {
  return [
    new OpenAICompatibleAdapter({
      id: "claude",
      model: process.env.COURSESMITH_CLAUDE_MODEL ?? "anthropic/claude-sonnet-4-5",
      baseUrl: process.env.COURSESMITH_CLAUDE_BASE_URL ?? "https://api.anthropic.com/v1",
      apiKeyEnv: "ANTHROPIC_API_KEY",
    }),
    new OpenAICompatibleAdapter({
      id: "openai",
      model: process.env.COURSESMITH_OPENAI_MODEL ?? "gpt-4.1",
      baseUrl: process.env.COURSESMITH_OPENAI_BASE_URL ?? "https://api.openai.com/v1",
      apiKeyEnv: "OPENAI_API_KEY",
    }),
    new OpenAICompatibleAdapter({
      id: "gemini",
      model: process.env.COURSESMITH_GEMINI_MODEL ?? "gemini-2.5-flash",
      baseUrl: process.env.COURSESMITH_GEMINI_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai",
      apiKeyEnv: "GEMINI_API_KEY",
    }),
    new OpenAICompatibleAdapter({
      id: "grok",
      model: process.env.COURSESMITH_GROK_MODEL ?? "grok-3",
      baseUrl: process.env.COURSESMITH_GROK_BASE_URL ?? "https://api.x.ai/v1",
      apiKeyEnv: "XAI_API_KEY",
    }),
    new MockProviderAdapter(),
  ];
}
