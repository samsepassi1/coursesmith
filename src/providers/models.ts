/**
 * Models selectable in the web app. Every ID here was smoke-tested against
 * NanoGPT's OpenAI-compatible endpoint (https://nano-gpt.com/api/v1) on 2026-12-18.
 */
export interface SelectableModel {
  id: string;
  label: string;
  group: "gemini" | "grok" | "other";
}

export const SELECTABLE_MODELS: readonly SelectableModel[] = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite (Fast, default)", group: "gemini" },
  { id: "google/gemini-3.1-flash-lite", label: "Gemini 3.1 Flash Lite", group: "gemini" },
  { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash Lite", group: "gemini" },
  { id: "google/gemini-flash-lite-latest", label: "Gemini Flash Lite (Latest)", group: "gemini" },
  { id: "google/gemini-3.5-flash", label: "Gemini 3.5 Flash", group: "gemini" },
  { id: "google/gemini-3.7-flash", label: "Gemini 3.7 Flash", group: "gemini" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", group: "gemini" },
  { id: "google/gemini-flash-latest", label: "Gemini Flash (Latest)", group: "gemini" },
  { id: "google/gemini-3-flash-preview", label: "Gemini 3 Flash (Preview)", group: "gemini" },
  { id: "google/gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (Preview)", group: "gemini" },
  { id: "google/gemini-pro-latest", label: "Gemini Pro (Latest)", group: "gemini" },
  { id: "x-ai/grok-4.7", label: "Grok 4.7", group: "grok" },
  { id: "x-ai/grok-4.6", label: "Grok 4.6", group: "grok" },
  { id: "x-ai/grok-4.5", label: "Grok 4.5", group: "grok" },
  { id: "x-ai/grok-4.3", label: "Grok 4.3", group: "grok" },
  { id: "x-ai/grok-4.20", label: "Grok 4.20", group: "grok" },
  { id: "x-ai/grok-latest", label: "Grok (Latest)", group: "grok" },
  { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5", group: "other" },
  { id: "openai/gpt-5.5", label: "GPT-5.5", group: "other" },
];

export const SELECTABLE_MODEL_IDS: ReadonlySet<string> = new Set(SELECTABLE_MODELS.map((m) => m.id));

export const DEFAULT_SELECTABLE_MODEL = "gemini-3.5-flash-lite";
