import { createDefaultAdapters } from "../src/providers/adapters.js";
import { ModelRoleRouter } from "../src/providers/router.js";

export async function GET(): Promise<Response> {
  const router = new ModelRoleRouter(createDefaultAdapters());
  const checks = await router.doctor();
  const liveReady = checks.some((c) => c.available && c.mode === "api");

  return Response.json({
    ok: true,
    service: "coursesmith",
    version: "0.1.0",
    liveReady,
    providers: checks.map((c) => ({
      provider: c.provider,
      available: c.available,
      mode: c.mode,
    })),
  });
}
