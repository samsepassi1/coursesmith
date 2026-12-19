import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { CourseModule } from "../src/ir/types.js";
import { runValidationGates } from "../src/gates/engine.js";
import {
  finalizeCourseStep,
  generateCourse,
  generateModuleStep,
  generateOutlineStep,
  sanitizeOutline,
} from "../src/pipeline/generate.js";
import { createDefaultAdapters } from "../src/providers/adapters.js";
import { DEFAULT_SELECTABLE_MODEL, SELECTABLE_MODEL_IDS } from "../src/providers/models.js";
import { ModelRoleRouter } from "../src/providers/router.js";
import { renderCourseHtml } from "../src/renderer/static.js";

const ALLOWED_LEVELS = new Set(["intro", "intermediate", "advanced"]);
const ALLOWED_MODELS = SELECTABLE_MODEL_IDS;
const STEPS = new Set(["outline", "module", "finalize"]);

type Level = "intro" | "intermediate" | "advanced";

interface GenerateBody {
  topic?: unknown;
  modules?: unknown;
  level?: unknown;
  model?: unknown;
  crossModelReview?: unknown;
  mock?: unknown;
  step?: unknown;
  outline?: unknown;
  moduleIndex?: unknown;
}

function courseMeta(
  course: { modules: Array<{ visualExplainer?: unknown; videos?: unknown[] }>; provenance?: { crossModelReviewed?: boolean } },
  extra: Record<string, unknown>
) {
  return {
    ...extra,
    explainerCount: course.modules.filter((m) => Boolean(m.visualExplainer)).length,
    videoCount: course.modules.reduce((acc, m) => acc + (m.videos?.length ?? 0), 0),
    crossModelReviewed: Boolean(course.provenance?.crossModelReviewed),
  };
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = Date.now();
  const workDir = join("/tmp", `coursesmith-${randomUUID()}`);

  try {
    const body = (await request.json().catch(() => null)) as GenerateBody | null;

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

    const level: Level =
      typeof body?.level === "string" && ALLOWED_LEVELS.has(body.level)
        ? (body.level as Level)
        : "intermediate";

    const compatModel =
      typeof body?.model === "string" && ALLOWED_MODELS.has(body.model)
        ? body.model
        : DEFAULT_SELECTABLE_MODEL;

    const crossModelReview = body?.crossModelReview === true;
    const useMock = body?.mock === true;
    const preferredProvider = useMock ? "mock" : "openai-compat";
    const router = new ModelRoleRouter(createDefaultAdapters({ compatModel }));

    const step = typeof body?.step === "string" ? body.step : undefined;
    if (step !== undefined && !STEPS.has(step)) {
      return Response.json(
        { error: `Unknown step "${step}". Use "outline", "module", or "finalize".` },
        { status: 400 }
      );
    }

    if (step === "outline") {
      const result = await generateOutlineStep({
        topic,
        moduleCount,
        level,
        router,
        preferredProvider,
        useMock,
      });
      return Response.json({
        step,
        outline: result.outline,
        usage: { ...result.usage, model: compatModel },
      });
    }

    if (step === "module") {
      let outline;
      try {
        outline = sanitizeOutline(body?.outline, topic);
      } catch {
        return Response.json({ error: "Missing or invalid outline for module step." }, { status: 400 });
      }
      const moduleIndex = Number(body?.moduleIndex);
      if (!Number.isInteger(moduleIndex) || moduleIndex < 0 || moduleIndex >= outline.modules.length) {
        return Response.json(
          { error: `moduleIndex must be an integer from 0 to ${outline.modules.length - 1}.` },
          { status: 400 }
        );
      }
      const result = await generateModuleStep({
        topic,
        level,
        outline,
        moduleIndex,
        router,
        preferredProvider,
        useMock,
      });
      return Response.json({
        step,
        moduleIndex,
        module: result.module,
        usage: { ...result.usage, model: compatModel },
      });
    }

    if (step === "finalize") {
      let outline;
      try {
        outline = sanitizeOutline(body?.outline, topic);
      } catch {
        return Response.json({ error: "Missing or invalid outline for finalize step." }, { status: 400 });
      }
      if (!Array.isArray(body?.modules) || body.modules.length !== outline.modules.length) {
        return Response.json(
          { error: `Finalize needs exactly ${outline.modules.length} generated modules.` },
          { status: 400 }
        );
      }
      const result = await finalizeCourseStep({
        topic,
        outline,
        modules: body.modules as CourseModule[],
        crossModelReview,
        useMock,
      });
      const html = renderCourseHtml(result.course);
      return Response.json({
        step,
        course: result.course,
        html,
        meta: courseMeta(result.course, {
          durationMs: Date.now() - startedAt,
          costUsd: Number(result.usage.costUsd.toFixed(6)),
          modelsUsed: result.usage.modelsUsed,
          gatesPassed: result.gatesPassed,
          warnings: result.warnings,
          level,
          moduleCount: result.course.modules.length,
        }),
      });
    }

    // Backward-compatible single-shot mode (no step).
    const result = await generateCourse({
      topic,
      outDir: workDir,
      moduleCount,
      level,
      budgetUsd: 0.5,
      useMock,
      crossModelReview,
      preferredProvider,
      router,
    });

    const gateReport = runValidationGates(result.course);
    const html = renderCourseHtml(result.course);
    const durationMs = Date.now() - startedAt;

    return Response.json({
      course: result.course,
      html,
      meta: courseMeta(result.course, {
        durationMs,
        costUsd: Number(result.totalCostUsd.toFixed(6)),
        modelsUsed: result.modelsUsed,
        gatesPassed: gateReport.passed,
        warnings: gateReport.warnings.length,
        level,
        moduleCount: result.course.modules.length,
      }),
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
