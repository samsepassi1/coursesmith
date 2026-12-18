import type { CourseIR, QuizItem } from "../ir/types.js";
import type { GateConfig, GateIssue, GateReport } from "./types.js";

export const DEFAULT_ALLOWED_MEDIA_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "upload.wikimedia.org",
  "arxiv.org",
  "github.com",
];

/**
 * Mulberry32 deterministic PRNG so quiz shuffling is repeatable for a given course seed.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically shuffles quiz options while tracking correctIndex and enforcing
 * balanced answer-index distribution (eliminating LLM "mostly B" bias).
 */
export function shuffleCourseQuizzes(course: CourseIR): CourseIR {
  const clone: CourseIR = structuredClone(course);
  const rand = mulberry32(clone.seed || 1);
  let targetCycle = 0;

  for (const mod of clone.modules) {
    for (const item of mod.quiz) {
      const tagged = item.options.map((text, idx) => ({
        text,
        isCorrect: idx === item.correctIndex,
      }));

      // Fisher-Yates shuffle of distractors
      const correct = tagged.find((t) => t.isCorrect) ?? tagged[0];
      const distractors = tagged.filter((t) => t !== correct);
      for (let i = distractors.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [distractors[i], distractors[j]] = [distractors[j], distractors[i]];
      }

      // Place correct answer at a balanced slot using seeded cycle + slight jitter
      const targetIdx = ((targetCycle + Math.floor(rand() * 2)) % 4) as 0 | 1 | 2 | 3;
      targetCycle = (targetCycle + 1) % 4;
      const reordered = [...distractors];
      reordered.splice(targetIdx, 0, correct);

      item.options = [
        reordered[0].text,
        reordered[1].text,
        reordered[2].text,
        reordered[3].text,
      ];
      item.correctIndex = targetIdx;
    }
  }

  return clone;
}

