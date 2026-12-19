import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CourseIR, VisualExplainer } from "../ir/types.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderExplainerCard(ex: VisualExplainer, expId: string): string {
  const colX = [20, 290, 560];
  const rowY = [28, 162];
  const nodeW = 180;
  const nodeH = 74;
  const posById = new Map<string, { x: number; y: number; cx: number; cy: number }>();

  const maxRow = ex.nodes.reduce((m, n) => Math.max(m, n.row), 0);
  const svgH = maxRow > 0 ? 260 : 130;

  for (const n of ex.nodes) {
    const x = colX[Math.max(0, Math.min(2, n.col))];
    const y = rowY[Math.max(0, Math.min(1, n.row))];
    posById.set(n.id, { x, y, cx: x + nodeW / 2, cy: y + nodeH / 2 });
  }

  const edgesSvg = ex.edges
    .map((e, idx) => {
      const a = posById.get(e.from);
      const b = posById.get(e.to);
      if (!a || !b) return "";
      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      let x1 = a.cx;
      let y1 = a.cy;
      let x2 = b.cx;
      let y2 = b.cy;
      if (Math.abs(dx) >= Math.abs(dy)) {
        x1 = dx >= 0 ? a.x + nodeW : a.x;
        x2 = dx >= 0 ? b.x - 6 : b.x + nodeW + 6;
      } else {
        y1 = dy >= 0 ? a.y + nodeH : a.y;
        y2 = dy >= 0 ? b.y - 6 : b.y + nodeH + 6;
      }
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 8;
      const labelSvg = e.label
        ? `<text x="${mx}" y="${my}" text-anchor="middle" class="exp-edge-label">${escapeHtml(e.label)}</text>`
        : "";
      return `<g class="exp-edge" data-exp-edge="${idx}">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="exp-line" marker-end="url(#arrow-${expId})" />
        ${labelSvg}
      </g>`;
    })
    .join("");

  const nodesSvg = ex.nodes
    .map((n) => {
      const p = posById.get(n.id)!;
      const sub = n.sublabel
        ? `<text x="${p.cx}" y="${p.y + 49}" text-anchor="middle" class="exp-node-sub">${escapeHtml(n.sublabel)}</text>`
        : "";
      return `<g class="exp-node" data-exp-node="${escapeHtml(n.id)}">
        <rect x="${p.x}" y="${p.y}" width="${nodeW}" height="${nodeH}" rx="12" class="exp-rect" />
        <text x="${p.cx}" y="${p.y + (n.sublabel ? 30 : 41)}" text-anchor="middle" class="exp-node-label">${escapeHtml(n.label)}</text>
        ${sub}
      </g>`;
    })
    .join("");

  const stepPills = ex.steps
    .map(
      (_, sIdx) =>
        `<button type="button" class="pill-btn exp-pill${sIdx === 0 ? " active" : ""}" data-exp-step="${sIdx}">Step ${sIdx + 1}</button>`
    )
    .join("");

  const stepsJson = escapeHtml(JSON.stringify(ex.steps));

  return `<div class="card explainer-card" data-focus-item="true" data-explainer-id="${expId}" data-steps="${stepsJson}">
    <div class="card-top">
      <span class="tag accent">Interactive Visual Explainer</span>
      <span class="tag subtle" data-exp-counter>Step 1 / ${ex.steps.length}</span>
    </div>
    <h3>${escapeHtml(ex.title)}</h3>
    <div class="exp-stage">
      <svg class="exp-svg" viewBox="0 0 760 ${svgH}" role="img" aria-label="${escapeHtml(ex.title)}">
        <defs>
          <marker id="arrow-${expId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
          </marker>
        </defs>
        ${edgesSvg}
        ${nodesSvg}
      </svg>
    </div>
    <p class="exp-caption" data-exp-caption>${escapeHtml(ex.steps[0]?.caption ?? "")}</p>
    <div class="exp-controls">
      <div class="exp-btn-row">
        <button type="button" class="btn sm" data-exp-prev>← Prev</button>
        <button type="button" class="btn primary sm" data-exp-play>Play</button>
        <button type="button" class="btn sm" data-exp-next>Next →</button>
      </div>
      <div class="exp-pills">${stepPills}</div>
    </div>
  </div>`;
}

/**
 * Deterministically renders a validated Course IR into a self-contained HTML string.
 * Same Course IR always produces byte-identical output.
 */
