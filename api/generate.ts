import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { runValidationGates } from "../src/gates/engine.js";
import { generateCourse } from "../src/pipeline/generate.js";
import { createDefaultAdapters } from "../src/providers/adapters.js";
import { ModelRoleRouter } from "../src/providers/router.js";
import { renderCourseHtml } from "../src/renderer/static.js";

const ALLOWED_LEVELS = new Set(["intro", "intermediate", "advanced"]);
const ALLOWED_MODELS = new Set([
  "gemini-3.5-flash-lite",
  "google/gemini-3.5-flash",
  "anthropic/claude-sonnet-5",
]);

export async function POST(request: Request): Promise<Response> {
  const startedAt = Date.now();
  const workDir = join("/tmp", `coursesmith-${randomUUID()}`);

  try {
    const body = (await request.json().catch(() => null)) as {
      topic?: unknown;
      modules?: unknown;
      level?: unknown;
      model?: unknown;
      crossModelReview?: unknown;
      mock?: unknown;
    } | null;

    const topic = typeof body?.topic === "string" ? body.topic.trim() : "";
    if (topic.length < 2 || topic.length > 140) {
      return Response.json(
        { error: "Please enter a topic between 2 and 140 characters." },
        { status: 400 }
      );
    }

    const rawModules = Number(body?.modules ?? 2);
    const moduleCount = Number.isFinite(rawModules)
      ? Math.max(1, Math.min(5, Math.round(rawModules)))
      : 2;

    const level =
      typeof body?.level === "string" && ALLOWED_LEVELS.has(body.level)
        ? (body.level as "intro" | "intermediate" | "advanced")
        : "intermediate";

    const compatModel =
      typeof body?.model === "string" && ALLOWED_MODELS.has(body.model)
        ? body.model
        : "gemini-3.5-flash-lite";

    const crossModelReview = body?.crossModelReview === true;
    const useMock = body?.mock === true;
    const router = new ModelRoleRouter(createDefaultAdapters({ compatModel }));

    const result = await generateCourse({
      topic,
      outDir: workDir,
      moduleCount,
      level,
      budgetUsd: 0.5,
      useMock,
      crossModelReview,
      preferredProvider: useMock ? "mock" : "openai-compat",
      router,
    });

    const gateReport = runValidationGates(result.course);
    const html = renderCourseHtml(result.course);
    const durationMs = Date.now() - startedAt;
    const explainerCount = result.course.modules.filter((m) => Boolean(m.visualExplainer)).length;
    const videoCount = result.course.modules.reduce((acc, m) => acc + (m.videos?.length ?? 0), 0);

    return Response.json({
      course: result.course,
      html,
      meta: {
        durationMs,
        costUsd: Number(result.totalCostUsd.toFixed(6)),
        modelsUsed: result.modelsUsed,
        gatesPassed: gateReport.passed,
        warnings: gateReport.warnings.length,
        level,
        moduleCount: result.course.modules.length,
        explainerCount,
        videoCount,
        crossModelReviewed: Boolean(result.course.provenance?.crossModelReviewed),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Course generation failed";
    return Response.json({ error: message }, { status: 500 });
  } finally {
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
