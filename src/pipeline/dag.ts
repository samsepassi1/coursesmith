import { BudgetLedger } from "./budget.js";
import { ArtifactStore, type RunJournal } from "./store.js";

export interface DagNode<TOutput = unknown> {
  id: string;
  deps: string[];
  cacheInput: unknown;
  softFailure?: boolean;
  maxRetries?: number;
  run: (depOutputs: Record<string, unknown>) => Promise<{
    output: TOutput;
    costUsd?: number;
    tokens?: number;
  }>;
}

export interface DagRunResult {
  journal: RunJournal;
  outputs: Record<string, unknown>;
  cacheHits: number;
  executed: number;
  quarantined: string[];
}

/**
 * Topologically executes a DAG of pure nodes with content-addressed caching,
 * crash-safe checkpointing, bounded retries, soft-failure quarantine, and a budget cap.
 */
export class DagOrchestrator {
  constructor(
    private readonly store: ArtifactStore,
    private readonly budget: BudgetLedger
  ) {}

  async run(
    runId: string,
    topic: string,
    packId: string,
    nodes: DagNode[]
  ): Promise<DagRunResult> {
    const ordered = this.topoSort(nodes);
    const journal = this.store.loadJournal(runId, topic, packId);
    const outputs: Record<string, unknown> = {};
    let cacheHits = 0;
    let executed = 0;
    const quarantined: string[] = [];

    for (const node of ordered) {
      const depOutputs: Record<string, unknown> = {};
      for (const dep of node.deps) {
        depOutputs[dep] = outputs[dep];
      }

      const cacheKey = ArtifactStore.hashKey({
        id: node.id,
        input: node.cacheInput,
        deps: node.deps.map((d) => journal.nodes[d]?.artifactHash ?? null),
      });

      const prev = journal.nodes[node.id];
      if (prev && prev.status === "ok" && prev.cacheKey === cacheKey && prev.artifactHash) {
        const cached = this.store.getObject(prev.artifactHash);
        if (cached !== null) {
          outputs[node.id] = cached;
          cacheHits++;
          continue;
        }
      }

      this.budget.assertWithinCap();

      const maxAttempts = (node.maxRetries ?? 2) + 1;
      let lastError = "";
      let succeeded = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        journal.nodes[node.id] = {
          nodeId: node.id,
          cacheKey,
          status: "running",
          attempts: attempt,
          costUsd: prev?.costUsd ?? 0,
          updatedAt: new Date().toISOString(),
        };
        this.store.saveJournal(journal);

        try {
          const res = await node.run(depOutputs);
          const cost = res.costUsd ?? 0;
          this.budget.record(cost, res.tokens ?? 0);

          const artifactHash = this.store.putObject(res.output);
          outputs[node.id] = res.output;
          journal.totalCostUsd += cost;
          journal.nodes[node.id] = {
            nodeId: node.id,
            cacheKey,
            status: "ok",
            attempts: attempt,
            artifactHash,
            costUsd: cost,
            updatedAt: new Date().toISOString(),
          };
          this.store.saveJournal(journal);
          executed++;
          succeeded = true;
          break;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          if (err instanceof Error && err.name === "BudgetExceededError") {
            throw err;
          }
        }
      }

      if (!succeeded) {
        if (node.softFailure) {
          journal.nodes[node.id] = {
            nodeId: node.id,
            cacheKey,
            status: "quarantined",
            attempts: maxAttempts,
            costUsd: 0,
            error: lastError,
            updatedAt: new Date().toISOString(),
          };
          this.store.saveJournal(journal);
          quarantined.push(node.id);
          outputs[node.id] = null;
        } else {
          journal.nodes[node.id] = {
            nodeId: node.id,
            cacheKey,
            status: "failed",
            attempts: maxAttempts,
            costUsd: 0,
            error: lastError,
            updatedAt: new Date().toISOString(),
          };
          this.store.saveJournal(journal);
          throw new Error(`DAG node "${node.id}" failed after ${maxAttempts} attempts: ${lastError}`);
        }
      }
    }

    return { journal, outputs, cacheHits, executed, quarantined };
  }

  private topoSort(nodes: DagNode[]): DagNode[] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const visited = new Set<string>();
    const visiting = new Set<string>();
    const result: DagNode[] = [];

    const visit = (id: string): void => {
      if (visited.has(id)) return;
      if (visiting.has(id)) {
        throw new Error(`Cycle detected in DAG at node "${id}"`);
      }
      const node = byId.get(id);
      if (!node) {
        throw new Error(`Missing dependency node "${id}"`);
      }
      visiting.add(id);
      for (const dep of node.deps) {
        visit(dep);
      }
      visiting.delete(id);
      visited.add(id);
      result.push(node);
    };

    for (const node of nodes) {
      visit(node.id);
    }
    return result;
  }
}