export function renderCourseHtml(course: CourseIR): string {
  const safeJson = JSON.stringify(course).replace(/</g, "\\u003c");
  const totalLessons = course.modules.reduce((acc, m) => acc + m.lessons.length, 0);
  const totalQuizzes = course.modules.reduce((acc, m) => acc + m.quiz.length, 0);
  const reviewBadge = course.provenance?.crossModelReviewed
    ? `<span class="tag accent">Cross-model reviewed</span>`
    : `<span class="tag subtle">Single-model</span>`;

  const sidebarItemsHtml = course.modules
    .map(
      (mod, mIdx) =>
        `<a class="nav-item" href="#${escapeHtml(mod.id)}" data-nav-mod="${escapeHtml(mod.id)}">
          <span class="nav-check" data-mod-check="${escapeHtml(mod.id)}">${mIdx + 1}</span>
          <span class="nav-text">${escapeHtml(mod.title)}</span>
        </a>`
    )
    .join("");

  const modulesHtml = course.modules
    .map((mod, mIdx) => {
      const keyPointsHtml = mod.keyPoints
        .map((kp) => `<li class="kp-chip">${escapeHtml(kp)}</li>`)
        .join("");

      const sourcesHtml = (mod.researchSources ?? []).length
        ? `<div class="sources-row"><span class="sources-label">Sources</span> ${mod.researchSources!
            .map(
              (s) =>
                `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)}</a>`
            )
            .join(" · ")}</div>`
        : "";

      const explainerHtml = mod.visualExplainer
        ? renderExplainerCard(mod.visualExplainer, `exp-${mIdx}`)
        : "";

      const videosHtml = (mod.videos ?? []).length
        ? `<div class="video-grid">${mod.videos!
            .map(
              (v) =>
                `<div class="card video-card" data-yt-id="${escapeHtml(v.videoId)}">
                  <button type="button" class="yt-thumb-btn" data-play-yt="${escapeHtml(v.videoId)}" aria-label="Play video: ${escapeHtml(v.title)}">
                    <img src="${escapeHtml(v.thumbnailUrl)}" alt="${escapeHtml(v.title)}" loading="lazy" />
                    <span class="yt-play-badge" aria-hidden="true">▶</span>
                  </button>
                  <div class="video-meta">
                    <span class="tag accent">Verified Video</span>
                    <strong>${escapeHtml(v.title)}</strong>
                    <span class="muted">${escapeHtml(v.author)}</span>
                  </div>
                </div>`
            )
            .join("")}</div>`
        : "";

      const lessonsHtml = mod.lessons
        .map((lesson) => {
          const lessonPoints = lesson.keyPoints
            .map((kp) => `<li class="kp-chip">${escapeHtml(kp)}</li>`)
            .join("");

          const cuesHtml = lesson.narration.cues
            .map(
              (c, cIdx) =>
                `<li class="cue-item" data-cue-lesson="${escapeHtml(lesson.id)}" data-cue-idx="${cIdx}" data-slide="${c.slide}" data-pause="${c.pauseMs ?? 300}"><span class="slide-pill">Slide ${c.slide}</span><span>${escapeHtml(c.text)}</span></li>`
            )
            .join("");

          const exerciseHtml = lesson.exercise
            ? `<div class="subcard exercise-box">
                <div class="subcard-head"><span class="tag">Practice</span><h4>Active Recall Exercise</h4></div>
                <p class="exercise-prompt">${escapeHtml(lesson.exercise.prompt)}</p>
                <details class="disclosure exercise-hint"><summary>Show hint</summary><p>${escapeHtml(lesson.exercise.hint)}</p></details>
                <details class="disclosure exercise-answer"><summary>Reveal Worked Answer</summary><p>${escapeHtml(lesson.exercise.workedAnswer)}</p></details>
              </div>`
            : "";

          return `<article class="card lesson-card" data-focus-item="true" data-lesson-id="${escapeHtml(lesson.id)}" data-parent-mod="${escapeHtml(mod.id)}">
            <div class="card-top">
              <span class="tag">Lesson</span>
              <button type="button" class="btn-ghost btn-complete" data-complete-lesson="${escapeHtml(lesson.id)}">Mark complete</button>
            </div>
            <h3>${escapeHtml(lesson.title)}</h3>
            <div class="tldr-box"><span class="tldr-label">TL;DR</span><p>${escapeHtml(lesson.tldr)}</p></div>
            <ul class="kp-list">${lessonPoints}</ul>
            <details class="disclosure deep-dive"><summary>Read full lesson</summary><p class="lesson-body">${escapeHtml(lesson.body)}</p></details>
            <div class="subcard narration-box">
              <div class="narration-header">
                <div><strong>Slide-Synced Narration</strong> <span class="muted">(${lesson.narration.cues.length} cues)</span></div>
                <button type="button" class="btn btn-sm btn-audio" data-speak-lesson="${escapeHtml(lesson.id)}">Play Narration</button>
              </div>
              <ol class="cue-list">${cuesHtml}</ol>
            </div>
            ${exerciseHtml}
          </article>`;
        })
        .join("");

      const quizHtml = mod.quiz
        .map((q, qIdx) => {
          const qKey = `${mIdx}-${qIdx}`;
          const opts = q.options
            .map(
              (opt, oIdx) =>
                `<button type="button" class="quiz-opt" data-q="${qKey}" data-idx="${oIdx}" aria-pressed="false"><span class="opt-letter">${String.fromCharCode(65 + oIdx)}</span><span class="opt-text">${escapeHtml(opt)}</span></button>`
            )
            .join("");
          return `<div class="card quiz-card" data-focus-item="true" data-q-card="${qKey}" data-correct="${q.correctIndex}">
            <div class="card-top">
              <span class="tag">Quiz ${qIdx + 1} of ${mod.quiz.length}</span>
              <span class="tag subtle">Bloom: ${escapeHtml(q.bloomLevel)}</span>
            </div>
            <p class="quiz-q">${escapeHtml(q.question)}</p>
            <div class="confidence-row" role="group" aria-label="Confidence calibration">
              <span class="muted">Confidence:</span>
              <button type="button" class="pill-btn conf-btn" data-q="${qKey}" data-conf="low">Low</button>
              <button type="button" class="pill-btn conf-btn" data-q="${qKey}" data-conf="med">Medium</button>
              <button type="button" class="pill-btn conf-btn" data-q="${qKey}" data-conf="high">High</button>
            </div>
            <div class="quiz-opts">${opts}</div>
            <div class="quiz-actions">
              <button type="button" class="btn primary btn-check-quiz" data-check-q="${qKey}">Check Answer</button>
              <span class="quiz-status" id="st-${qKey}"></span>
            </div>
            <p class="quiz-feedback" id="fb-${qKey}" hidden>${escapeHtml(q.explanation)}</p>
          </div>`;
        })
        .join("");

      const cardsHtml = mod.flashcards
        .map(
          (fc, fIdx) =>
            `<button type="button" class="flashcard-btn" data-fc="${mIdx}-${fIdx}" aria-expanded="false">
              <span class="fc-label">Card ${fIdx + 1} of ${mod.flashcards.length} · Tap to flip</span>
              <span class="fc-front">${escapeHtml(fc.front)}</span>
              <span class="fc-back" hidden>${escapeHtml(fc.back)}</span>
            </button>`
        )
        .join("");

      return `<section class="module" id="${escapeHtml(mod.id)}">
        <div class="card module-head">
          <div class="card-top">
            <span class="tag accent">Module ${mIdx + 1}</span>
            <div style="display:flex;gap:0.4rem;align-items:center;flex-wrap:wrap">
              <span class="tag subtle">Bloom: ${escapeHtml(mod.bloomLevel)}</span>
              <button type="button" class="btn-ghost btn-mod-done" data-done-mod="${escapeHtml(mod.id)}">Mark module done</button>
            </div>
          </div>
          <h2>${escapeHtml(mod.title)}</h2>
          <div class="tldr-box"><span class="tldr-label">TL;DR</span><p>${escapeHtml(mod.tldr)}</p></div>
          <ul class="kp-list">${keyPointsHtml}</ul>
          ${sourcesHtml}
        </div>
        ${explainerHtml}
        ${videosHtml}
        ${lessonsHtml}
        <div class="section-block">
          <h3 class="section-title">Confidence-Calibrated Quiz</h3>
          ${quizHtml}
        </div>
        <div class="section-block flashcards-section">
          <h3 class="section-title">Flashcards</h3>
          <div class="flashcards-grid">${cardsHtml}</div>
        </div>
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>${escapeHtml(course.title)} — Coursesmith</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%236366f1'/%3E%3Cstop offset='100%25' stop-color='%234338ca'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='url(%23g)'/%3E%3Cpath d='M9 22.5v-13A2.5 2.5 0 0 1 11.5 7H23v18H11.5a2.5 2.5 0 0 1 0-5H23' fill='none' stroke='%23fff' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" />
  <style>
    :root, [data-theme="light"] {
      --bg: #f7f8fb; --surface: #ffffff; --surface-subtle: #eef0f6; --surface-glass: rgba(255,255,255,0.84);
      --fg: #0d1117; --muted: #525b6e; --accent: #4f46e5; --accent-hover: #4338ca; --accent-soft: rgba(79,70,229,0.09); --accent-ring: rgba(79,70,229,0.22);
      --border: #e3e6ee; --border-strong: #d1d6e3; --shadow: 0 1px 2px rgba(13,17,23,0.04), 0 12px 32px -18px rgba(13,17,23,0.12);
      --inner-highlight: inset 0 1px 0 rgba(255,255,255,0.7);
      --ok-bg: rgba(16,185,129,0.10); --ok-border: rgba(16,185,129,0.45); --ok-fg: #047857;
      --err-bg: rgba(239,68,68,0.08); --err-border: rgba(239,68,68,0.38); --err-fg: #b91c1c;
    }
    [data-theme="soft"] {
      --bg: #f5f0e6; --surface: #fdfbf7; --surface-subtle: #ece5d7; --surface-glass: rgba(253,251,247,0.86);
      --fg: #1d1a16; --muted: #635b4e; --accent: #3b5bdb; --accent-hover: #2f4bc4; --accent-soft: rgba(59,91,219,0.09); --accent-ring: rgba(59,91,219,0.22);
      --border: #e2d9c8; --border-strong: #d2c6b0; --shadow: 0 1px 2px rgba(29,26,22,0.04), 0 12px 32px -18px rgba(29,26,22,0.10);
      --inner-highlight: inset 0 1px 0 rgba(255,255,255,0.65);
      --ok-bg: rgba(16,185,129,0.11); --ok-border: rgba(16,185,129,0.42); --ok-fg: #065f46;
      --err-bg: rgba(220,38,38,0.08); --err-border: rgba(220,38,38,0.35); --err-fg: #991b1b;
    }
    [data-theme="dark"] {
      --bg: #090a0f; --surface: #11131a; --surface-subtle: #181b25; --surface-glass: rgba(17,19,26,0.82);
      --fg: #f4f5f8; --muted: #98a0b3; --accent: #818cf8; --accent-hover: #6366f1; --accent-soft: rgba(129,140,248,0.14); --accent-ring: rgba(129,140,248,0.30);
      --border: rgba(255,255,255,0.09); --border-strong: rgba(255,255,255,0.16); --shadow: 0 1px 2px rgba(0,0,0,0.45), 0 18px 42px -24px rgba(0,0,0,0.75);
      --inner-highlight: inset 0 1px 0 rgba(255,255,255,0.06);
      --ok-bg: rgba(16,185,129,0.14); --ok-border: rgba(16,185,129,0.45); --ok-fg: #6ee7b7;
      --err-bg: rgba(239,68,68,0.13); --err-border: rgba(239,68,68,0.42); --err-fg: #fca5a5;
    }
    * { box-sizing: border-box; }
    html, body { max-width: 100%; overflow-x: hidden; margin: 0; padding: 0; }
    body { font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--fg); line-height: 1.65; overflow-wrap: anywhere; -webkit-font-smoothing: antialiased; }
    [data-theme="dark"] body { background-image: radial-gradient(900px 420px at 50% -120px, rgba(99,102,241,0.14), transparent 65%); background-repeat: no-repeat; }
    .topbar { position: sticky; top: 0; z-index: 30; background: var(--surface-glass); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); border-bottom: 1px solid var(--border); padding: 0.65rem 1rem; display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
    .topbar-left { display: flex; align-items: center; gap: 0.5rem; min-width: 0; flex: 1; }
    .brand { font-weight: 700; font-size: 0.95rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .controls { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
    .btn, .pill-btn, .btn-ghost { cursor: pointer; font-family: inherit; font-weight: 600; font-size: 0.84rem; border-radius: 0.6rem; min-height: 36px; padding: 0.4rem 0.75rem; max-width: 100%; white-space: nowrap; flex-shrink: 0; }
    .btn { border: 1px solid var(--border); background: var(--surface); color: var(--fg); }
    .btn.primary { background: linear-gradient(180deg, var(--accent) 0%, var(--accent-hover) 100%); color: #fff; border-color: transparent; box-shadow: 0 1px 2px rgba(0,0,0,0.18), inset 0 1px 0 rgba(255,255,255,0.22); }
    [data-theme="dark"] .btn.primary { background: linear-gradient(180deg, #6366f1 0%, #4f46e5 100%); }
    .btn.sm { min-height: 34px; padding: 0.34rem 0.65rem; font-size: 0.8rem; }
    .btn-ghost { border: 1px solid transparent; background: var(--surface-subtle); color: var(--muted); }
    .btn-ghost.done { background: var(--ok-bg); color: var(--ok-fg); border-color: var(--ok-border); }
    .theme-seg { display: inline-flex; background: var(--surface-subtle); padding: 2px; border-radius: 0.6rem; border: 1px solid var(--border); }
    .theme-seg button { border: 0; background: transparent; color: var(--muted); padding: 0.25rem 0.55rem; font-size: 0.76rem; font-weight: 600; border-radius: 0.45rem; cursor: pointer; min-height: 30px; }
    .theme-seg button.active { background: var(--surface); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
    .menu-toggle { display: none; }

    .layout { max-width: 1120px; margin: 0 auto; padding: 1.25rem 1rem 3rem; display: grid; grid-template-columns: 260px minmax(0, 760px); gap: 1.5rem; align-items: start; justify-content: center; }
    .sidebar { position: sticky; top: 4.5rem; background: var(--surface); border: 1px solid var(--border); border-radius: 0.9rem; padding: 1rem; box-shadow: var(--shadow); }
    .progress-wrap { margin-bottom: 1rem; }
    .progress-head { display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 600; color: var(--muted); margin-bottom: 0.35rem; }
    .progress-track { height: 7px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: var(--accent); border-radius: 999px; transition: width 0.25s ease; }
    .nav-list { display: grid; gap: 0.35rem; }
    .nav-item { display: flex; align-items: center; gap: 0.55rem; padding: 0.48rem 0.55rem; border-radius: 0.6rem; text-decoration: none; color: var(--fg); font-size: 0.86rem; font-weight: 500; }
    .nav-check { width: 22px; height: 22px; flex: 0 0 22px; border-radius: 999px; background: var(--surface-subtle); color: var(--muted); font-size: 0.74rem; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
    .nav-check.done { background: var(--ok-bg); color: var(--ok-fg); border: 1px solid var(--ok-border); }

    .content { min-width: 0; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 1rem; padding: 1.4rem; margin-bottom: 1rem; box-shadow: var(--shadow), var(--inner-highlight); }
    .hero h1 { font-family: "Instrument Serif", Georgia, "Times New Roman", serif; font-size: 2.15rem; font-weight: 400; line-height: 1.12; letter-spacing: -0.015em; margin: 0 0 0.5rem; }
    .hero-meta { display: flex; flex-wrap: wrap; gap: 0.45rem; margin-top: 0.85rem; }
    .card-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
    h2 { font-size: 1.28rem; letter-spacing: -0.02em; margin: 0 0 0.6rem; }
    h3 { font-size: 1.12rem; margin: 0 0 0.6rem; }
    h4 { font-size: 0.98rem; margin: 0; }
    .section-title { font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 1.25rem 0 0.65rem 0.2rem; }
    .tag { display: inline-flex; align-items: center; font-size: 0.74rem; font-weight: 700; padding: 0.2rem 0.55rem; border-radius: 999px; background: var(--surface-subtle); color: var(--fg); }
    .tag.accent { background: var(--accent-soft); color: var(--accent); }
    .tag.subtle { color: var(--muted); }
    .muted { color: var(--muted); font-size: 0.9rem; margin: 0; }

    /* Interactive Animated SVG Explainer */
    .exp-stage { background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 0.75rem; padding: 0.65rem; margin: 0.5rem 0 0.75rem; }
    .exp-svg { width: 100%; height: auto; display: block; color: var(--muted); }
    .exp-rect { fill: var(--surface); stroke: var(--border); stroke-width: 1.8; transition: stroke 0.25s, fill 0.25s, filter 0.25s; }
    .exp-node-label { fill: var(--fg); font-size: 13px; font-weight: 700; font-family: inherit; }
    .exp-node-sub { fill: var(--muted); font-size: 10.5px; font-weight: 500; font-family: inherit; }
    .exp-node.active .exp-rect { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 2.6; }
    .exp-line { stroke: var(--border); stroke-width: 2.2; transition: stroke 0.25s; }
    .exp-edge.active { color: var(--accent); }
    .exp-edge.active .exp-line { stroke: var(--accent); stroke-width: 2.8; stroke-dasharray: 8 5; animation: csDashFlow 1.1s linear infinite; }
    .exp-edge-label { fill: var(--muted); font-size: 10.5px; font-weight: 600; font-family: inherit; }
    .exp-edge.active .exp-edge-label { fill: var(--accent); }
    @keyframes csDashFlow { to { stroke-dashoffset: -26; } }
    .exp-caption { background: var(--accent-soft); border-left: 3px solid var(--accent); border-radius: 0.5rem; padding: 0.65rem 0.85rem; margin: 0 0 0.75rem; font-weight: 500; font-size: 0.94rem; }
    .exp-controls { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
    .exp-btn-row, .exp-pills { display: flex; gap: 0.35rem; flex-wrap: wrap; align-items: center; }

    /* Verified YouTube Click-to-Play Cards */
    .video-grid { display: grid; gap: 0.85rem; margin-bottom: 1rem; }
    .video-card { padding: 0; overflow: hidden; margin-bottom: 0; }
    .yt-thumb-btn { position: relative; display: block; width: 100%; aspect-ratio: 16 / 9; padding: 0; border: 0; background: #000; cursor: pointer; overflow: hidden; }
    .yt-thumb-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .yt-play-badge { position: absolute; inset: 0; margin: auto; width: 60px; height: 42px; border-radius: 12px; background: rgba(15,23,42,0.82); color: #fff; font-size: 1.15rem; display: flex; align-items: center; justify-content: center; }
    .yt-iframe { width: 100%; aspect-ratio: 16 / 9; border: 0; display: block; }
    .video-meta { padding: 0.85rem 1rem; display: flex; flex-direction: column; gap: 0.25rem; align-items: flex-start; }

    .tldr-box { background: var(--accent-soft); border-left: 3px solid var(--accent); border-radius: 0.55rem; padding: 0.75rem 0.95rem; margin: 0.75rem 0; }
    .tldr-label { display: inline-block; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); margin-bottom: 0.2rem; }
    .tldr-box p { margin: 0; font-weight: 500; }
    .kp-list { list-style: none; padding: 0; margin: 0.75rem 0; display: grid; gap: 0.45rem; }
    .kp-chip { background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 0.6rem; padding: 0.5rem 0.75rem; font-size: 0.92rem; font-weight: 500; }
    .disclosure { border: 1px solid var(--border); border-radius: 0.65rem; padding: 0.6rem 0.85rem; margin-top: 0.75rem; background: var(--surface); }
    .disclosure summary { cursor: pointer; font-weight: 600; font-size: 0.92rem; color: var(--accent); }
    .disclosure p { margin: 0.65rem 0 0; }
    .subcard { background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 0.75rem; padding: 0.9rem; margin-top: 0.85rem; }
    .subcard-head { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.45rem; }
    .narration-header { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
    .cue-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.4rem; }
    .cue-item { display: flex; align-items: baseline; gap: 0.5rem; padding: 0.4rem 0.55rem; border-radius: 0.5rem; font-size: 0.9rem; }
    .cue-item.active-cue { background: var(--accent-soft); font-weight: 600; }
    .slide-pill { flex: 0 0 auto; font-size: 0.72rem; font-weight: 700; color: var(--accent); background: var(--surface); border: 1px solid var(--border); border-radius: 999px; padding: 0.1rem 0.45rem; }

    .quiz-q { font-size: 1.02rem; font-weight: 600; margin: 0.4rem 0 0.75rem; }
    .confidence-row { display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
    .pill-btn { border: 1px solid var(--border); background: var(--surface-subtle); color: var(--muted); border-radius: 999px; padding: 0.25rem 0.7rem; min-height: 32px; }
    .pill-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }
    .quiz-opts { display: grid; gap: 0.5rem; }
    .quiz-opt { display: flex; align-items: flex-start; gap: 0.65rem; text-align: left; width: 100%; padding: 0.7rem 0.85rem; border-radius: 0.7rem; border: 1px solid var(--border); background: var(--surface); color: var(--fg); font-family: inherit; font-size: 0.94rem; cursor: pointer; }
    .opt-letter { width: 24px; height: 24px; flex: 0 0 24px; border-radius: 999px; background: var(--surface-subtle); color: var(--muted); font-size: 0.78rem; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
    .quiz-opt.selected { border-color: var(--accent); background: var(--accent-soft); }
    .quiz-opt.selected .opt-letter { background: var(--accent); color: #fff; }
    .quiz-opt.correct { background: var(--ok-bg); border-color: var(--ok-border); }
    .quiz-opt.wrong { background: var(--err-bg); border-color: var(--err-border); }
    .quiz-actions { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.85rem; }
    .quiz-status { font-weight: 700; font-size: 0.9rem; }
    .quiz-feedback { margin: 0.75rem 0 0; padding: 0.7rem 0.85rem; border-radius: 0.6rem; background: var(--surface-subtle); font-size: 0.92rem; }

    .flashcards-grid { display: grid; gap: 0.65rem; }
    .flashcard-btn { display: flex; flex-direction: column; align-items: flex-start; gap: 0.4rem; width: 100%; text-align: left; padding: 1rem; border-radius: 0.85rem; border: 1px solid var(--border); background: var(--surface); color: var(--fg); cursor: pointer; box-shadow: var(--shadow); font-family: inherit; }
    .flashcard-btn.flipped { background: var(--accent-soft); border-color: var(--accent); }
    .fc-label { font-size: 0.72rem; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .fc-front { font-weight: 700; font-size: 1rem; }
    .fc-back { font-size: 0.95rem; }

    /* 5-Min Sprint Modal */
    .sprint-overlay { position: fixed; inset: 0; z-index: 60; background: rgba(15,23,42,0.55); display: none; align-items: center; justify-content: center; padding: 1rem; }
    .sprint-overlay.open { display: flex; }
    .sprint-modal { background: var(--surface); border: 1px solid var(--border); border-radius: 1rem; max-width: 580px; width: 100%; max-height: 90dvh; overflow-y: auto; padding: 1.25rem; box-shadow: 0 20px 50px rgba(15,23,42,0.28); }
    .sprint-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.75rem; }

    .sources-row { margin-top: 0.75rem; font-size: 0.84rem; color: var(--muted); }
    .sources-label { font-weight: 700; margin-right: 0.35rem; }
    a { color: var(--accent); word-break: break-word; }

    .focus-nav { display: none; justify-content: space-between; align-items: center; gap: 0.5rem; background: var(--surface); border: 1px solid var(--border); border-radius: 0.85rem; padding: 0.75rem 1rem; margin-bottom: 1rem; box-shadow: var(--shadow); }
    body.focus-mode .sidebar, body.focus-mode .hero, body.focus-mode .module-head, body.focus-mode .section-title, body.focus-mode .flashcards-section, body.focus-mode .video-grid { display: none; }
    body.focus-mode .layout { grid-template-columns: minmax(0, 760px); }
    body.focus-mode .focus-nav { display: flex; }
    body.focus-mode [data-focus-item="true"] { display: none; }
    body.focus-mode [data-focus-item="true"].focus-active { display: block; font-size: 1.03rem; }

    @media (max-width: 900px) {
      .layout { grid-template-columns: minmax(0, 1fr); padding: 0.85rem 0.85rem 2.5rem; gap: 0.85rem; }
      .menu-toggle { display: inline-flex; }
      .sidebar { display: none; position: static; }
      .sidebar.open { display: block; }
      .card { padding: 1rem; }
      .hero h1 { font-size: 1.35rem; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-left">
      <button type="button" class="btn sm menu-toggle" id="btn-menu">Modules</button>
      <div class="brand">${escapeHtml(course.title)}</div>
    </div>
    <div class="controls">
      <div class="theme-seg" role="group" aria-label="Theme">
        <button type="button" data-set-theme="light" class="active">Light</button>
        <button type="button" data-set-theme="soft">Soft</button>
        <button type="button" data-set-theme="dark">Dark</button>
      </div>
      <button type="button" class="btn sm primary" id="btn-sprint">⚡ 5-Min Sprint</button>
      <button type="button" class="btn sm" id="btn-audio-unlock">Enable Sound</button>
      <button type="button" class="btn sm" id="btn-focus">Focus Mode</button>
      <button type="button" class="btn sm" id="btn-export">Export IR</button>
    </div>
  </header>

  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="progress-wrap">
        <div class="progress-head"><span>Course progress</span><span id="progress-pct">0%</span></div>
        <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
      </div>
      <nav class="nav-list" aria-label="Modules">${sidebarItemsHtml}</nav>
    </aside>

    <main class="content">
      <section class="card hero">
        <h1>${escapeHtml(course.title)}</h1>
        <p class="muted">${escapeHtml(course.subtitle)}</p>
        <div class="hero-meta">
          <span class="tag accent">${course.modules.length} ${course.modules.length === 1 ? "module" : "modules"}</span>
          <span class="tag subtle">${totalLessons} ${totalLessons === 1 ? "lesson" : "lessons"}</span>
          <span class="tag subtle">${totalQuizzes} quiz items</span>
          <span class="tag subtle">~${course.estimatedMinutes ?? 20} min</span>
          ${reviewBadge}
        </div>
      </section>

      <div class="focus-nav">
        <button type="button" class="btn sm" id="focus-prev">← Back</button>
        <span id="focus-counter" class="muted">1 / 1</span>
        <button type="button" class="btn primary sm" id="focus-next">Next →</button>
      </div>

      ${modulesHtml}
    </main>
  </div>

  <div class="sprint-overlay" id="sprint-overlay" role="dialog" aria-modal="true" aria-label="5-Minute ADHD Sprint">
    <div class="sprint-modal">
      <div class="sprint-head">
        <div><strong>⚡ 5-Min Sprint</strong> <span class="tag subtle" id="sprint-timer">05:00</span></div>
        <button type="button" class="btn sm" id="btn-sprint-close">Close</button>
      </div>
      <div class="progress-track" style="margin-bottom:0.9rem"><div class="progress-fill" id="sprint-prog"></div></div>
      <div id="sprint-body"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:1rem;gap:0.5rem">
        <span class="muted" id="sprint-step-label">Step 1</span>
        <button type="button" class="btn primary sm" id="btn-sprint-next">Next step →</button>
      </div>
    </div>
  </div>

  <script id="course-ir" type="application/json">${safeJson}</script>
  <script>
    (function () {
      const ir = JSON.parse(document.getElementById("course-ir").textContent);

      function applyTheme(t) {
        document.documentElement.setAttribute("data-theme", t);
        try { localStorage.setItem("cs_theme", t); } catch {}
        document.querySelectorAll("[data-set-theme]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-set-theme") === t));
      }
      try {
        const s = localStorage.getItem("cs_theme");
        if (s === "light" || s === "soft" || s === "dark") applyTheme(s);
      } catch {}
      document.querySelectorAll("[data-set-theme]").forEach((btn) => btn.addEventListener("click", () => applyTheme(btn.getAttribute("data-set-theme"))));

      document.getElementById("btn-menu").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));

      // Animated SVG Explainers
      document.querySelectorAll("[data-explainer-id]").forEach((card) => {
        const steps = JSON.parse(card.getAttribute("data-steps") || "[]");
        if (!steps.length) return;
        let idx = 0;
        let timer = null;
        const caption = card.querySelector("[data-exp-caption]");
        const counter = card.querySelector("[data-exp-counter]");
        const playBtn = card.querySelector("[data-exp-play]");

        function renderStep(i) {
          idx = (i + steps.length) % steps.length;
          const st = steps[idx];
          const activeNodes = new Set(st.activeNodeIds || []);
          const activeEdges = new Set(st.activeEdgeIndices || []);
          card.querySelectorAll("[data-exp-node]").forEach((el) => el.classList.toggle("active", activeNodes.has(el.getAttribute("data-exp-node"))));
          card.querySelectorAll("[data-exp-edge]").forEach((el) => el.classList.toggle("active", activeEdges.has(Number(el.getAttribute("data-exp-edge")))));
          card.querySelectorAll("[data-exp-step]").forEach((el) => el.classList.toggle("active", Number(el.getAttribute("data-exp-step")) === idx));
          if (caption) caption.textContent = st.caption || "";
          if (counter) counter.textContent = "Step " + (idx + 1) + " / " + steps.length;
        }
        function stop() { if (timer) { clearInterval(timer); timer = null; } if (playBtn) playBtn.textContent = "Play"; }
        card.querySelector("[data-exp-prev]")?.addEventListener("click", () => { stop(); renderStep(idx - 1); });
        card.querySelector("[data-exp-next]")?.addEventListener("click", () => { stop(); renderStep(idx + 1); });
        card.querySelectorAll("[data-exp-step]").forEach((b) => b.addEventListener("click", () => { stop(); renderStep(Number(b.getAttribute("data-exp-step"))); }));
        playBtn?.addEventListener("click", () => {
          if (timer) { stop(); return; }
          playBtn.textContent = "Pause";
          renderStep(idx + 1);
          timer = setInterval(() => renderStep(idx + 1), 2400);
        });
        renderStep(0);
      });

      // Click-to-play YouTube cards
      document.querySelectorAll("[data-play-yt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const vid = btn.getAttribute("data-play-yt");
          const iframe = document.createElement("iframe");
          iframe.className = "yt-iframe";
          iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(vid) + "?autoplay=1";
          iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
          iframe.allowFullscreen = true;
          btn.replaceWith(iframe);
        });
      });

      // Module + Lesson progress
      const doneMods = new Set();
      const completed = new Set();
      function updateProgress() {
        const totalMods = ir.modules.length || 1;
        let doneCount = 0;
        ir.modules.forEach((m, i) => {
          const isDone = doneMods.has(m.id) || (m.lessons.length > 0 && m.lessons.every((l) => completed.has(l.id)));
          if (isDone) doneCount++;
          const badge = document.querySelector('[data-mod-check="' + m.id + '"]');
          if (badge) { badge.classList.toggle("done", isDone); badge.textContent = isDone ? "✓" : String(i + 1); }
          const mBtn = document.querySelector('[data-done-mod="' + m.id + '"]');
          if (mBtn) { mBtn.classList.toggle("done", isDone); mBtn.textContent = isDone ? "✓ Module done" : "Mark module done"; }
        });
        const pct = Math.round((doneCount / totalMods) * 100);
        document.getElementById("progress-pct").textContent = pct + "%";
        document.getElementById("progress-fill").style.width = pct + "%";
      }
      document.querySelectorAll("[data-done-mod]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-done-mod");
          if (doneMods.has(id)) doneMods.delete(id); else doneMods.add(id);
          updateProgress();
        });
      });
      document.querySelectorAll("[data-complete-lesson]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-complete-lesson");
          if (completed.has(id)) { completed.delete(id); btn.classList.remove("done"); btn.textContent = "Mark complete"; }
          else { completed.add(id); btn.classList.add("done"); btn.textContent = "✓ Completed"; }
          updateProgress();
        });
      });

      // Audio + narration
      let audioUnlocked = false;
      try { audioUnlocked = localStorage.getItem("cs_audio") === "on"; } catch {}
      const unlockBtn = document.getElementById("btn-audio-unlock");
      function syncAudioLabel() { unlockBtn.textContent = audioUnlocked ? "Sound: On" : "Enable Sound"; }
      syncAudioLabel();
      unlockBtn.addEventListener("click", () => {
        audioUnlocked = !audioUnlocked;
        try { localStorage.setItem("cs_audio", audioUnlocked ? "on" : "off"); } catch {}
        syncAudioLabel();
      });
      document.querySelectorAll("[data-speak-lesson]").forEach((btn) => {
        btn.addEventListener("click", () => {
          audioUnlocked = true;
          try { localStorage.setItem("cs_audio", "on"); } catch {}
          syncAudioLabel();
          const lid = btn.getAttribute("data-speak-lesson");
          const cueEls = Array.from(document.querySelectorAll('[data-cue-lesson="' + lid + '"]'));
          cueEls.forEach((el, i) => el.classList.toggle("active-cue", i === 0));
          btn.textContent = "Playing Narration";
          const cues = ir.modules.flatMap((m) => m.lessons).find((l) => l.id === lid)?.narration?.cues || [];
          if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined" || !cues.length) return;
          try {
            window.speechSynthesis.cancel();
            cues.forEach((c, idx) => {
              const u = new SpeechSynthesisUtterance(c.text);
              u.rate = 0.96;
              u.onstart = () => cueEls.forEach((el, i) => el.classList.toggle("active-cue", i === idx));
              u.onend = () => { if (idx === cues.length - 1) btn.textContent = "Play Narration"; };
              window.speechSynthesis.speak(u);
            });
          } catch { btn.textContent = "Play Narration"; }
        });
      });

      // Focus Mode
      const focusItems = Array.from(document.querySelectorAll('[data-focus-item="true"]'));
      let focusIdx = 0;
      function updateFocus() {
        focusItems.forEach((el, i) => el.classList.toggle("focus-active", i === focusIdx));
        document.getElementById("focus-counter").textContent = (focusIdx + 1) + " / " + Math.max(focusItems.length, 1);
      }
      document.getElementById("btn-focus").addEventListener("click", () => { document.body.classList.toggle("focus-mode"); updateFocus(); });
      document.getElementById("focus-prev").addEventListener("click", () => { focusIdx = Math.max(0, focusIdx - 1); updateFocus(); });
      document.getElementById("focus-next").addEventListener("click", () => { focusIdx = Math.min(focusItems.length - 1, focusIdx + 1); updateFocus(); });

      // Quizzes
      const selectedOpt = {};
      const selectedConf = {};
      document.querySelectorAll(".conf-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qKey = btn.getAttribute("data-q");
          selectedConf[qKey] = btn.getAttribute("data-conf");
          btn.parentElement.querySelectorAll(".conf-btn").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
      document.querySelectorAll(".quiz-opt").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qKey = btn.getAttribute("data-q");
          selectedOpt[qKey] = Number(btn.getAttribute("data-idx"));
          document.querySelectorAll('.quiz-opt[data-q="' + qKey + '"]').forEach((b) => {
            const isSel = b === btn;
            b.classList.toggle("selected", isSel);
            b.setAttribute("aria-pressed", String(isSel));
          });
        });
      });
      document.querySelectorAll(".btn-check-quiz").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qKey = btn.getAttribute("data-check-q");
          const card = document.querySelector('[data-q-card="' + qKey + '"]');
          const statusEl = document.getElementById("st-" + qKey);
          const fb = document.getElementById("fb-" + qKey);
          if (!(qKey in selectedOpt)) { if (statusEl) statusEl.textContent = "Select an option first."; return; }
          const chosen = selectedOpt[qKey];
          const correct = Number(card.getAttribute("data-correct"));
          const conf = selectedConf[qKey] ? " (Confidence: " + selectedConf[qKey] + ")" : "";
          document.querySelectorAll('.quiz-opt[data-q="' + qKey + '"]').forEach((b) => {
            const idx = Number(b.getAttribute("data-idx"));
            b.classList.remove("correct", "wrong");
            if (idx === correct) b.classList.add("correct");
            else if (idx === chosen) b.classList.add("wrong");
          });
          if (statusEl) statusEl.textContent = (chosen === correct ? "✓ Correct!" : "Not quite — review below.") + conf;
          if (fb) fb.hidden = false;
        });
      });

      // Flashcards
      document.querySelectorAll(".flashcard-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const flipped = btn.classList.toggle("flipped");
          btn.setAttribute("aria-expanded", String(flipped));
          const back = btn.querySelector(".fc-back");
          if (back) back.hidden = !flipped;
        });
      });

      // 5-Min ADHD Sprint Mode
      const sprintOverlay = document.getElementById("sprint-overlay");
      const sprintBody = document.getElementById("sprint-body");
      const sprintProg = document.getElementById("sprint-prog");
      const sprintLabel = document.getElementById("sprint-step-label");
      const sprintNext = document.getElementById("btn-sprint-next");
      const sprintTimerEl = document.getElementById("sprint-timer");
      let sprintSteps = [];
      let sprintIdx = 0;
      let sprintCountdown = null;

      function buildSprintSteps() {
        const items = [];
        const firstEx = ir.modules.find((m) => m.visualExplainer)?.visualExplainer;
        if (firstEx) items.push({ kind: "explainer", data: firstEx });
        ir.modules.flatMap((m) => m.flashcards || []).slice(0, 3).forEach((fc) => items.push({ kind: "flashcard", data: fc }));
        ir.modules.flatMap((m) => m.quiz || []).slice(0, 2).forEach((q) => items.push({ kind: "quiz", data: q }));
        items.push({ kind: "done" });
        return items;
      }

      function renderSprintStep() {
        const st = sprintSteps[sprintIdx];
        const pct = Math.round(((sprintIdx + 1) / sprintSteps.length) * 100);
        sprintProg.style.width = pct + "%";
        sprintLabel.textContent = st.kind === "done" ? "Sprint Complete!" : "Step " + (sprintIdx + 1) + " of " + (sprintSteps.length - 1);
        sprintNext.textContent = sprintIdx >= sprintSteps.length - 2 ? (st.kind === "done" ? "Done" : "Finish Sprint →") : "Next step →";

        if (st.kind === "explainer") {
          const ex = st.data;
          sprintBody.innerHTML = '<span class="tag accent">Visual Warmup</span><h3 style="margin:0.4rem 0">' + ex.title + '</h3>' +
            ex.steps.map((s, i) => '<div class="tldr-box" style="margin:0.45rem 0"><span class="tldr-label">Step ' + (i + 1) + '</span><p>' + s.caption + '</p></div>').join("");
        } else if (st.kind === "flashcard") {
          sprintBody.innerHTML = '<span class="tag">Active Recall Flashcard</span><button type="button" class="flashcard-btn" style="margin-top:0.6rem" id="sp-fc"><span class="fc-label">Tap to reveal answer</span><span class="fc-front">' + st.data.front + '</span><span class="fc-back" hidden>' + st.data.back + '</span></button>';
          document.getElementById("sp-fc").addEventListener("click", (ev) => {
            const b = ev.currentTarget;
            const flipped = b.classList.toggle("flipped");
            b.querySelector(".fc-back").hidden = !flipped;
          });
        } else if (st.kind === "quiz") {
          const q = st.data;
          sprintBody.innerHTML = '<span class="tag accent">Quick Check</span><p class="quiz-q">' + q.question + '</p><div class="quiz-opts">' +
            q.options.map((o, i) => '<button type="button" class="quiz-opt sp-qopt" data-i="' + i + '"><span class="opt-letter">' + String.fromCharCode(65 + i) + '</span><span>' + o + '</span></button>').join("") +
            '</div><p class="quiz-feedback" id="sp-qfb" hidden>' + q.explanation + '</p>';
          sprintBody.querySelectorAll(".sp-qopt").forEach((b) => b.addEventListener("click", () => {
            const i = Number(b.getAttribute("data-i"));
            sprintBody.querySelectorAll(".sp-qopt").forEach((x) => {
              const xi = Number(x.getAttribute("data-i"));
              x.classList.toggle("correct", xi === q.correctIndex);
              if (xi === i && xi !== q.correctIndex) x.classList.add("wrong");
            });
            document.getElementById("sp-qfb").hidden = false;
          }));
        } else {
          let count = 1;
          try { count = Number(localStorage.getItem("cs_sprints_done") || "0") + 1; localStorage.setItem("cs_sprints_done", String(count)); } catch {}
          sprintBody.innerHTML = '<div style="text-align:center;padding:1rem 0"><div style="font-size:2rem">⚡</div><h3>Sprint Complete!</h3><p class="muted">You completed a focused active-recall sprint. Total sprints completed: <strong>' + count + '</strong>.</p></div>';
        }
      }

      function closeSprint() {
        sprintOverlay.classList.remove("open");
        if (sprintCountdown) { clearInterval(sprintCountdown); sprintCountdown = null; }
      }
      document.getElementById("btn-sprint").addEventListener("click", () => {
        sprintSteps = buildSprintSteps();
        sprintIdx = 0;
        let secs = 300;
        sprintTimerEl.textContent = "05:00";
        if (sprintCountdown) clearInterval(sprintCountdown);
        sprintCountdown = setInterval(() => {
          secs = Math.max(0, secs - 1);
          const m = String(Math.floor(secs / 60)).padStart(2, "0");
          const s = String(secs % 60).padStart(2, "0");
          sprintTimerEl.textContent = m + ":" + s;
        }, 1000);
        renderSprintStep();
        sprintOverlay.classList.add("open");
      });
      document.getElementById("btn-sprint-close").addEventListener("click", closeSprint);
      sprintNext.addEventListener("click", () => {
        if (sprintIdx >= sprintSteps.length - 1) { closeSprint(); return; }
        sprintIdx++;
        renderSprintStep();
      });

      document.getElementById("btn-export").addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(ir, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = ir.id + ".course.json";
        a.click();
      });
    })();
  </script>
</body>
</html>
`;
}

export function writeStaticBundle(course: CourseIR, outDir: string): {
  indexPath: string;
  irPath: string;
} {
  mkdirSync(outDir, { recursive: true });
  const indexPath = join(outDir, "index.html");
  const irPath = join(outDir, "course.json");
  writeFileSync(indexPath, renderCourseHtml(course), "utf8");
  writeFileSync(irPath, JSON.stringify(course, null, 2) + "\n", "utf8");
  return { indexPath, irPath };
}
