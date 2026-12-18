import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CourseIR } from "../src/ir/types.js";
import { renderCourseHtml } from "../src/renderer/static.js";

export async function GET(): Promise<Response> {
  const file = join(process.cwd(), "examples", "sample-course.json");
  const course = JSON.parse(readFileSync(file, "utf8")) as CourseIR;
  const html = renderCourseHtml(course);
  return Response.json({
    course,
    html,
    meta: {
      source: "sample",
      gatesPassed: true,
      costUsd: 0,
      durationMs: 0,
    },
  });
}
