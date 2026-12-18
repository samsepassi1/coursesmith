export type GateSeverity = "hard" | "warn";

export interface GateIssue {
  gate: string;
  severity: GateSeverity;
  path: string;
  message: string;
}

export interface GateReport {
  passed: boolean;
  hardFailures: GateIssue[];
  warnings: GateIssue[];
}

export interface GateConfig {
  maxTldrChars?: number;
  minKeyPoints?: number;
  maxKeyPoints?: number;
  quizMaxSingleOptionRatio?: number;
  allowedMediaHosts?: string[];
}
