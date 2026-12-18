# Coursesmith

**Type any topic. Get a consistently polished, interactive, visual, ADHD-friendly course — every single time.**

Coursesmith is an open-source learning harness (CLI + web shell) that removes the prompting burden and guarantees output quality through a **strict JSON Course IR**, **hard validation gates**, a **resumable DAG orchestrator with budget caps**, **multi-model role routing** (Claude, Codex/OpenAI, Gemini, Grok), and a **deterministic static renderer**.

> **Why not just ask an LLM for a course?**
> Raw LLM prompts drift in layout, hallucinate broken video links, skew quiz answer keys (e.g., 60% "B"), fail mid-run without resuming, and dump walls of text. In Coursesmith, models **never write HTML or JS** — they fill a strict schema, pass code-enforced quality gates, and compile through a deterministic renderer.

---

## Open-Source Landscape & Inspirations

Before designing Coursesmith, we surveyed the strongest open-source AI course generators and interactive learning engines beyond [THU-MAIC/OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) and extracted the **single best capability** from each:

| Repository | License | Stack | Single Best Capability Borrowed |
|---|---|---|---|
| **[jtangen/classbuild](https://github.com/jtangen/classbuild)** | MIT | TypeScript | **Evidence-based learning science + confidence-calibrated practice quizzes** (per-chapter research dossiers, streaks, and shuffled quiz variants) |
| **[tobyilee/course-builder](https://github.com/tobyilee/course-builder)** | MIT | Python | **Slide-cue & pause-synced TTS narration** (`[slide N]`, `[pause:ms]`, per-slide `speaker_affect`) compiled into a self-contained offline HTML player using ADDIE + Bloom's Taxonomy |
| **[TIGER-AI-Lab/TheoremExplainAgent](https://github.com/TIGER-AI-Lab/TheoremExplainAgent)** | MIT | Python | **Multi-agent Manim animation pipeline** that plans, generates, renders, and visually verifies narrated mathematical/conceptual explainer scenes |
| **[LiaScript/LiaScript](https://github.com/LiaScript/LiaScript)** | BSD-3 | Elm | **Portable, offline-first interactive course format** with built-in TTS, inline quizzes, and deterministic multi-target export |
| **[course-code-framework/coursecode](https://github.com/course-code-framework/coursecode)** | MIT | JavaScript | **AI-CLI & MCP-native workflow + LMS export** (works natively with Claude Code, Codex, and MCP tools; visual lint/preview; SCORM 1.2/2004, cmi5, LTI 1.3) |
| **[Abelo9996/LearnOS](https://github.com/Abelo9996/LearnOS)** | MIT | JavaScript | **Portable JSON course interchange & "try first -> reveal worked answer" active recall** that runs locally without an API key |

---

## Architecture

```
 ┌─────────────────────────── coursesmith (CLI + Web Shell) ───────────────────────────┐
 │  cs new <topic>  ·  cs resume  ·  cs render <ir.json>  ·  cs validate  ·  cs doctor │
 └──────────────────────────────────────────┬──────────────────────────────────────────┘
                                            ▼
                 Resumable DAG Orchestrator + Budget Ledger (.cs/journal.json)
                        │                   │                    │
                        ▼                   ▼                    ▼
              Multi-Model Role Router   Gate Engine        Content-Addressed Store
             (Claude · Codex/OpenAI ·  (Schema · Quiz     (.cs/objects/<sha256>)
              Gemini · Grok · Mock)     Shuffle · Media
                                        Allowlist · ADHD)
                                            │
                                            ▼
                             Strict Course IR (course.json)
                                            │
                                            ▼
                     Deterministic Static Renderer (byte-identical)
              (ADHD TL;DR · Focus Mode · Mobile 390px · Tap-to-Unlock Audio ·
               Confidence-Calibrated Quizzes · Flashcards · Worked Exercises)
```

### Key Architectural Guarantees
1. **Strict Course IR (`schemas/course.schema.json`)**: Models produce structured JSON (Bloom-tagged modules, ADHD TL;DRs, `[slide N]` narration cues, Manim/video specs, confidence-calibrated quizzes, flashcards, worked exercises). Models never emit raw HTML/JS.
2. **Hard Validation Gates (`src/gates/engine.ts`)**:
   - Structural/schema validation
   - **Deterministic seeded quiz-option shuffler** + answer-index distribution gate (no option index > 40%)
   - Media/source URL allowlist gate (blocks unverified/malformed URLs)
   - ADHD & accessibility gate (enforces TL;DR length <= 280 chars, 2–4 scannable key points, alt text)
3. **Resumable Content-Addressed DAG + Budget Ledger (`src/pipeline/`)**: Every node hashes its inputs, caches artifacts under `.cs/objects/<sha256>`, records checkpoints in `.cs/journal.json`, retries transient errors, quarantines soft failures, and enforces a hard USD budget cap.
4. **Multi-Model Role Routing (`src/providers/`)**: Nodes request *roles* (`planner`, `researcher`, `author`, `visual_animator`, `critic`, `narrator_script`), never hardcoded vendors. Supports Anthropic Claude, OpenAI/Codex, Google Gemini, xAI Grok, any OpenAI-compatible endpoint, CLI wrappers, and a deterministic offline `mock` adapter.
5. **Deterministic Static Renderer (`src/renderer/static.ts`)**: The same Course IR always produces byte-identical HTML/CSS/JS with zero external runtime dependencies, mobile-safe 390px layout, iOS tap-to-unlock Web Speech/TTS narration synced to slide cues, Focus Mode, confidence-calibrated quizzes, flashcards, and portable JSON export.

---

## Quickstart

```bash
git clone https://github.com/samsepassi1/coursesmith.git
cd coursesmith
npm install
npm run typecheck
npm test

# Render the included "How Transformers Work" Course IR into a static bundle
npm run demo

# Generate a complete course offline using the deterministic mock provider
node dist/src/cli.js new "Distributed Consensus with Raft" --mock --out ./raft-course

# Validate any Course IR against all hard gates
node dist/src/cli.js validate examples/sample-course.json

# Check configured providers and local CLI tools
node dist/src/cli.js doctor
```

---

## Repository Structure

```
coursesmith/
├── schemas/course.schema.json         # Strict Course IR v1 JSON Schema
├── packs/core-general/                # Default pedagogy pack (ADDIE + Bloom + ADHD)
├── examples/sample-course.json        # Valid Course IR fixture ("How Transformers Work")
├── src/
│   ├── cli.ts                         # CLI: new, resume, render, validate, doctor
│   ├── ir/types.ts                    # Course IR TypeScript interfaces
│   ├── providers/                     # Multi-model role router & adapters (Claude/Codex/Gemini/Grok/Mock)
│   ├── gates/                         # Schema, quiz balance/shuffle, URL allowlist, ADHD/a11y gates
│   ├── pipeline/                      # Content-addressed store, budget ledger, resumable DAG
│   ├── renderer/static.ts             # Byte-identical static HTML/CSS/JS bundle renderer
│   └── web/app.ts                     # Thin topic-input web launcher shell
└── test/coursesmith.test.ts           # Unit & determinism test suite (node:test)
```

---

## Roadmap
- [x] **v0.1 Foundation**: Course IR v1 schema, resumable DAG + budget ledger, multi-model role router, hard validation gates, deterministic ADHD-first static renderer, CLI skeleton, unit tests.
- [ ] **v0.2 Rich Media & Narration**: Pre-rendered TTS MP3 pipeline (`edge-tts` / OpenAI TTS) with `[slide N]` audio sync, live YouTube oEmbed verifier, Manim animation runner + visual verification loop.
- [ ] **v0.3 Exporters & MCP**: SCORM 1.2/2004, cmi5, and LiaScript Markdown exporters; `coursesmith mcp` server for Claude Code and Codex.
- [ ] **v0.4 Community Packs & Golden Evals**: Git-based pack registry, 20-topic golden evaluation suite with recorded cassettes, and opt-in course corpus.

## License
Apache-2.0 — see [LICENSE](LICENSE).
