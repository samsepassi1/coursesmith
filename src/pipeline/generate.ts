import type {
  BloomLevel,
  CourseIR,
  CourseModule,
  Flashcard,
  Lesson,
  MediaAsset,
  QuizItem,
  ResearchSource,
} from "../ir/types.js";
import {
  DEFAULT_ALLOWED_MEDIA_HOSTS,
  runValidationGates,
  shuffleCourseQuizzes,
} from "../gates/engine.js";
import { extractJson } from "../providers/adapters.js";
import type { ModelRoleRouter } from "../providers/router.js";
import type { ModelRole, ProviderId } from "../providers/types.js";
import { BudgetLedger } from "./budget.js";
import { DagOrchestrator, type DagNode } from "./dag.js";
import { ArtifactStore } from "./store.js";

const VALID_BLOOM: ReadonlySet<string> = new Set([
  "remember",
  "understand",
  "apply",
  "analyze",
  "evaluate",
  "create",
]);

const ALLOWED_HOSTS = new Set(DEFAULT_ALLOWED_MEDIA_HOSTS.map((h) => h.toLowerCase()));

interface OutlineModuleSpec {
  id: string;
  title: string;
  bloomLevel: BloomLevel;
  tldr: string;
  keyPoints: string[];
  researchSources?: ResearchSource[];
}

interface OutlineArtifact {
  title: string;
  subtitle: string;
  audience: string;
  estimatedMinutes: number;
  modules: OutlineModuleSpec[];
  provider: string;
  model: string;
}

interface ModuleContentArtifact {
  lessons: Lesson[];
  quiz: QuizItem[];
  flashcards: Flashcard[];
  provider: string;
  model: string;
}

export interface GenerateCourseOptions {
  topic: string;
  outDir: string;
  packId?: string;
  moduleCount?: number;
  level?: "intro" | "intermediate" | "advanced";
  budgetUsd?: number;
  seed?: number;
  useMock?: boolean;
  preferredProvider?: ProviderId;
  router: ModelRoleRouter;
}

export interface GenerateCourseResult {
  course: CourseIR;
  cacheHits: number;
  executed: number;
  totalCostUsd: number;
  modelsUsed: string[];
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "course"
  );
}

function clampText(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trimEnd() + "…";
}

function normalizeBloom(value: unknown, fallback: BloomLevel = "understand"): BloomLevel {
  if (typeof value === "string" && VALID_BLOOM.has(value.toLowerCase())) {
    return value.toLowerCase() as BloomLevel;
  }
  return fallback;
}

function filterAllowedUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== "string") return undefined;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:" && ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.toString();
    }
  } catch {
    // ignore malformed URL
  }
  return undefined;
}

