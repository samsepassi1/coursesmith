import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GET as healthGet } from "../../api/health.js";
import { GET as sampleGet } from "../../api/sample.js";
import { POST as generatePost } from "../../api/generate.js";

const port = Number(process.env.PORT ?? 4173);
const publicIndex = join(process.cwd(), "public", "index.html");

const server = createServer(async (req, res) => {
  try {
    const url = req.url ?? "/";
    if (req.method === "GET" && (url === "/" || url === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(readFileSync(publicIndex, "utf8"));
      return;
    }
    if (req.method === "GET" && url === "/api/health") {
      const out = await healthGet();
      res.writeHead(out.status, { "Content-Type": "application/json" });
      res.end(await out.text());
      return;
    }
    if (req.method === "GET" && url === "/api/sample") {
      const out = await sampleGet();
      res.writeHead(out.status, { "Content-Type": "application/json" });
      res.end(await out.text());
      return;
    }
    if (req.method === "POST" && url === "/api/generate") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const bodyStr = Buffer.concat(chunks).toString("utf8");
      const webReq = new Request(`http://localhost:${port}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyStr,
      });
      const out = await generatePost(webReq);
      res.writeHead(out.status, { "Content-Type": "application/json" });
      res.end(await out.text());
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Internal error" }));
  }
});

server.listen(port, () => {
  console.log(`Coursesmith web app listening on http://localhost:${port}`);
});
