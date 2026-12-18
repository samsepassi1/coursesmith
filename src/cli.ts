#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CourseIR } from "./ir/types.js";
import { runValidationGates, shuffleCourseQuizzes } from "./gates/engine.js";
import { generateCourse } from "./pipeline/generate.js";
import { ArtifactStore } from "./pipeline/store.js";
import { createDefaultAdapters } from "./providers/adapters.js";
import { ModelRoleRouter } from "./providers/router.js";
import type { ProviderId } from "./providers/types.js";
import { writeStaticBundle } from "./renderer/static.js";

function usage(): void {
  console.log(`coursesmith v0.1.0 — Open-source learning harness

Usage:
  coursesmith new "<topic>" [--modules <n>] [--out <dir>] [--budget <usd>] [--model <id>] [--provider <id>] [--mock]
  coursesmith resume [--out <dir>] [--modules <n>] [--budget <usd>] [--model <id>] [--provider <id>] [--mock]
  coursesmith render <course.json> [--out <dir>]
  coursesmith validate <course.json>
  coursesmith doctor
`);
}

function getFlag(args: string[], name: string, fallback?: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return fallback;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === "-h" || cmd === "--help") {
    usage();
    return;
  }

  const compatModel = getFlag(args, "--model");

  if (cmd === "doctor") {
    const router = new ModelRoleRouter(createDefaultAdapters({ compatModel }));
    const checks = await router.doctor();
    console.log("Coursesmith Provider Health:");
    for (const c of checks) {
      const icon = c.available ? "[OK]" : "[--]";
      console.log(`  ${icon} ${c.provider.padEnd(14)} (${c.mode}) - ${c.detail}`);
    }
    return;
  }

  if (cmd === "validate") {
    const file = args[1];
    if (!file) throw new Error("Usage: coursesmith validate <course.json>");
    const raw = JSON.parse(readFileSync(resolve(file), "utf8")) as CourseIR;
    const report = runValidationGates(raw);
    if (report.passed) {
      console.log(`PASS: ${file} (${report.warnings.length} warnings)`);
    } else {
      console.error(`FAIL: ${file} (${report.hardFailures.length} hard failures)`);
      for (const f of report.hardFailures) {
        console.error(`  - [${f.gate}] ${f.path}: ${f.message}`);
      }
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === "render") {
    const file = args[1];
    if (!file) throw new Error("Usage: coursesmith render <course.json> [--out <dir>]");
    const outDir = resolve(getFlag(args, "--out", "./course-out")!);
    const raw = JSON.parse(readFileSync(resolve(file), "utf8")) as CourseIR;
    const balanced = shuffleCourseQuizzes(raw);
    const report = runValidationGates(balanced);
    if (!report.passed) {
      throw new Error(`Validation failed: ${report.hardFailures.map((f) => f.message).join("; ")}`);
    }
    const { indexPath } = writeStaticBundle(balanced, outDir);
    console.log(`Rendered deterministic static course to ${indexPath}`);
    return;
  }

  if (cmd === "new" || cmd === "resume") {
    const outDir = resolve(getFlag(args, "--out", "./course-out")!);
    const budgetUsd = Number(getFlag(args, "--budget", "1.00"));
    const useMock = args.includes("--mock");
    const preferredProvider = getFlag(args, "--provider") as ProviderId | undefined;

    let topic = cmd === "new" ? args[1] : undefined;
    let packId = "core/general";
    let moduleCount = Number(getFlag(args, "--modules", "2"));

    if (cmd === "resume") {
      const store = new ArtifactStore(outDir);
      if (!existsSync(store.journalPath)) {
        throw new Error(`No journal found at ${store.journalPath} — run "coursesmith new" first.`);
      }
      const journal = store.loadJournal("run-1", "", packId);
      topic = journal.topic;
      packId = journal.packId || packId;
      const moduleKeys = Object.keys(journal.nodes).filter((k) => k.startsWith("module-"));
      if (moduleKeys.length > 0 && !args.includes("--modules")) {
        moduleCount = moduleKeys.length;
      }
    }

    if (!topic) {
      throw new Error('Usage: coursesmith new "<topic>" [--modules 2] [--out <dir>] [--mock]');
    }

    const router = new ModelRoleRouter(createDefaultAdapters({ compatModel }));
    const res = await generateCourse({
      topic,
      outDir,
      packId,
      moduleCount,
      budgetUsd,
      useMock,
      preferredProvider,
      router,
    });

    const distDir = join(outDir, "dist");
    const { indexPath } = writeStaticBundle(res.course, distDir);
    writeFileSync(join(outDir, "course.json"), JSON.stringify(res.course, null, 2) + "\n", "utf8");

    console.log(
      `Done! Topic: "${res.course.topic}" | Modules: ${res.course.modules.length} | Models: ${res.modelsUsed.join(", ")}`
    );
    console.log(
      `Cache hits: ${res.cacheHits} | Executed: ${res.executed} | Cost: $${res.totalCostUsd.toFixed(4)}`
    );
    console.log(`Static course written to: ${indexPath}`);
    return;
  }

  usage();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error("Error:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
