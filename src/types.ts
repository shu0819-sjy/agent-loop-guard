/**
 * Shared types for agent-loop-guard.
 */

export type RepetitionKind =
  | "consecutive"
  | "line"
  | "norm-stem"
  | "char-split"
  | "broken-shell"
  | "density"
  | "unique-ratio";

export type RepetitionHit = {
  kind: RepetitionKind;
  /** Representative unit or diagnostic summary. */
  unit: string;
  /** Count / score used for thresholding. */
  repeats: number;
  /** Optional ratio for stem / char-split detectors. */
  share?: number;
};

export type GuardPushResult = RepetitionHit | null;

export interface RepetitionGuard {
  /** Append a text delta; may return a hit when the throttled check fires. */
  push(delta: string): GuardPushResult;
  /** Current accumulated text (debugging / notice formatting). */
  snapshot(): string;
  /** Clear accumulated text and the throttle counter. */
  reset(): void;
}

export type ToolReminderTier = "warn" | "escalate";

export type ToolGuardTier = ToolReminderTier | "block";

export type ToolCheckResult =
  | {
      allowed: true;
      count: number;
      /** Present once a repeated call reaches the warn / escalate tier. */
      tier?: ToolReminderTier;
      /** Which repetition signal produced the tier reminder. */
      repetition?: "identical" | "same-tool";
      /** Actionable reminder text for the model / host to feed back. */
      reminder?: string;
    }
  | {
      allowed: false;
      count: number;
      reason: string;
      kind: "identical" | "same-tool";
      tier: "block";
    };

export interface ToolLoopGuard {
  check(toolName: string, args: unknown): ToolCheckResult;
  /** Clear identical-chain and name-window state on a new user turn. */
  resetOnUserMessage(): void;
  /** Hard clear of all internal state. */
  reset(): void;
}

export type GuardChunk =
  | { type: "delta"; channel: "text" | "reasoning"; text: string }
  | {
      type: "end";
      reason?: "stop" | "aborted" | "incomplete";
      detail?: unknown;
    };

export interface RepetitionConfig {
  /** Model id globs for stream guarding; empty or ["*"] = all models. */
  models: string[];
  /**
   * Model id globs for optional sampling-param injection.
   * OSS default: [] (disabled / inject nothing).
   */
  samplingModels: string[];
  minRepeats: number;
  minUnitLen: number;
  maxUnitLen: number;
  checkEveryChars: number;
  windowChars: number;
  minLineRepeats: number;
  enableDensity: boolean;
  minDensityHits: number;
  densityMinLen: number;
  enableNormStem: boolean;
  minStemHits: number;
  minStemShare: number;
  minStemLen: number;
  maxStemLen: number;
  enableCollapseDetect: boolean;
  minSingleCharLines: number;
  minSingleCharShare: number;
  minBrokenShellHits: number;
  enableUniqueRatio: boolean;
  minUniqueRatio: number;
  uniqueMinChars: number;
  appendNotice: boolean;
  noticeText: string;
  watchReasoning: boolean;
  /** Optional host concern; core default false. */
  injectSamplingParams: boolean;
  frequencyPenalty: number;
  presencePenalty: number;
}

export interface ToolLoopConfig {
  killIdenticalAt: number;
  /** Inclusive identical-call count for the first gentle reminder; 0 = disabled. */
  warnIdenticalAt: number;
  /** Inclusive identical-call count for the firm warning; 0 = disabled. */
  escalateIdenticalAt: number;
  killSameToolAt: number;
  /** Inclusive same-tool window count for the first reminder; 0 = disabled. */
  warnSameToolAt: number;
  /** Inclusive same-tool window count for the firm warning; 0 = disabled. */
  escalateSameToolAt: number;
  sameToolWindow: number;
  include: string[];
  exclude: string[];
}

export type CompletionEvidenceKind = "command" | "files" | "tests";

export type CommandEvidence = {
  kind: "command";
  command: string;
  exitCode: number;
};

export type ChangedFilesEvidence = {
  kind: "files";
  changedFiles: string[];
};

export type TestSummaryEvidence = {
  kind: "tests";
  passed: number;
  failed: number;
  total?: number;
  summary?: string;
};

export type CompletionEvidence =
  | CommandEvidence
  | ChangedFilesEvidence
  | TestSummaryEvidence;

export interface CompletionClaim {
  summary?: string;
  evidence?: CompletionEvidence[] | null;
}

export interface CompletionGateOptions {
  /** Evidence kinds that must all be present (default: at least one valid kind). */
  require?: CompletionEvidenceKind[];
}

export type CompletionGateFailureCode =
  | "invalid-claim"
  | "missing-evidence"
  | "invalid-evidence"
  | "failed-evidence"
  | "missing-required-evidence";

export type CompletionGateResult =
  | {
      allowed: true;
      passed: true;
      evidence: CompletionEvidence[];
      missing: [];
    }
  | {
      allowed: false;
      passed: false;
      code: CompletionGateFailureCode;
      reason: string;
      /** Valid evidence items accepted before the gate blocked. */
      evidence: CompletionEvidence[];
      /** Required evidence kinds still absent. */
      missing: CompletionEvidenceKind[];
      /** Human-readable failure details behind the block. */
      failures: string[];
    };

export interface AgentLoopGuardConfig {
  repetition: RepetitionConfig;
  toolLoop: ToolLoopConfig;
}

/** Options accepted by findRepetitionLoop / createRepetitionGuard. */
export type RepetitionOptions = Partial<RepetitionConfig> & {
  /** Strict mode skips density and unique-ratio (for reasoning streams). */
  strict?: boolean;
};