async function completeJsonWithRepair<T>(
  router: ModelRoleRouter,
  role: ModelRole,
  systemPrompt: string,
  userPrompt: string,
  validate: (parsed: unknown) => T,
  options: { allowMockFallback: boolean; preferredProvider?: ProviderId }
): Promise<{ data: T; provider: string; model: string; costUsd: number; tokens: number }> {
  let prompt = userPrompt;
  let totalCost = 0;
  let totalTokens = 0;
  let lastError = "";

  for (let attempt = 1; attempt <= 3; attempt++) {
    const resp = await router.complete(
      {
        role,
        systemPrompt,
        userPrompt: prompt,
        jsonMode: true,
        temperature: attempt === 1 ? 0.3 : 0.1,
        maxTokens: 4096,
      },
      options
    );
    totalCost += resp.costUsd;
    totalTokens += resp.inputTokens + resp.outputTokens;

    try {
      const parsed = extractJson<unknown>(resp.text);
      const validated = validate(parsed);
      return {
        data: validated,
        provider: resp.provider,
        model: resp.model,
        costUsd: totalCost,
        tokens: totalTokens,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      prompt = `${userPrompt}\n\nYour previous JSON failed validation with error: ${lastError}. Return ONLY valid JSON matching the exact requested structure.`;
    }
  }

  throw new Error(`Role "${role}" failed JSON validation after 3 attempts: ${lastError}`);
}

function normalizeOutline(raw: unknown, topic: string, moduleCount: number): Omit<OutlineArtifact, "provider" | "model"> {
  const obj = raw as Record<string, unknown>;
  const rawModules = Array.isArray(obj?.modules) ? obj.modules : [];
  if (rawModules.length === 0) {
    throw new Error("Outline must include a non-empty modules array");
  }

  const modules: OutlineModuleSpec[] = rawModules.slice(0, moduleCount).map((m, idx) => {
    const rec = m as Record<string, unknown>;
    const title = clampText(String(rec.title ?? `Module ${idx + 1}: ${topic}`), 96);
    const tldr = clampText(
      String(rec.tldr ?? `Core concepts and mental models for ${title}.`),
      260
    );
    const kpRaw = Array.isArray(rec.keyPoints)
      ? rec.keyPoints.map((x) => clampText(String(x), 140)).filter(Boolean)
      : [];
    const keyPoints =
      kpRaw.length >= 2
        ? kpRaw.slice(0, 4)
        : [
            `Understand the core problem solved in ${title}.`,
            `Apply the key mechanism with concrete examples.`,
          ];
    const sources: ResearchSource[] = Array.isArray(rec.researchSources)
      ? rec.researchSources
          .map((s) => {
            const sr = s as Record<string, unknown>;
            const url = filterAllowedUrl(sr.url);
            return url ? { title: clampText(String(sr.title ?? "Reference"), 100), url } : null;
          })
          .filter((x): x is ResearchSource => x !== null)
      : [];

    return {
      id: `m${String(idx + 1).padStart(2, "0")}-${slugify(String(rec.id ?? title)).slice(0, 20)}`,
      title,
      bloomLevel: normalizeBloom(rec.bloomLevel, idx === 0 ? "understand" : "apply"),
      tldr,
      keyPoints,
      researchSources: sources,
    };
  });

  return {
    title: clampText(String(obj.title ?? `${topic}: Interactive Course`), 110),
    subtitle: clampText(
      String(obj.subtitle ?? `A visual, ADHD-friendly interactive guide to ${topic}.`),
      200
    ),
    audience: clampText(String(obj.audience ?? "Technical learners & practitioners"), 100),
    estimatedMinutes:
      typeof obj.estimatedMinutes === "number" && obj.estimatedMinutes >= 5
        ? Math.round(obj.estimatedMinutes)
        : modules.length * 15,
    modules,
  };
}

function normalizeModuleContent(
  raw: unknown,
  mod: OutlineModuleSpec,
  mIdx: number
): Omit<ModuleContentArtifact, "provider" | "model"> {
  const obj = raw as Record<string, unknown>;
  const rawLessons = Array.isArray(obj?.lessons) ? obj.lessons : [];
  const rawQuiz = Array.isArray(obj?.quiz) ? obj.quiz : [];
  const rawFlashcards = Array.isArray(obj?.flashcards) ? obj.flashcards : [];

  if (rawLessons.length === 0) throw new Error("Module content must include at least 1 lesson");
  if (rawQuiz.length < 2) throw new Error("Module content must include at least 2 quiz questions");

  const lessons: Lesson[] = rawLessons.slice(0, 2).map((l, lIdx) => {
    const rec = l as Record<string, unknown>;
    const title = clampText(String(rec.title ?? `Lesson ${lIdx + 1}: ${mod.title}`), 100);
    const tldr = clampText(String(rec.tldr ?? mod.tldr), 260);
    const kpRaw = Array.isArray(rec.keyPoints)
      ? rec.keyPoints.map((x) => clampText(String(x), 140)).filter(Boolean)
      : [];
    const keyPoints =
      kpRaw.length >= 2
        ? kpRaw.slice(0, 4)
        : [`Core takeaway 1 for ${title}`, `Core takeaway 2 for ${title}`];
    const body = String(rec.body ?? "").trim();
    if (body.length < 25) {
      throw new Error(`Lesson "${title}" body is too short`);
    }

    const narrRec = (rec.narration ?? {}) as Record<string, unknown>;
    const rawCues = Array.isArray(narrRec.cues) ? narrRec.cues : [];
    const cues =
      rawCues.length > 0
        ? rawCues.map((c, cIdx) => {
            const cr = c as Record<string, unknown>;
            return {
              slide: typeof cr.slide === "number" && cr.slide >= 1 ? Math.round(cr.slide) : cIdx + 1,
              text: clampText(String(cr.text ?? tldr), 320),
              pauseMs: typeof cr.pauseMs === "number" && cr.pauseMs >= 0 ? Math.round(cr.pauseMs) : 400,
            };
          })
        : [{ slide: 1, text: tldr, pauseMs: 400 }];

    const media: MediaAsset[] = Array.isArray(rec.media)
      ? rec.media
          .map((m): MediaAsset | null => {
            const mr = m as Record<string, unknown>;
            const kind = String(mr.kind ?? "manim-spec");
            if (kind === "manim-spec") {
              return {
                kind: "manim-spec",
                title: clampText(String(mr.title ?? `${title} Visual Scene`), 100),
                sceneSpec: clampText(
                  String(mr.sceneSpec ?? `Animate the core components and data flow of ${title}.`),
                  360
                ),
              };
            }
            if (kind === "youtube") {
              const url = filterAllowedUrl(mr.url);
              if (!url) return null;
              return {
                kind: "youtube",
                title: clampText(String(mr.title ?? title), 100),
                url,
                alt: clampText(String(mr.alt ?? title), 120),
              };
            }
            return null;
          })
          .filter((x): x is MediaAsset => x !== null)
      : [];

    if (media.length === 0) {
      media.push({
        kind: "manim-spec",
        title: `${title} Visual Walkthrough`,
        sceneSpec: `Animate inputs, state transitions, and key invariants of ${title}.`,
      });
    }

    const exRec = (rec.exercise ?? {}) as Record<string, unknown>;
    const exercise = {
      prompt: clampText(
        String(exRec.prompt ?? `In your own words, explain the core mechanism behind ${title}.`),
        280
      ),
      hint: clampText(
        String(exRec.hint ?? "Focus on the bottleneck solved and the invariant preserved."),
        220
      ),
      workedAnswer: clampText(
        String(exRec.workedAnswer ?? body.slice(0, 280)),
        480
      ),
    };

    return {
      id: `${mod.id}-l${lIdx + 1}`,
      title,
      tldr,
      keyPoints,
      body,
      narration: {
        voice: String(narrRec.voice ?? "en-US-AndrewMultilingualNeural"),
        affect: String(narrRec.affect ?? "clear, warm, concise"),
        cues,
      },
      media,
      exercise,
    };
  });

  const quiz: QuizItem[] = rawQuiz.slice(0, 4).map((q, qIdx) => {
    const qr = q as Record<string, unknown>;
    const opts = Array.isArray(qr.options)
      ? qr.options.map((o) => clampText(String(o), 160)).filter(Boolean)
      : [];
    if (opts.length !== 4) {
      throw new Error(`Quiz item ${qIdx + 1} must have exactly 4 non-empty options`);
    }
    const rawIdx = Number(qr.correctIndex);
    const correctIndex = (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0) as
      | 0
      | 1
      | 2
      | 3;
    return {
      id: `m${mIdx + 1}-q${qIdx + 1}`,
      question: clampText(String(qr.question ?? `Check your understanding of ${mod.title}`), 240),
      options: [opts[0], opts[1], opts[2], opts[3]],
      correctIndex,
      explanation: clampText(
        String(qr.explanation ?? "Review the lesson TL;DR and key points above."),
        300
      ),
      bloomLevel: normalizeBloom(qr.bloomLevel, mod.bloomLevel),
      confidenceCalibration: true,
    };
  });

  const flashcards: Flashcard[] =
    rawFlashcards.length > 0
      ? rawFlashcards.slice(0, 4).map((fc) => {
          const fr = fc as Record<string, unknown>;
          return {
            front: clampText(String(fr.front ?? mod.title), 140),
            back: clampText(String(fr.back ?? mod.tldr), 260),
          };
        })
      : [{ front: mod.title, back: mod.tldr }];

  return { lessons, quiz, flashcards };
}

export function buildMockCourseIr(topic: string, seed = 42, moduleCount = 2): CourseIR {
  const slug = slugify(topic);
  const modules: CourseModule[] = Array.from({ length: Math.max(1, moduleCount) }, (_, idx) => ({
    id: `m${String(idx + 1).padStart(2, "0")}-part-${idx + 1}`,
    title: `${idx + 1}. Core Concepts of ${topic} (Part ${idx + 1})`,
    bloomLevel: idx === 0 ? "understand" : "apply",
    tldr: `Build a clear mental model of ${topic} part ${idx + 1}, why it exists, and how its core pieces interact.`,
    keyPoints: [
      `Identify the core bottleneck ${topic} solves in stage ${idx + 1}.`,
      `Trace inputs to outputs with a visual diagram.`,
      `Test understanding through confidence-calibrated retrieval.`,
    ],
    lessons: [
      {
        id: `m${String(idx + 1).padStart(2, "0")}-l1`,
        title: `First Principles of ${topic} (${idx + 1})`,
        tldr: `Start from the simplest working example of ${topic} before adding complexity.`,
        keyPoints: [
          "Anchor new ideas to a concrete visual metaphor.",
          "Separate invariants from implementation details.",
        ],
        body: `Every strong mastery path in ${topic} begins with a minimal mental model: what goes in, what transformation occurs, and what invariant is preserved at the output.`,
        narration: {
          voice: "en-US-AndrewMultilingualNeural",
          affect: "clear, upbeat",
          cues: [
            { slide: 1, text: `Welcome to ${topic} module ${idx + 1}. Let us start with the big picture.`, pauseMs: 400 },
            { slide: 2, text: "Notice how each component enforces one clear responsibility.", pauseMs: 400 },
          ],
        },
        media: [
          {
            kind: "manim-spec",
            title: `${topic} Conceptual Flow ${idx + 1}`,
            sceneSpec: `Animate core blocks of ${topic} connecting left-to-right with highlighted state transitions.`,
          },
        ],
        exercise: {
          prompt: `Explain ${topic} module ${idx + 1} in two plain sentences to a teammate.`,
          hint: "Focus on the bottleneck it solves and the key mechanism.",
          workedAnswer: `${topic} solves a recurring coordination or representation bottleneck by introducing a structured abstraction with clear invariants.`,
        },
      },
    ],
    quiz: [
      {
        id: `m${idx + 1}-q1`,
        question: `What is the primary goal of Module ${idx + 1} in ${topic}?`,
        options: [
          "Establish a clear mental model of inputs, mechanism, and invariants",
          "Memorize obscure syntax without context",
          "Skip fundamentals and jump straight to production tuning",
          "Avoid all visual representations",
        ],
        correctIndex: 0,
        explanation: "A strong mental model accelerates every later module.",
        bloomLevel: "understand",
        confidenceCalibration: true,
      },
      {
        id: `m${idx + 1}-q2`,
        question: "Why does Coursesmith pair every lesson with a TL;DR and key points?",
        options: [
          "To lower cognitive load and support ADHD-friendly scanning",
          "To increase page word count",
          "To hide explanations permanently",
          "To disable quizzes",
        ],
        correctIndex: 0,
        explanation: "Chunked summaries and visual emphasis reduce friction and boost retention.",
        bloomLevel: "understand",
        confidenceCalibration: true,
      },
    ],
    flashcards: [
      {
        front: `Core purpose of ${topic} (Part ${idx + 1})`,
        back: `Provides a structured mental model and practical workflow for ${topic}.`,
      },
    ],
  }));

  return {
    schemaVersion: "1.0.0",
    id: slug,
    topic,
    title: `${topic}: Visual Interactive Course`,
    subtitle: `A structured, ADHD-friendly course on ${topic} generated by Coursesmith.`,
    packId: "core/general",
    seed,
    estimatedMinutes: modules.length * 15,
    provenance: {
      modelsUsed: ["mock"],
      generatedAt: "2026-12-18T00:00:00Z",
      singleModelFallback: true,
    },
    modules,
  };
}

/**
 * Executes the full Coursesmith DAG:
 *   outline -> per-module lesson/quiz/flashcard nodes -> assemble + shuffle + hard gates.
 */
export async function generateCourse(
  options: GenerateCourseOptions
): Promise<GenerateCourseResult> {
  const packId = options.packId ?? "core/general";
  const level = options.level ?? "intermediate";
  const moduleCount = Math.max(1, Math.min(6, options.moduleCount ?? 2));
  const seed = options.seed ?? 42;
  const budgetCap = options.budgetUsd ?? 1.0;

  const store = new ArtifactStore(options.outDir);
  const existingJournal = store.loadJournal("run-1", options.topic, packId);
  const budget = new BudgetLedger(budgetCap, existingJournal.totalCostUsd);
  const dag = new DagOrchestrator(store, budget);

  if (options.useMock) {
    const nodes: DagNode[] = [
      {
        id: "plan",
        deps: [],
        cacheInput: { topic: options.topic, packId, moduleCount, mode: "mock" },
        run: async () => {
          const resp = await options.router.complete(
            {
              role: "planner",
              systemPrompt: "Plan course syllabus in JSON.",
              userPrompt: `Topic: ${options.topic}`,
              jsonMode: true,
            },
            { allowMockFallback: true, preferredProvider: "mock" }
          );
          return { output: { planNote: resp.text, provider: resp.provider }, costUsd: resp.costUsd };
        },
      },
      {
        id: "assemble-ir",
        deps: ["plan"],
        cacheInput: { topic: options.topic, moduleCount, seed, mode: "mock" },
        run: async () => {
          const ir = shuffleCourseQuizzes(buildMockCourseIr(options.topic, seed, moduleCount));
          const report = runValidationGates(ir);
          if (!report.passed) {
            throw new Error(report.hardFailures.map((f) => f.message).join("; "));
          }
          return { output: ir, costUsd: 0 };
        },
      },
    ];

    const res = await dag.run("run-1", options.topic, packId, nodes);
    const course = res.outputs["assemble-ir"] as CourseIR;
    return {
      course,
      cacheHits: res.cacheHits,
      executed: res.executed,
      totalCostUsd: res.journal.totalCostUsd,
      modelsUsed: course.provenance?.modelsUsed ?? ["mock"],
    };
  }

  const routeOpts = {
    allowMockFallback: false,
    preferredProvider: options.preferredProvider,
  };

  const nodes: DagNode[] = [
    {
      id: "outline",
      deps: [],
      cacheInput: { topic: options.topic, packId, moduleCount, level, v: 2 },
      run: async () => {
        const result = await completeJsonWithRepair<Omit<OutlineArtifact, "provider" | "model">>(
          options.router,
          "planner",
          "You are an expert instructional designer using ADDIE and Bloom's Taxonomy. Output ONLY strict JSON. Never emit HTML.",
          `Design a ${moduleCount}-module ADHD-friendly visual course syllabus on "${options.topic}" tailored for a "${level}" level learner.
Return JSON with exact keys:
{
  "title": "concise title <= 100 chars",
  "subtitle": "concise subtitle <= 180 chars",
  "audience": "target learner profile",
  "estimatedMinutes": 30,
  "modules": [
    {
      "id": "short-slug",
      "title": "1. Module Title",
      "bloomLevel": "understand|apply|analyze",
      "tldr": "2-line summary <= 240 chars",
      "keyPoints": ["point 1", "point 2", "point 3"],
      "researchSources": [{"title": "Official spec or paper", "url": "https://arxiv.org/... or https://github.com/..."}]
    }
  ]
}
Include exactly ${moduleCount} modules. For researchSources, only include real https:// URLs on arxiv.org, github.com, or youtube.com, or omit the array.`,
          (parsed) => normalizeOutline(parsed, options.topic, moduleCount),
          routeOpts
        );
        const artifact: OutlineArtifact = {
          ...result.data,
          provider: result.provider,
          model: result.model,
        };
        return { output: artifact, costUsd: result.costUsd, tokens: result.tokens };
      },
    },
  ];

  const moduleNodeIds: string[] = [];
  for (let i = 0; i < moduleCount; i++) {
    const nodeId = `module-${i + 1}`;
    moduleNodeIds.push(nodeId);
    nodes.push({
      id: nodeId,
      deps: ["outline"],
      cacheInput: { topic: options.topic, packId, moduleIndex: i, level, v: 2 },
      run: async (deps) => {
        const outline = deps["outline"] as OutlineArtifact;
        const modSpec = outline.modules[i];
        if (!modSpec) {
          throw new Error(`Outline missing module index ${i}`);
        }
        const result = await completeJsonWithRepair<Omit<ModuleContentArtifact, "provider" | "model">>(
          options.router,
          "author",
          "You are an expert technical educator writing ADHD-friendly, visual, active-recall course modules. Output ONLY strict JSON. Never emit HTML.",
          `Write module ${i + 1} (learner level: ${level}) for the course "${outline.title}" on topic "${options.topic}".
Module title: "${modSpec.title}"
Module TL;DR: "${modSpec.tldr}"
Bloom level: "${modSpec.bloomLevel}"

Return JSON with exact keys:
{
  "lessons": [
    {
      "title": "Lesson Title",
      "tldr": "2-line summary <= 240 chars",
      "keyPoints": ["boldable point 1", "boldable point 2", "boldable point 3"],
      "body": "Clear, concrete 2-3 paragraph explanation (120-250 words) with real technical details.",
      "narration": {
        "voice": "en-US-AndrewMultilingualNeural",
        "affect": "clear, warm, concise",
        "cues": [
          {"slide": 1, "text": "Spoken narration for slide 1", "pauseMs": 450},
          {"slide": 2, "text": "Spoken narration for slide 2", "pauseMs": 450}
        ]
      },
      "media": [
        {
          "kind": "manim-spec",
          "title": "Animated Visual Title",
          "sceneSpec": "Concrete description of animated diagram / packet / state flow"
        }
      ],
      "exercise": {
        "prompt": "Hands-on active recall question for the learner to try first",
        "hint": "Helpful nudge without giving away the full answer",
        "workedAnswer": "Step-by-step worked answer"
      }
    }
  ],
  "quiz": [
    {
      "question": "Specific technical question",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctIndex": 0,
      "explanation": "Why the correct option is right",
      "bloomLevel": "${modSpec.bloomLevel}"
    }
  ],
  "flashcards": [
    {"front": "Key concept or question", "back": "Concise clear answer"}
  ]
}
Provide 1 rich lesson, exactly 2 multiple-choice quiz items (each with 4 distinct options), and 2 flashcards.`,
          (parsed) => normalizeModuleContent(parsed, modSpec, i),
          routeOpts
        );
        const artifact: ModuleContentArtifact = {
          ...result.data,
          provider: result.provider,
          model: result.model,
        };
        return { output: artifact, costUsd: result.costUsd, tokens: result.tokens };
      },
    });
  }

  nodes.push({
    id: "assemble-ir",
    deps: ["outline", ...moduleNodeIds],
    cacheInput: { topic: options.topic, packId, moduleCount, seed, v: 2 },
    run: async (deps) => {
      const outline = deps["outline"] as OutlineArtifact;
      const modelsSet = new Set<string>([`${outline.provider}:${outline.model}`]);
      const modules: CourseModule[] = outline.modules.map((spec, idx) => {
        const content = deps[`module-${idx + 1}`] as ModuleContentArtifact;
        modelsSet.add(`${content.provider}:${content.model}`);
        return {
          id: spec.id,
          title: spec.title,
          bloomLevel: spec.bloomLevel,
          tldr: spec.tldr,
          keyPoints: spec.keyPoints,
          researchSources: spec.researchSources,
          lessons: content.lessons,
          quiz: content.quiz,
          flashcards: content.flashcards,
        };
      });

      const rawIr: CourseIR = {
        schemaVersion: "1.0.0",
        id: slugify(options.topic),
        topic: options.topic,
        title: outline.title,
        subtitle: outline.subtitle,
        packId,
        seed,
        audience: outline.audience,
        estimatedMinutes: outline.estimatedMinutes,
        provenance: {
          modelsUsed: Array.from(modelsSet),
          generatedAt: new Date().toISOString(),
          singleModelFallback: modelsSet.size === 1,
        },
        modules,
      };

      const balanced = shuffleCourseQuizzes(rawIr);
      const report = runValidationGates(balanced);
      if (!report.passed) {
        throw new Error(
          `Course IR failed hard gates: ${report.hardFailures.map((f) => `[${f.gate}] ${f.path}: ${f.message}`).join("; ")}`
        );
      }
      return { output: balanced, costUsd: 0 };
    },
  });

  const res = await dag.run("run-1", options.topic, packId, nodes);
  const course = res.outputs["assemble-ir"] as CourseIR;
  return {
    course,
    cacheHits: res.cacheHits,
    executed: res.executed,
    totalCostUsd: res.journal.totalCostUsd,
    modelsUsed: course.provenance?.modelsUsed ?? [],
  };
}
