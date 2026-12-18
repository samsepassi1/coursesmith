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

test("quiz balance gate catches skewed 'mostly B' answers and shuffleCourseQuizzes fixes it deterministically", () => {
  const skewed: CourseIR = structuredClone(sampleCourse);
  for (const q of skewed.modules[0].quiz) {
    q.correctIndex = 1; // 100% B bias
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

test("deterministic static renderer produces byte-identical HTML with ADHD & audio features", () => {
  const html1 = renderCourseHtml(sampleCourse);
  const html2 = renderCourseHtml(sampleCourse);
  assert.equal(html1, html2);
  assert.ok(html1.includes("Focus Mode"));
  assert.ok(html1.includes("Enable Sound"));
  assert.ok(html1.includes("Confidence:"));
  assert.ok(html1.includes("Reveal Worked Answer"));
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

    // Second run should hit cache for both nodes without re-executing
    const second = await dag.run("r1", "raft", "core/general", nodes);
    assert.equal(second.executed, 0);
    assert.equal(second.cacheHits, 2);
    assert.equal(runs, 2);

    // Budget cap enforcement
    const tightBudget = new BudgetLedger(0.1);
    assert.throws(() => tightBudget.record(0.25), BudgetExceededError);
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
