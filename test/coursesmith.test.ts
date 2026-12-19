import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ArtifactStore,
  BudgetExceededError,
  BudgetLedger,
  DagOrchestrator,
  extractJson,
  generateCourse,
  MockProviderAdapter,
  ModelRoleRouter,
  renderCourseHtml,
  runValidationGates,
  shuffleCourseQuizzes,
  type CourseIR,
  type ProviderAdapter,
} from "../src/index.js";

const sampleCourse = JSON.parse(
  readFileSync(join(process.cwd(), "examples/sample-course.json"), "utf8")
) as CourseIR;

test("sample-course.json passes all validation gates", () => {
  const report = runValidationGates(sampleCourse);
  assert.equal(report.passed, true, JSON.stringify(report.hardFailures));
  assert.equal(report.hardFailures.length, 0);
});

test("extractJson parses plain JSON, markdown-fenced JSON, and prose-wrapped JSON", () => {
  assert.deepEqual(extractJson('{"ok":true}'), { ok: true });
  assert.deepEqual(extractJson('Here is the JSON:\n```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Sure! {"x": "y"} hope that helps.'), { x: "y" });
});

test("quiz balance gate catches skewed 'mostly B' answers and shuffleCourseQuizzes fixes it deterministically", () => {
  const skewed: CourseIR = structuredClone(sampleCourse);
  for (const q of skewed.modules[0].quiz) {
    q.correctIndex = 1;
  }
  const before = runValidationGates(skewed);
  assert.equal(before.passed, false);
  assert.ok(before.hardFailures.some((f) => f.gate === "quiz-balance"));

  const shuffled1 = shuffleCourseQuizzes(skewed);
  const shuffled2 = shuffleCourseQuizzes(skewed);
  assert.deepEqual(shuffled1, shuffled2, "Seeded shuffle must be deterministic");

  const after = runValidationGates(shuffled1);
  assert.equal(after.passed, true, JSON.stringify(after.hardFailures));
});

test("media-url gate blocks non-allowlisted hosts and ADHD gate blocks overly long TL;DR", () => {
  const bad: CourseIR = structuredClone(sampleCourse);
  bad.modules[0].tldr = "x".repeat(320);
  bad.modules[0].researchSources = [{ title: "Untrusted", url: "https://evil.example.com/bad" }];

  const report = runValidationGates(bad);
  assert.equal(report.passed, false);
  assert.ok(report.hardFailures.some((f) => f.gate === "adhd-scannability"));
  assert.ok(report.hardFailures.some((f) => f.gate === "media-url"));
});

test("deterministic static renderer produces byte-identical HTML with ADHD, quiz check, flashcard & audio features", () => {
  const html1 = renderCourseHtml(sampleCourse);
  const html2 = renderCourseHtml(sampleCourse);
  assert.equal(html1, html2);
  assert.ok(html1.includes("Focus Mode"));
  assert.ok(html1.includes("Enable Sound"));
  assert.ok(html1.includes("Confidence:"));
  assert.ok(html1.includes("Check Answer"));
  assert.ok(html1.includes("Reveal Worked Answer"));
  assert.ok(html1.includes("flashcard-btn"));
});

