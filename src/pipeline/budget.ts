export class BudgetExceededError extends Error {
  constructor(
    public readonly spentUsd: number,
    public readonly limitUsd: number
  ) {
    super(`Budget cap exceeded: spent $${spentUsd.toFixed(4)} >= cap $${limitUsd.toFixed(4)}`);
    this.name = "BudgetExceededError";
  }
}

export class BudgetLedger {
  private spentUsd = 0;
  private totalTokens = 0;

  constructor(
    public readonly maxUsd: number,
    initialSpentUsd = 0
  ) {
    this.spentUsd = initialSpentUsd;
  }

  get spent(): number {
    return this.spentUsd;
  }

  get tokens(): number {
    return this.totalTokens;
  }

  assertWithinCap(): void {
    if (this.spentUsd > this.maxUsd) {
      throw new BudgetExceededError(this.spentUsd, this.maxUsd);
    }
  }

  record(costUsd: number, tokens = 0): void {
    this.spentUsd += costUsd;
    this.totalTokens += tokens;
    this.assertWithinCap();
  }
}
