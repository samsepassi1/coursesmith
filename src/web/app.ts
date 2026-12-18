/**
 * Thin web launcher page allowing a user to enter any topic, pick a pedagogy pack,
 * and preview generated Course IR bundles locally.
 */
export function renderWebLauncherHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Coursesmith — Topic to Interactive Course</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; color: #0f172a; background: #f8fafc; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 0.75rem; padding: 1.5rem; }
    label { display: block; font-weight: 600; margin-top: 1rem; }
    input, select { width: 100%; padding: 0.65rem; border: 1px solid #cbd5e1; border-radius: 0.5rem; margin-top: 0.35rem; font-size: 1rem; }
    pre { background: #0f172a; color: #e2e8f0; padding: 1rem; border-radius: 0.5rem; overflow-x: auto; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Coursesmith</h1>
    <p>Type any topic to generate a consistent, ADHD-friendly interactive course.</p>
    <label for="topic">Topic</label>
    <input id="topic" placeholder="e.g. How Transformers Work" value="How Transformers Work" />
    <label for="pack">Pedagogy Pack</label>
    <select id="pack"><option value="core/general">core/general (ADDIE + Bloom + ADHD-First)</option></select>
    <label>CLI Command</label>
    <pre id="cmd">coursesmith new "How Transformers Work" --pack core/general</pre>
  </div>
  <script>
    const topic = document.getElementById("topic");
    const pack = document.getElementById("pack");
    const cmd = document.getElementById("cmd");
    function update() {
      const safe = (topic.value || "Your Topic").replace(/"/g, '\\"');
      cmd.textContent = 'coursesmith new "' + safe + '" --pack ' + pack.value;
    }
    topic.addEventListener("input", update);
    pack.addEventListener("change", update);
  </script>
</body>
</html>
`;
}
