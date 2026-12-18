# Contributing to Coursesmith

Coursesmith is open source under the Apache-2.0 license. Defensibility and quality come from community pedagogy packs, golden evaluation topics, and deterministic quality gates.

## Ways to Contribute
1. **Pedagogy Packs (`packs/<org>-<name>/`)**: Define ADDIE/Bloom templates, prompt files, ADHD defaults, and model role routing without touching core code.
2. **Provider Adapters (`src/providers/`)**: Add API, OpenAI-compatible, or local CLI adapters (Claude Code, Codex, Gemini, Grok, Ollama).
3. **Validation Gates (`src/gates/`)**: Add deterministic checks (oEmbed verification, KaTeX lint, SCORM manifest validation, mobile viewport overflow).
4. **Renderers & Exporters (`src/renderer/`)**: Add SCORM 2004, cmi5, LiaScript Markdown, or Manim animation scene exporters.

## Local Verification Checklist
Before opening a pull request, run:
```bash
npm install
npm run typecheck
npm test
npm run demo
```
Every PR must keep `tsc --noEmit` clean, pass all unit tests, and preserve byte-identical deterministic rendering from the same Course IR.
