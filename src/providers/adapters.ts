import type {
  ModelRequest,
  ModelResponse,
  ProviderAdapter,
  ProviderHealth,
  ProviderId,
} from "./types.js";

/**
 * Extracts a JSON object or array from an LLM response that may include
 * markdown code fences or leading/trailing prose.
 */
export function extractJson<T = unknown>(raw: string): T {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf("{");
    const endObj = candidate.lastIndexOf("}");
    if (startObj !== -1 && endObj > startObj) {
      return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
    }
    const startArr = candidate.indexOf("[");
    const endArr = candidate.lastIndexOf("]");
    if (startArr !== -1 && endArr > startArr) {
      return JSON.parse(candidate.slice(startArr, endArr + 1)) as T;
    }
    throw new Error(`Could not extract valid JSON from model response: ${trimmed.slice(0, 160)}`);
  }
}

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
  apiKeyEnv: string | string[];
  usdPer1kInput?: number;
  usdPer1kOutput?: number;
  timeoutMs?: number;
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
  private readonly apiKeyEnvs: string[];
  private readonly usdPer1kInput: number;
  private readonly usdPer1kOutput: number;
  private readonly timeoutMs: number;

  constructor(config: OpenAICompatConfig) {
    this.id = config.id;
    this.model = config.model;
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.apiKeyEnvs = Array.isArray(config.apiKeyEnv) ? config.apiKeyEnv : [config.apiKeyEnv];
    this.usdPer1kInput = config.usdPer1kInput ?? 0.0005;
    this.usdPer1kOutput = config.usdPer1kOutput ?? 0.002;
    this.timeoutMs = config.timeoutMs ?? 50_000;
  }

  private resolveKey(): { envName: string; value: string } | null {
    for (const envName of this.apiKeyEnvs) {
      const value = process.env[envName];
      if (value && value.trim().length > 0) {
        return { envName, value: value.trim() };
      }
    }
    return null;
  }

  async healthCheck(): Promise<ProviderHealth> {
    const resolved = this.resolveKey();
    return {
      provider: this.id,
      available: Boolean(resolved),
      mode: this.mode,
      detail: resolved
        ? `Configured via ${resolved.envName} (${this.model} @ ${this.baseUrl})`
        : `Missing environment variable (${this.apiKeyEnvs.join(" or ")})`,
    };
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    const resolved = this.resolveKey();
    if (!resolved) {
      throw new Error(
        `Provider "${this.id}" unavailable: none of [${this.apiKeyEnvs.join(", ")}] is set`
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const bodyPayload: Record<string, unknown> = {
        model: this.model,
        temperature: request.temperature ?? 0.3,
        max_tokens: request.maxTokens ?? 4096,
        messages: [
          { role: "system", content: request.systemPrompt },
          { role: "user", content: request.userPrompt },
        ],
      };
      if (request.jsonMode) {
        bodyPayload.response_format = { type: "json_object" };
      }
      if (this.model === "x-ai/grok-4.7") {
        bodyPayload.reasoning_effort = "low";
      }

      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resolved.value}`,
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Provider "${this.id}" HTTP ${res.status}: ${body.slice(0, 240)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_cost?: number;
        };
      };
      const text = data.choices?.[0]?.message?.content ?? "";
      if (!text.trim()) {
        throw new Error(`Provider "${this.id}" returned an empty completion`);
      }

      const inputTokens = data.usage?.prompt_tokens ?? Math.ceil(request.userPrompt.length / 4);
      const outputTokens = data.usage?.completion_tokens ?? Math.ceil(text.length / 4);
      const costUsd =
        typeof data.usage?.total_cost === "number"
          ? data.usage.total_cost
          : (inputTokens / 1000) * this.usdPer1kInput +
            (outputTokens / 1000) * this.usdPer1kOutput;

      return {
        provider: this.id,
        model: this.model,
        text,
        inputTokens,
        outputTokens,
        costUsd,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Provider "${this.id}" timed out after ${this.timeoutMs}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createDefaultAdapters(overrides?: { compatModel?: string }): ProviderAdapter[] {
  const hasNanoGpt = Boolean(process.env.NANO_GPT_API_KEY || process.env.NANOGPT_API_KEY);
  const compatBaseUrl =
    process.env.COURSESMITH_COMPAT_BASE_URL ??
    (hasNanoGpt ? "https://nano-gpt.com/api/v1" : "https://api.openai.com/v1");
  const compatModel =
    overrides?.compatModel ??
    process.env.COURSESMITH_COMPAT_MODEL ??
    (hasNanoGpt ? "gemini-3.5-flash-lite" : "gpt-4.1-mini");

  return [
    new OpenAICompatibleAdapter({
      id: "openai-compat",
      model: compatModel,
      baseUrl: compatBaseUrl,
      apiKeyEnv: ["NANO_GPT_API_KEY", "NANOGPT_API_KEY", "OPENAI_COMPAT_API_KEY"],
      usdPer1kInput: 0.0003,
      usdPer1kOutput: 0.0012,
    }),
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
      baseUrl:
        process.env.COURSESMITH_GEMINI_BASE_URL ??
        "https://generativelanguage.googleapis.com/v1beta/openai",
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