export function runValidationGates(
  course: CourseIR,
  config: GateConfig = {}
): GateReport {
  const maxTldrChars = config.maxTldrChars ?? 280;
  const minKeyPoints = config.minKeyPoints ?? 2;
  const maxKeyPoints = config.maxKeyPoints ?? 5;
  const quizMaxRatio = config.quizMaxSingleOptionRatio ?? 0.4;
  const allowedHosts = new Set(
    (config.allowedMediaHosts ?? DEFAULT_ALLOWED_MEDIA_HOSTS).map((h) => h.toLowerCase())
  );

  const issues: GateIssue[] = [];

  // 1. Structural / schema gate
  if (course.schemaVersion !== "1.0.0") {
    issues.push({
      gate: "schema",
      severity: "hard",
      path: "schemaVersion",
      message: `Unsupported schemaVersion "${String(course.schemaVersion)}"; expected "1.0.0"`,
    });
  }
  if (!course.title || course.title.trim().length < 2) {
    issues.push({
      gate: "schema",
      severity: "hard",
      path: "title",
      message: "Course title is required",
    });
  }
  if (!Array.isArray(course.modules) || course.modules.length === 0) {
    issues.push({
      gate: "schema",
      severity: "hard",
      path: "modules",
      message: "Course must contain at least one module",
    });
  }

  const allQuizzes: Array<{ path: string; item: QuizItem }> = [];

  for (let mIdx = 0; mIdx < (course.modules ?? []).length; mIdx++) {
    const mod = course.modules[mIdx];
    const mPath = `modules[${mIdx}]`;

    // 2. ADHD / scannability gate (module level)
    if (!mod.tldr || mod.tldr.trim().length === 0) {
      issues.push({
        gate: "adhd-scannability",
        severity: "hard",
        path: `${mPath}.tldr`,
        message: "Module must open with a concise TL;DR summary",
      });
    } else if (mod.tldr.length > maxTldrChars) {
      issues.push({
        gate: "adhd-scannability",
        severity: "hard",
        path: `${mPath}.tldr`,
        message: `Module TL;DR exceeds ${maxTldrChars} chars (${mod.tldr.length})`,
      });
    }

    if (mod.keyPoints.length < minKeyPoints || mod.keyPoints.length > maxKeyPoints) {
      issues.push({
        gate: "adhd-scannability",
        severity: "hard",
        path: `${mPath}.keyPoints`,
        message: `Module keyPoints must have ${minKeyPoints}-${maxKeyPoints} items`,
      });
    }

    // Research source URL allowlist
    for (let sIdx = 0; sIdx < (mod.researchSources ?? []).length; sIdx++) {
      const src = mod.researchSources![sIdx];
      checkUrl(src.url, `${mPath}.researchSources[${sIdx}].url`, allowedHosts, issues);
    }

    for (let lIdx = 0; lIdx < mod.lessons.length; lIdx++) {
      const lesson = mod.lessons[lIdx];
      const lPath = `${mPath}.lessons[${lIdx}]`;

      if (!lesson.tldr || lesson.tldr.length > maxTldrChars) {
        issues.push({
          gate: "adhd-scannability",
          severity: "hard",
          path: `${lPath}.tldr`,
          message: `Lesson TL;DR must be 1-${maxTldrChars} chars`,
        });
      }

      if (!lesson.narration?.cues?.length) {
        issues.push({
          gate: "narration",
          severity: "warn",
          path: `${lPath}.narration.cues`,
          message: "Lesson has no slide-synced narration cues",
        });
      }

      for (let aIdx = 0; aIdx < (lesson.media ?? []).length; aIdx++) {
        const asset = lesson.media![aIdx];
        const aPath = `${lPath}.media[${aIdx}]`;
        if (asset.url) {
          checkUrl(asset.url, `${aPath}.url`, allowedHosts, issues);
        }
        if ((asset.kind === "image" || asset.kind === "diagram-svg") && !asset.alt) {
          issues.push({
            gate: "a11y",
            severity: "hard",
            path: `${aPath}.alt`,
            message: `Media asset of kind "${asset.kind}" must include alt text`,
          });
        }
      }
    }

    for (let qIdx = 0; qIdx < mod.quiz.length; qIdx++) {
      const q = mod.quiz[qIdx];
      const qPath = `${mPath}.quiz[${qIdx}]`;
      allQuizzes.push({ path: qPath, item: q });
      if (q.options.length !== 4) {
        issues.push({
          gate: "quiz",
          severity: "hard",
          path: `${qPath}.options`,
          message: "Quiz item must have exactly 4 options",
        });
      }
      if (q.correctIndex < 0 || q.correctIndex > 3) {
        issues.push({
          gate: "quiz",
          severity: "hard",
          path: `${qPath}.correctIndex`,
          message: "correctIndex must be 0, 1, 2, or 3",
        });
      }
    }
  }

  // 3. Quiz answer-index balance gate (catches "mostly B" bias across >= 4 questions)
  if (allQuizzes.length >= 4) {
    const counts = [0, 0, 0, 0];
    for (const { item } of allQuizzes) {
      if (item.correctIndex >= 0 && item.correctIndex <= 3) {
        counts[item.correctIndex]++;
      }
    }
    for (let i = 0; i < 4; i++) {
      const ratio = counts[i] / allQuizzes.length;
      if (ratio > quizMaxRatio) {
        issues.push({
          gate: "quiz-balance",
          severity: "hard",
          path: "modules[*].quiz",
          message: `Option index ${i} is correct ${(ratio * 100).toFixed(0)}% of the time (limit: ${(quizMaxRatio * 100).toFixed(0)}%). Run shuffleCourseQuizzes() before rendering.`,
        });
      }
    }
  }

  const hardFailures = issues.filter((i) => i.severity === "hard");
  const warnings = issues.filter((i) => i.severity === "warn");

  return {
    passed: hardFailures.length === 0,
    hardFailures,
    warnings,
  };
}

function checkUrl(
  rawUrl: string,
  path: string,
  allowedHosts: Set<string>,
  issues: GateIssue[]
): void {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      issues.push({
        gate: "media-url",
        severity: "hard",
        path,
        message: `URL must use https:// (got ${parsed.protocol})`,
      });
      return;
    }
    if (!allowedHosts.has(parsed.hostname.toLowerCase())) {
      issues.push({
        gate: "media-url",
        severity: "hard",
        path,
        message: `Host "${parsed.hostname}" is not in allowedMediaHosts`,
      });
    }
  } catch {
    issues.push({
      gate: "media-url",
      severity: "hard",
      path,
      message: `Invalid URL "${rawUrl}"`,
    });
  }
}
