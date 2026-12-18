import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

export type NodeStatus =
  | "pending"
  | "running"
  | "ok"
  | "quarantined"
  | "failed";

export interface JournalEntry {
  nodeId: string;
  cacheKey: string;
  status: NodeStatus;
  attempts: number;
  artifactHash?: string;
  costUsd: number;
  error?: string;
  updatedAt: string;
}

export interface RunJournal {
  runId: string;
  topic: string;
  packId: string;
  totalCostUsd: number;
  nodes: Record<string, JournalEntry>;
}

/**
 * Content-addressed artifact store (.cs/objects/<sha256>) + atomic JSON journal (.cs/journal.json)
 * enabling deterministic caching and crash-safe resume.
 */
export class ArtifactStore {
  readonly baseDir: string;
  readonly objectsDir: string;
  readonly journalPath: string;

  constructor(workDir: string) {
    this.baseDir = join(workDir, ".cs");
    this.objectsDir = join(this.baseDir, "objects");
    this.journalPath = join(this.baseDir, "journal.json");
    mkdirSync(this.objectsDir, { recursive: true });
  }

  static hashKey(input: unknown): string {
    return createHash("sha256").update(JSON.stringify(input)).digest("hex");
  }

  putObject<T>(value: T): string {
    const serialized = JSON.stringify(value, null, 2);
    const hash = createHash("sha256").update(serialized).digest("hex");
    const target = join(this.objectsDir, `${hash}.json`);
    if (!existsSync(target)) {
      const tmp = `${target}.tmp.${process.pid}`;
      writeFileSync(tmp, serialized, "utf8");
      renameSync(tmp, target);
    }
    return hash;
  }

  getObject<T>(hash: string): T | null {
    const target = join(this.objectsDir, `${hash}.json`);
    if (!existsSync(target)) return null;
    return JSON.parse(readFileSync(target, "utf8")) as T;
  }

  loadJournal(runId: string, topic: string, packId: string): RunJournal {
    if (existsSync(this.journalPath)) {
      return JSON.parse(readFileSync(this.journalPath, "utf8")) as RunJournal;
    }
    return {
      runId,
      topic,
      packId,
      totalCostUsd: 0,
      nodes: {},
    };
  }

  saveJournal(journal: RunJournal): void {
    const tmp = `${this.journalPath}.tmp.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(journal, null, 2), "utf8");
    renameSync(tmp, this.journalPath);
  }
}
