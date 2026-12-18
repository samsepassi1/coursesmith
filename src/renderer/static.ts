import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CourseIR } from "../ir/types.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Deterministically renders a validated Course IR into a self-contained HTML string.
 * Same Course IR always produces byte-identical output.
 * Features: Light / Soft / Dark theme switcher, 2-column desktop sidebar + 760px reading column,
 * mobile 390px slide-out drawer, ADHD-first TL;DR + key-point chips, Focus Mode,
 * iOS tap-to-unlock slide-synced TTS narration, confidence-calibrated quizzes with Check Answer,
 * interactive flip flashcards with counter, worked-answer exercises, and portable JSON export.
 */
export function renderCourseHtml(course: CourseIR): string {
  const safeJson = JSON.stringify(course).replace(/</g, "\\u003c");
  const totalLessons = course.modules.reduce((acc, m) => acc + m.lessons.length, 0);
  const totalQuizzes = course.modules.reduce((acc, m) => acc + m.quiz.length, 0);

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

      const lessonsHtml = mod.lessons
        .map((lesson) => {
          const lessonPoints = lesson.keyPoints
            .map((kp) => `<li class="kp-chip">${escapeHtml(kp)}</li>`)
            .join("");

          const mediaHtml = (lesson.media ?? [])
            .map((m) => {
              if (m.kind === "youtube" && m.url) {
                return `<div class="media-card"><span class="tag">Video</span><div class="media-body"><a href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.title)}</a></div></div>`;
              }
              if (m.kind === "manim-spec") {
                return `<div class="media-card"><span class="tag">Animation</span><div class="media-body"><strong>${escapeHtml(m.title)}</strong><p class="muted">${escapeHtml(m.sceneSpec ?? "")}</p></div></div>`;
              }
              return `<div class="media-card"><span class="tag">${escapeHtml(m.kind)}</span><div class="media-body">${escapeHtml(m.title)}</div></div>`;
            })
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
            ${mediaHtml}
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
            <span class="tag subtle">Bloom: ${escapeHtml(mod.bloomLevel)}</span>
          </div>
          <h2>${escapeHtml(mod.title)}</h2>
          <div class="tldr-box"><span class="tldr-label">TL;DR</span><p>${escapeHtml(mod.tldr)}</p></div>
          <ul class="kp-list">${keyPointsHtml}</ul>
          ${sourcesHtml}
        </div>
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
  <style>
    :root, [data-theme="light"] {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-subtle: #f1f5f9;
      --fg: #0f172a;
      --muted: #475569;
      --accent: #2563eb;
      --accent-hover: #1d4ed8;
      --accent-soft: #eff6ff;
      --border: #e2e8f0;
      --shadow: 0 1px 2px rgba(15,23,42,0.04), 0 8px 24px -16px rgba(15,23,42,0.12);
      --ok-bg: #ecfdf5;
      --ok-border: #10b981;
      --ok-fg: #065f46;
      --err-bg: #fef2f2;
      --err-border: #ef4444;
      --err-fg: #991b1b;
    }
    [data-theme="soft"] {
      --bg: #f6f2ea;
      --surface: #fffdf9;
      --surface-subtle: #efe8dc;
      --fg: #1f1d1a;
      --muted: #5c5549;
      --accent: #2563eb;
      --accent-hover: #1d4ed8;
      --accent-soft: #eef3ff;
      --border: #e4dccb;
      --shadow: 0 1px 2px rgba(31,29,26,0.04), 0 8px 24px -16px rgba(31,29,26,0.10);
    }
    [data-theme="dark"] {
      --bg: #0b1120;
      --surface: #111827;
      --surface-subtle: #1e293b;
      --fg: #f8fafc;
      --muted: #94a3b8;
      --accent: #60a5fa;
      --accent-hover: #3b82f6;
      --accent-soft: rgba(59,130,246,0.14);
      --border: #1f2937;
      --shadow: 0 1px 2px rgba(0,0,0,0.35);
      --ok-bg: rgba(16,185,129,0.15);
      --ok-border: #10b981;
      --ok-fg: #6ee7b7;
      --err-bg: rgba(239,68,68,0.15);
      --err-border: #ef4444;
      --err-fg: #fca5a5;
    }
    * { box-sizing: border-box; }
    html, body { max-width: 100%; overflow-x: hidden; margin: 0; padding: 0; }
    body {
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--fg);
      line-height: 1.65;
      overflow-wrap: anywhere;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 0.65rem 1rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
    }
    .topbar-left { display: flex; align-items: center; gap: 0.5rem; min-width: 0; flex: 1; }
    .brand { font-weight: 700; font-size: 0.95rem; letter-spacing: -0.015em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .controls { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
    .btn, .pill-btn, .btn-ghost {
      cursor: pointer;
      font-family: inherit;
      font-weight: 600;
      font-size: 0.84rem;
      border-radius: 0.6rem;
      min-height: 36px;
      padding: 0.4rem 0.75rem;
      transition: background 0.15s, border-color 0.15s, color 0.15s;
      max-width: 100%;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .btn { border: 1px solid var(--border); background: var(--surface); color: var(--fg); }
    .btn:hover { border-color: var(--accent); color: var(--accent); }
    .btn.primary { background: var(--accent); color: #fff; border-color: var(--accent); }
    .btn.primary:hover { background: var(--accent-hover); color: #fff; }
    .btn-ghost { border: 1px solid transparent; background: var(--surface-subtle); color: var(--muted); }
    .btn-ghost.done { background: var(--ok-bg); color: var(--ok-fg); border-color: var(--ok-border); }
    .theme-seg { display: inline-flex; background: var(--surface-subtle); padding: 2px; border-radius: 0.6rem; border: 1px solid var(--border); }
    .theme-seg button { border: 0; background: transparent; color: var(--muted); padding: 0.25rem 0.55rem; font-size: 0.76rem; font-weight: 600; border-radius: 0.45rem; cursor: pointer; min-height: 30px; }
    .theme-seg button.active { background: var(--surface); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
    .menu-toggle { display: none; }

    .layout {
      max-width: 1120px;
      margin: 0 auto;
      padding: 1.25rem 1rem 3rem;
      display: grid;
      grid-template-columns: 260px minmax(0, 760px);
      gap: 1.5rem;
      align-items: start;
      justify-content: center;
    }
    .sidebar {
      position: sticky;
      top: 4.5rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.9rem;
      padding: 1rem;
      box-shadow: var(--shadow);
    }
    .progress-wrap { margin-bottom: 1rem; }
    .progress-head { display: flex; justify-content: space-between; font-size: 0.8rem; font-weight: 600; color: var(--muted); margin-bottom: 0.35rem; }
    .progress-track { height: 7px; border-radius: 999px; background: var(--surface-subtle); overflow: hidden; }
    .progress-fill { height: 100%; width: 0%; background: var(--accent); border-radius: 999px; transition: width 0.25s ease; }
    .nav-list { display: grid; gap: 0.35rem; }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.48rem 0.55rem;
      border-radius: 0.6rem;
      text-decoration: none;
      color: var(--fg);
      font-size: 0.86rem;
      font-weight: 500;
    }
    .nav-item:hover { background: var(--surface-subtle); }
    .nav-check {
      width: 22px;
      height: 22px;
      flex: 0 0 22px;
      border-radius: 999px;
      background: var(--surface-subtle);
      color: var(--muted);
      font-size: 0.74rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .nav-check.done { background: var(--ok-bg); color: var(--ok-fg); border: 1px solid var(--ok-border); }

    .content { min-width: 0; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.95rem;
      padding: 1.35rem;
      margin-bottom: 1rem;
      box-shadow: var(--shadow);
    }
    .hero h1 { font-size: 1.65rem; line-height: 1.22; letter-spacing: -0.025em; margin: 0 0 0.45rem 0; }
    .hero-meta { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.85rem; }
    .card-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.5rem; }
    h2 { font-size: 1.28rem; letter-spacing: -0.02em; margin: 0 0 0.6rem 0; line-height: 1.3; }
    h3 { font-size: 1.12rem; letter-spacing: -0.015em; margin: 0 0 0.6rem 0; line-height: 1.35; }
    h4 { font-size: 0.98rem; margin: 0; }
    .section-title { font-size: 0.92rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); margin: 1.25rem 0 0.65rem 0.2rem; }
    .tag { display: inline-flex; align-items: center; font-size: 0.74rem; font-weight: 700; padding: 0.2rem 0.55rem; border-radius: 999px; background: var(--surface-subtle); color: var(--fg); }
    .tag.accent { background: var(--accent-soft); color: var(--accent); }
    .tag.subtle { color: var(--muted); }
    .muted { color: var(--muted); font-size: 0.9rem; margin: 0; }

    .tldr-box {
      background: var(--accent-soft);
      border-left: 3px solid var(--accent);
      border-radius: 0.55rem;
      padding: 0.75rem 0.95rem;
      margin: 0.75rem 0;
    }
    .tldr-label { display: inline-block; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); margin-bottom: 0.2rem; }
    .tldr-box p { margin: 0; font-weight: 500; }

    .kp-list { list-style: none; padding: 0; margin: 0.75rem 0; display: grid; gap: 0.45rem; }
    .kp-chip {
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: 0.6rem;
      padding: 0.5rem 0.75rem;
      font-size: 0.92rem;
      font-weight: 500;
    }
    .disclosure {
      border: 1px solid var(--border);
      border-radius: 0.65rem;
      padding: 0.6rem 0.85rem;
      margin-top: 0.75rem;
      background: var(--surface);
    }
    .disclosure summary { cursor: pointer; font-weight: 600; font-size: 0.92rem; color: var(--accent); }
    .disclosure p { margin: 0.65rem 0 0 0; }

    .subcard {
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 0.9rem;
      margin-top: 0.85rem;
    }
    .subcard-head { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.45rem; }
    .media-card {
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      background: var(--surface-subtle);
      border: 1px solid var(--border);
      border-radius: 0.75rem;
      padding: 0.75rem 0.9rem;
      margin-top: 0.75rem;
    }
    .media-body { min-width: 0; flex: 1; }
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
    .quiz-opt {
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      text-align: left;
      width: 100%;
      padding: 0.7rem 0.85rem;
      border-radius: 0.7rem;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--fg);
      font-family: inherit;
      font-size: 0.94rem;
      cursor: pointer;
    }
    .opt-letter {
      width: 24px;
      height: 24px;
      flex: 0 0 24px;
      border-radius: 999px;
      background: var(--surface-subtle);
      color: var(--muted);
      font-size: 0.78rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .quiz-opt.selected { border-color: var(--accent); background: var(--accent-soft); }
    .quiz-opt.selected .opt-letter { background: var(--accent); color: #fff; }
    .quiz-opt.correct { background: var(--ok-bg); border-color: var(--ok-border); }
    .quiz-opt.wrong { background: var(--err-bg); border-color: var(--err-border); }
    .quiz-actions { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-top: 0.85rem; }
    .quiz-status { font-weight: 700; font-size: 0.9rem; }
    .quiz-feedback { margin: 0.75rem 0 0; padding: 0.7rem 0.85rem; border-radius: 0.6rem; background: var(--surface-subtle); font-size: 0.92rem; }

    .flashcards-grid { display: grid; gap: 0.65rem; }
    .flashcard-btn {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 0.4rem;
      width: 100%;
      text-align: left;
      padding: 1rem;
      border-radius: 0.85rem;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--fg);
      cursor: pointer;
      box-shadow: var(--shadow);
      font-family: inherit;
    }
    .flashcard-btn.flipped { background: var(--accent-soft); border-color: var(--accent); }
    .fc-label { font-size: 0.72rem; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .fc-front { font-weight: 700; font-size: 1rem; }
    .fc-back { font-size: 0.95rem; color: var(--fg); }

    .sources-row { margin-top: 0.75rem; font-size: 0.84rem; color: var(--muted); }
    .sources-label { font-weight: 700; margin-right: 0.35rem; }
    a { color: var(--accent); word-break: break-word; }

    .focus-nav {
      display: none;
      justify-content: space-between;
      align-items: center;
      gap: 0.5rem;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 0.85rem;
      padding: 0.75rem 1rem;
      margin-bottom: 1rem;
      box-shadow: var(--shadow);
    }
    body.focus-mode .sidebar,
    body.focus-mode .hero,
    body.focus-mode .module-head,
    body.focus-mode .section-title,
    body.focus-mode .flashcards-section { display: none; }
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
      <button type="button" class="btn menu-toggle" id="btn-menu">Modules</button>
      <div class="brand">${escapeHtml(course.title)}</div>
    </div>
    <div class="controls">
      <div class="theme-seg" role="group" aria-label="Theme">
        <button type="button" data-set-theme="light" class="active">Light</button>
        <button type="button" data-set-theme="soft">Soft</button>
        <button type="button" data-set-theme="dark">Dark</button>
      </div>
      <button type="button" class="btn" id="btn-audio-unlock">Enable Sound</button>
      <button type="button" class="btn" id="btn-focus">Focus Mode</button>
      <button type="button" class="btn" id="btn-export">Export IR</button>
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
        </div>
      </section>

      <div class="focus-nav">
        <button type="button" class="btn" id="focus-prev">← Back</button>
        <span id="focus-counter" class="muted">1 / 1</span>
        <button type="button" class="btn primary" id="focus-next">Next →</button>
      </div>

      ${modulesHtml}
    </main>
  </div>

  <script id="course-ir" type="application/json">${safeJson}</script>
  <script>
    (function () {
      const ir = JSON.parse(document.getElementById("course-ir").textContent);

      // Theme switcher
      function applyTheme(t) {
        document.documentElement.setAttribute("data-theme", t);
        try { localStorage.setItem("cs_theme", t); } catch {}
        document.querySelectorAll("[data-set-theme]").forEach((b) => {
          b.classList.toggle("active", b.getAttribute("data-set-theme") === t);
        });
      }
      try {
        const savedTheme = localStorage.getItem("cs_theme");
        if (savedTheme === "light" || savedTheme === "soft" || savedTheme === "dark") applyTheme(savedTheme);
      } catch {}
      document.querySelectorAll("[data-set-theme]").forEach((btn) => {
        btn.addEventListener("click", () => applyTheme(btn.getAttribute("data-set-theme")));
      });

      // Mobile sidebar toggle
      const sidebar = document.getElementById("sidebar");
      document.getElementById("btn-menu").addEventListener("click", () => sidebar.classList.toggle("open"));

      // Completion progress tracking
      const completed = new Set();
      function updateProgress() {
        const total = document.querySelectorAll("[data-complete-lesson]").length || 1;
        const pct = Math.round((completed.size / total) * 100);
        document.getElementById("progress-pct").textContent = pct + "%";
        document.getElementById("progress-fill").style.width = pct + "%";
        ir.modules.forEach((m) => {
          const allDone = m.lessons.every((l) => completed.has(l.id));
          const badge = document.querySelector('[data-mod-check="' + m.id + '"]');
          if (badge) {
            badge.classList.toggle("done", allDone);
            if (allDone) badge.textContent = "✓";
          }
        });
      }
      document.querySelectorAll("[data-complete-lesson]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-complete-lesson");
          if (completed.has(id)) {
            completed.delete(id);
            btn.classList.remove("done");
            btn.textContent = "Mark complete";
          } else {
            completed.add(id);
            btn.classList.add("done");
            btn.textContent = "✓ Completed";
          }
          updateProgress();
        });
      });

      // Audio unlock + narration cues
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
          const lessonId = btn.getAttribute("data-speak-lesson");
          const cueEls = Array.from(document.querySelectorAll('[data-cue-lesson="' + lessonId + '"]'));
          cueEls.forEach((el, i) => el.classList.toggle("active-cue", i === 0));
          btn.textContent = "Playing Narration";
          const cues = ir.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)?.narration?.cues || [];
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
          } catch {
            btn.textContent = "Play Narration";
          }
        });
      });

      // Focus Mode
      const focusItems = Array.from(document.querySelectorAll('[data-focus-item="true"]'));
      let focusIdx = 0;
      function updateFocus() {
        focusItems.forEach((el, i) => el.classList.toggle("focus-active", i === focusIdx));
        document.getElementById("focus-counter").textContent = (focusIdx + 1) + " / " + Math.max(focusItems.length, 1);
      }
      document.getElementById("btn-focus").addEventListener("click", () => {
        document.body.classList.toggle("focus-mode");
        updateFocus();
      });
      document.getElementById("focus-prev").addEventListener("click", () => {
        focusIdx = Math.max(0, focusIdx - 1); updateFocus();
      });
      document.getElementById("focus-next").addEventListener("click", () => {
        focusIdx = Math.min(focusItems.length - 1, focusIdx + 1); updateFocus();
      });

      // Quiz confidence + option selection + Check Answer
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
          if (!(qKey in selectedOpt)) {
            if (statusEl) statusEl.textContent = "Select an option first.";
            return;
          }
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

      // Export IR JSON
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
