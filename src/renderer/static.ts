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
 * Includes: ADHD-first TL;DR + Key Points, Focus Mode, Mobile 390px layout,
 * iOS tap-to-unlock slide-synced TTS narration, confidence-calibrated quizzes
 * with explicit Check Answer flow, interactive flashcards, worked-answer reveal,
 * and portable JSON export.
 */
export function renderCourseHtml(course: CourseIR): string {
  const safeJson = JSON.stringify(course).replace(/</g, "\\u003c");
  const modulesHtml = course.modules
    .map((mod, mIdx) => {
      const keyPointsHtml = mod.keyPoints
        .map((kp) => `<li><strong>${escapeHtml(kp)}</strong></li>`)
        .join("");

      const sourcesHtml = (mod.researchSources ?? []).length
        ? `<div class="sources-box"><strong>Sources:</strong> ${mod.researchSources!
            .map(
              (s) =>
                `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.title)}</a>`
            )
            .join(" · ")}</div>`
        : "";

      const lessonsHtml = mod.lessons
        .map((lesson) => {
          const lessonPoints = lesson.keyPoints
            .map((kp) => `<li>${escapeHtml(kp)}</li>`)
            .join("");

          const mediaHtml = (lesson.media ?? [])
            .map((m) => {
              if (m.kind === "youtube" && m.url) {
                return `<div class="media-card"><span class="badge">Video</span> <a href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.title)}</a></div>`;
              }
              if (m.kind === "manim-spec") {
                return `<div class="media-card"><span class="badge">Manim Scene Spec</span> <strong>${escapeHtml(m.title)}</strong><p class="muted">${escapeHtml(m.sceneSpec ?? "")}</p></div>`;
              }
              return `<div class="media-card"><span class="badge">${escapeHtml(m.kind)}</span> ${escapeHtml(m.title)}</div>`;
            })
            .join("");

          const cuesHtml = lesson.narration.cues
            .map(
              (c, cIdx) =>
                `<li class="cue-item" data-cue-lesson="${escapeHtml(lesson.id)}" data-cue-idx="${cIdx}" data-slide="${c.slide}" data-pause="${c.pauseMs ?? 300}"><span class="slide-tag">Slide ${c.slide}</span> ${escapeHtml(c.text)}</li>`
            )
            .join("");

          const exerciseHtml = lesson.exercise
            ? `<div class="exercise-box">
                <h4>Active Recall Exercise</h4>
                <p>${escapeHtml(lesson.exercise.prompt)}</p>
                <details class="exercise-hint"><summary>Hint</summary><p>${escapeHtml(lesson.exercise.hint)}</p></details>
                <details class="exercise-answer"><summary>Reveal Worked Answer</summary><p>${escapeHtml(lesson.exercise.workedAnswer)}</p></details>
              </div>`
            : "";

          return `<article class="lesson-card" data-focus-item="true">
            <h3>${escapeHtml(lesson.title)}</h3>
            <div class="tldr-box"><strong>TL;DR:</strong> ${escapeHtml(lesson.tldr)}</div>
            <ul class="key-points">${lessonPoints}</ul>
            <details class="deep-dive"><summary>Show full explanation</summary><p class="lesson-body">${escapeHtml(lesson.body)}</p></details>
            ${mediaHtml}
            <div class="narration-box">
              <div class="narration-header">
                <span>Slide-Synced Narration (${lesson.narration.cues.length} cues)</span>
                <button type="button" class="btn-audio" data-speak-lesson="${escapeHtml(lesson.id)}">Play Narration</button>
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
                `<button type="button" class="quiz-opt" data-q="${qKey}" data-idx="${oIdx}" aria-pressed="false">${String.fromCharCode(65 + oIdx)}. ${escapeHtml(opt)}</button>`
            )
            .join("");
          return `<div class="quiz-card" data-focus-item="true" data-q-card="${qKey}" data-correct="${q.correctIndex}">
            <div class="quiz-meta"><span class="badge">Bloom: ${escapeHtml(q.bloomLevel)}</span></div>
            <p class="quiz-q">${escapeHtml(q.question)}</p>
            <div class="confidence-row" role="group" aria-label="Confidence calibration">
              <span>Confidence:</span>
              <button type="button" class="conf-btn" data-q="${qKey}" data-conf="low">Low</button>
              <button type="button" class="conf-btn" data-q="${qKey}" data-conf="med">Medium</button>
              <button type="button" class="conf-btn" data-q="${qKey}" data-conf="high">High</button>
            </div>
            <div class="quiz-opts">${opts}</div>
            <div class="quiz-actions">
              <button type="button" class="primary btn-check-quiz" data-check-q="${qKey}">Check Answer</button>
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
              <span class="fc-label">Flashcard · Tap to flip</span>
              <span class="fc-front">${escapeHtml(fc.front)}</span>
              <span class="fc-back" hidden>${escapeHtml(fc.back)}</span>
            </button>`
        )
        .join("");

      return `<section class="module" id="${escapeHtml(mod.id)}">
        <div class="module-head">
          <span class="badge">Bloom: ${escapeHtml(mod.bloomLevel)}</span>
          <h2>${escapeHtml(mod.title)}</h2>
          <p class="tldr-box"><strong>TL;DR:</strong> ${escapeHtml(mod.tldr)}</p>
          <ul class="key-points">${keyPointsHtml}</ul>
          ${sourcesHtml}
        </div>
        ${lessonsHtml}
        <div class="quiz-section"><h3>Confidence-Calibrated Quiz</h3>${quizHtml}</div>
        <div class="flashcards-section"><h3>Flashcards</h3><div class="flashcards-grid">${cardsHtml}</div></div>
      </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(course.title)} — Coursesmith</title>
  <style>
    :root { --bg:#f8fafc; --card:#ffffff; --fg:#0f172a; --muted:#475569; --accent:#2563eb; --border:#e2e8f0; }
    * { box-sizing: border-box; }
    html, body { max-width:100%; overflow-x:hidden; }
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:var(--bg); color:var(--fg); line-height:1.6; overflow-wrap:anywhere; }
    header { position:sticky; top:0; z-index:10; background:var(--card); border-bottom:1px solid var(--border); padding:0.75rem 1rem; display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center; justify-content:space-between; }
    .brand { font-weight:700; font-size:0.95rem; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .controls { display:flex; gap:0.45rem; flex-wrap:wrap; }
    button { cursor:pointer; border:1px solid var(--border); background:var(--card); color:var(--fg); padding:0.45rem 0.75rem; border-radius:0.5rem; font-size:0.88rem; max-width:100%; }
    button.primary { background:var(--accent); color:#fff; border-color:var(--accent); }
    main { max-width:860px; margin:0 auto; padding:1rem; }
    .hero, .module, .lesson-card, .quiz-card { background:var(--card); border:1px solid var(--border); border-radius:0.75rem; padding:1rem; margin-bottom:1rem; }
    .tldr-box { background:#eff6ff; border-left:4px solid var(--accent); padding:0.65rem 0.85rem; border-radius:0.35rem; margin:0.65rem 0; }
    .badge { display:inline-block; font-size:0.75rem; font-weight:600; background:#e2e8f0; padding:0.15rem 0.5rem; border-radius:999px; }
    .media-card, .narration-box, .exercise-box, .sources-box { background:#f8fafc; border:1px solid var(--border); border-radius:0.5rem; padding:0.75rem; margin-top:0.75rem; }
    .narration-header { display:flex; justify-content:space-between; align-items:center; gap:0.5rem; flex-wrap:wrap; }
    .cue-item { padding:0.25rem 0.4rem; border-radius:0.35rem; }
    .cue-item.active-cue { background:#dbeafe; font-weight:600; }
    .slide-tag { font-weight:700; color:var(--accent); margin-right:0.35rem; }
    .quiz-opts { display:grid; gap:0.5rem; margin-top:0.5rem; }
    .quiz-opt { text-align:left; width:100%; white-space:normal; }
    .quiz-opt.selected { border-color:var(--accent); background:#eff6ff; font-weight:600; }
    .quiz-opt.correct { background:#dcfce7; border-color:#16a34a; }
    .quiz-opt.wrong { background:#fee2e2; border-color:#dc2626; }
    .quiz-actions { display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-top:0.75rem; }
    .quiz-status { font-weight:600; font-size:0.9rem; }
    .confidence-row { display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; margin:0.5rem 0; font-size:0.85rem; }
    .conf-btn.active { background:var(--accent); color:#fff; border-color:var(--accent); }
    .flashcards-grid { display:grid; gap:0.65rem; }
    .flashcard-btn { display:flex; flex-direction:column; align-items:flex-start; gap:0.35rem; width:100%; text-align:left; padding:0.85rem; background:#f8fafc; white-space:normal; }
    .flashcard-btn.flipped { background:#eff6ff; border-color:var(--accent); }
    .fc-label { font-size:0.75rem; color:var(--muted); text-transform:uppercase; letter-spacing:0.04em; }
    .fc-front { font-weight:700; }
    .fc-back { color:var(--fg); }
    body.focus-mode .module-head, body.focus-mode .quiz-section h3, body.focus-mode .flashcards-section { display:none; }
    body.focus-mode [data-focus-item="true"] { display:none; }
    body.focus-mode [data-focus-item="true"].focus-active { display:block; font-size:1.05rem; }
    .focus-nav { display:none; justify-content:space-between; align-items:center; margin:1rem 0; gap:0.5rem; }
    body.focus-mode .focus-nav { display:flex; }
    .muted { color:var(--muted); font-size:0.9rem; }
    a { color:var(--accent); word-break:break-word; }
  </style>
</head>
<body>
  <header>
    <div class="brand">${escapeHtml(course.title)}</div>
    <div class="controls">
      <button type="button" id="btn-audio-unlock">Enable Sound</button>
      <button type="button" id="btn-focus">Focus Mode</button>
      <button type="button" id="btn-export">Export IR JSON</button>
    </div>
  </header>
  <main>
    <section class="hero">
      <h1>${escapeHtml(course.title)}</h1>
      <p class="muted">${escapeHtml(course.subtitle)}</p>
      <p class="muted">Pack: ${escapeHtml(course.packId)} · Estimated: ${course.estimatedMinutes ?? 20} min · Modules: ${course.modules.length}</p>
    </section>
    <div class="focus-nav">
      <button type="button" id="focus-prev">Back</button>
      <span id="focus-counter">1 / 1</span>
      <button type="button" id="focus-next" class="primary">Next</button>
    </div>
    ${modulesHtml}
  </main>
  <script id="course-ir" type="application/json">${safeJson}</script>
  <script>
    (function () {
      const ir = JSON.parse(document.getElementById("course-ir").textContent);
      let audioUnlocked = localStorage.getItem("cs_audio") === "on";
      const unlockBtn = document.getElementById("btn-audio-unlock");
      function syncAudioLabel() { unlockBtn.textContent = audioUnlocked ? "Sound: On" : "Enable Sound"; }
      syncAudioLabel();
      unlockBtn.addEventListener("click", () => {
        audioUnlocked = !audioUnlocked;
        localStorage.setItem("cs_audio", audioUnlocked ? "on" : "off");
        syncAudioLabel();
      });

      document.querySelectorAll("[data-speak-lesson]").forEach((btn) => {
        btn.addEventListener("click", () => {
          audioUnlocked = true;
          localStorage.setItem("cs_audio", "on");
          syncAudioLabel();
          const lessonId = btn.getAttribute("data-speak-lesson");
          const cueEls = Array.from(document.querySelectorAll('[data-cue-lesson="' + lessonId + '"]'));
          cueEls.forEach((el, i) => el.classList.toggle("active-cue", i === 0));
          btn.textContent = "Playing Narration";
          const cues = ir.modules.flatMap((m) => m.lessons).find((l) => l.id === lessonId)?.narration?.cues || [];
          if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined" || !cues.length) {
            return;
          }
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
          if (statusEl) statusEl.textContent = (chosen === correct ? "Correct!" : "Not quite.") + conf;
          if (fb) fb.hidden = false;
        });
      });

      document.querySelectorAll(".flashcard-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const flipped = btn.classList.toggle("flipped");
          btn.setAttribute("aria-expanded", String(flipped));
          const back = btn.querySelector(".fc-back");
          if (back) back.hidden = !flipped;
        });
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