test("DAG orchestrator caches completed nodes on resume and enforces budget cap", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "cs-dag-"));
  try {
    const store = new ArtifactStore(tmp);
    const budget = new BudgetLedger(1.0);
    const dag = new DagOrchestrator(store, budget);
    let runs = 0;

    const nodes = [
      {
        id: "step-a",
        deps: [],
        cacheInput: { topic: "raft" },
        run: async () => {
          runs++;
          return { output: { ok: true }, costUsd: 0.25 };
        },
      },
      {
        id: "step-b",
        deps: ["step-a"],
        cacheInput: { v: 1 },
        run: async (deps: Record<string, unknown>) => {
          runs++;
          return { output: { fromA: deps["step-a"] }, costUsd: 0.25 };
        },
      },
    ];

    const first = await dag.run("r1", "raft", "core/general", nodes);
    assert.equal(first.executed, 2);
    assert.equal(first.cacheHits, 0);

    const second = await dag.run("r1", "raft", "core/general", nodes);
    assert.equal(second.executed, 0);
    assert.equal(second.cacheHits, 2);
    assert.equal(runs, 2);

    const tightBudget = new BudgetLedger(0.1);
    assert.throws(() => tightBudget.record(0.25), BudgetExceededError);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("generateCourse runs multi-stage pipeline with JSON repair retry and caches on resume", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "cs-gen-"));
  try {
    let outlineCalls = 0;
    const fakeLiveAdapter: ProviderAdapter = {
      id: "openai-compat",
      model: "fake-live-v1",
      mode: "api",
      healthCheck: async () => ({
        provider: "openai-compat",
        available: true,
        mode: "api",
        detail: "ok",
      }),
      complete: async (req) => {
        if (req.role === "planner") {
          outlineCalls++;
          if (outlineCalls === 1) {
            return {
              provider: "openai-compat",
              model: "fake-live-v1",
              text: "not valid json",
              inputTokens: 10,
              outputTokens: 5,
              costUsd: 0.001,
            };
          }
          return {
            provider: "openai-compat",
            model: "fake-live-v1",
            text: `\`\`\`json
{
  "title": "QUIC Deep Dive",
  "subtitle": "Fast transport over UDP",
  "audience": "Engineers",
  "estimatedMinutes": 20,
  "modules": [
    {"id": "m1", "title": "1. UDP Foundations", "bloomLevel": "understand", "tldr": "Why QUIC moves transport to UDP.", "keyPoints": ["No TCP head-of-line blocking", "Built-in TLS 1.3"]},
    {"id": "m2", "title": "2. Connection Migration", "bloomLevel": "apply", "tldr": "Connection IDs survive IP changes.", "keyPoints": ["Wi-Fi to 5G handoff", "Independent streams"]}
  ]
}
\`\`\``,
            inputTokens: 100,
            outputTokens: 120,
            costUsd: 0.002,
          };
        }
        return {
          provider: "openai-compat",
          model: "fake-live-v1",
          text: JSON.stringify({
            lessons: [
              {
                title: "Transport Mechanics",
                tldr: "Multiplexed streams avoid stalling.",
                keyPoints: ["Stream IDs isolate packet loss", "1-RTT and 0-RTT handshakes"],
                body: "QUIC implements independent byte streams over UDP so a lost packet in one stream never stalls delivery of frames belonging to other streams.",
                narration: { cues: [{ slide: 1, text: "QUIC avoids TCP head-of-line blocking.", pauseMs: 400 }] },
                media: [{ kind: "manim-spec", title: "Packet Lanes", sceneSpec: "Animate 3 streams over UDP." }],
                exercise: { prompt: "Why UDP?", hint: "OS kernel middleboxes", workedAnswer: "UDP passes through NATs and lets QUIC evolve in user space." },
              },
            ],
            quiz: [
              { question: "Which layer does QUIC run over?", options: ["UDP", "ICMP", "ARP", "SMTP"], correctIndex: 0, explanation: "QUIC runs over UDP.", bloomLevel: "remember" },
              { question: "Which TLS version is built into QUIC?", options: ["TLS 1.3", "SSL 3.0", "TLS 1.0", "None"], correctIndex: 0, explanation: "TLS 1.3 is integrated.", bloomLevel: "remember" },
            ],
            flashcards: [{ front: "0-RTT", back: "Zero round-trip resumption." }],
          }),
          inputTokens: 120,
          outputTokens: 180,
          costUsd: 0.003,
        };
      },
    };

    const router = new ModelRoleRouter([fakeLiveAdapter]);
    const first = await generateCourse({
      topic: "How HTTP/3 and QUIC Work",
      outDir: tmp,
      moduleCount: 2,
      router,
      preferredProvider: "openai-compat",
    });
    assert.equal(first.course.modules.length, 2);
    assert.equal(first.executed, 4);
    assert.equal(outlineCalls, 2); // 1 malformed + 1 repaired
    assert.equal(runValidationGates(first.course).passed, true);

    const resumed = await generateCourse({
      topic: "How HTTP/3 and QUIC Work",
      outDir: tmp,
      moduleCount: 2,
      router,
      preferredProvider: "openai-compat",
    });
    assert.equal(resumed.executed, 0);
    assert.equal(resumed.cacheHits, 4);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("ModelRoleRouter fails over from unavailable primary provider to fallback", async () => {
  const failingPrimary: ProviderAdapter = {
    id: "claude",
    model: "claude-test",
    mode: "api",
    healthCheck: async () => ({ provider: "claude", available: false, mode: "api", detail: "no key" }),
    complete: async () => {
      throw new Error("Simulated 429 rate limit");
    },
  };
  const router = new ModelRoleRouter([failingPrimary, new MockProviderAdapter()]);
  const res = await router.complete(
    { role: "planner", systemPrompt: "sys", userPrompt: "plan Raft" },
    { allowMockFallback: true }
  );
  assert.equal(res.provider, "mock");
});

test("visualExplainer fallback builder and SVG renderer produce valid interactive explainer + Sprint Mode", async () => {
  const { buildFallbackVisualExplainer, normalizeVisualExplainer } = await import("../src/index.js");
  const fallback = buildFallbackVisualExplainer("Raft Consensus", "Leader election and log replication", ["Leader election", "Log replication", "Safety"]);
  assert.equal(fallback.nodes.length, 4);
  assert.equal(fallback.steps.length, 4);

  // Malformed input safely falls back
  const safe = normalizeVisualExplainer({ nodes: [] }, { title: "Raft", tldr: "Consensus", keyPoints: ["A", "B"] });
  assert.equal(safe.nodes.length, 4);

  const html = renderCourseHtml(sampleCourse);
  assert.ok(html.includes("Interactive Visual Explainer"));
  assert.ok(html.includes("exp-svg"));
  assert.ok(html.includes("5-Min Sprint"));
  assert.ok(html.includes("Verified Video"));
  assert.ok(html.includes("Mark module done"));
});

test("verifyYouTubeVideo validates oEmbed payload and rejects bad IDs", async () => {
  const { verifyYouTubeVideo } = await import("../src/index.js");
  assert.equal(await verifyYouTubeVideo("bad-id"), null);

  const fakeFetch = (async () =>
    new Response(JSON.stringify({ title: "Attention Explained", author_name: "3Blue1Brown" }), { status: 200 })
  ) as unknown as typeof fetch;

  const verified = await verifyYouTubeVideo("eMlx5fFNoYc", 2000, fakeFetch);
  assert.ok(verified);
  assert.equal(verified.title, "Attention Explained");
  assert.equal(verified.author, "3Blue1Brown");
  assert.equal(verified.thumbnailUrl, "https://i.ytimg.com/vi/eMlx5fFNoYc/hqdefault.jpg");
});

test("rendered course stamps cross-model reviewed badge when provenance.crossModelReviewed is true", () => {
  const reviewed: CourseIR = structuredClone(sampleCourse);
  reviewed.provenance = {
    modelsUsed: ["openai-compat:gemini-3.5-flash-lite", "openai-compat:anthropic/claude-sonnet-5"],
    generatedAt: "2026-12-18T00:00:00Z",
    singleModelFallback: false,
    crossModelReviewed: true,
    criticModel: "openai-compat:anthropic/claude-sonnet-5",
  };
  const html = renderCourseHtml(reviewed);
  assert.ok(html.includes("Cross-model reviewed"));
});

test("model dropdown in public/index.html lists every selectable Gemini/other model accepted by the API", async () => {
  const { SELECTABLE_MODELS, SELECTABLE_MODEL_IDS, DEFAULT_SELECTABLE_MODEL } = await import("../src/index.js");
  const html = readFileSync(join(process.cwd(), "public/index.html"), "utf8");
  const select = html.slice(html.indexOf('<select id="model-select"'), html.indexOf("</select>", html.indexOf('<select id="model-select"')));
  assert.ok(select.includes('<optgroup label="Gemini">'));
  assert.ok(select.includes('<optgroup label="Grok">'));
  assert.ok(select.includes('<optgroup label="Other Models">'));
  const ids = [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.sort(), [...SELECTABLE_MODEL_IDS].sort());
  assert.ok(SELECTABLE_MODELS.filter((m) => m.group === "gemini").length >= 8);
  assert.ok(SELECTABLE_MODEL_IDS.has(DEFAULT_SELECTABLE_MODEL));
  for (const id of ["google/gemini-3.1-pro-preview", "google/gemini-pro-latest"]) {
    assert.ok(SELECTABLE_MODELS.some((m) => m.id === id && m.group === "gemini"), id + " listed under Gemini");
  }
  const grok = SELECTABLE_MODELS.filter((m) => m.group === "grok");
  assert.ok(grok.length >= 3, "Grok group has verified models");
  assert.ok(grok.some((m) => m.id === "x-ai/grok-4.6"));
  const grokGroup = select.slice(select.indexOf('<optgroup label="Grok">'), select.indexOf("</optgroup>", select.indexOf('<optgroup label="Grok">')));
  for (const m of grok) assert.ok(grokGroup.includes('value="' + m.id + '"'), m.id + " in Grok optgroup");
});

test("step-by-step API flow (outline -> module -> finalize) builds a gated course in mock mode", async () => {
  const { POST } = await import("../api/generate.js");
  const call = async (payload: Record<string, unknown>) => {
    const res = await POST(new Request("http://localhost/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }));
    return { status: res.status, body: (await res.json()) as any };
  };
  const base = { topic: "How DNS Resolution Works", level: "intermediate", mock: true };
  const outlined = await call({ ...base, step: "outline", modules: 2 });
  assert.equal(outlined.status, 200);
  assert.equal(outlined.body.outline.modules.length, 2);
  assert.ok(outlined.body.usage);

  const modules = [];
  for (let i = 0; i < 2; i++) {
    const m = await call({ ...base, step: "module", outline: outlined.body.outline, moduleIndex: i });
    assert.equal(m.status, 200);
    assert.ok(Array.isArray(m.body.module.lessons) && m.body.module.lessons.length >= 1);
    modules.push(m.body.module);
  }

  const fin = await call({ ...base, step: "finalize", outline: outlined.body.outline, modules });
  assert.equal(fin.status, 200);
  assert.equal(fin.body.meta.gatesPassed, true);
  assert.equal(fin.body.course.modules.length, 2);
  assert.ok(typeof fin.body.html === "string" && fin.body.html.includes("<html"));

  const bad = await call({ ...base, step: "nope" });
  assert.equal(bad.status, 400);
  const badIndex = await call({ ...base, step: "module", outline: outlined.body.outline, moduleIndex: 7 });
  assert.equal(badIndex.status, 400);

  const single = await call({ ...base, modules: 2 });
  assert.equal(single.status, 200);
  assert.equal(single.body.meta.gatesPassed, true);
});
