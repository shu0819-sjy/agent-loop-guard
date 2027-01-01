/**
 * agent-loop-guard — host-agnostic repetition + tool-loop hard-trip guards.
 * Zero runtime dependencies. Node >= 18 / ESM.
 */

export type {
  AgentLoopGuardConfig,
  ChangedFilesEvidence,
  CommandEvidence,
  CompletionClaim,
  CompletionEvidence,
  CompletionEvidenceKind,
  CompletionGateFailureCode,
  CompletionGateOptions,
  CompletionGateResult,
  GuardChunk,
  GuardPushResult,
  RepetitionConfig,
  RepetitionGuard,
  RepetitionHit,
  RepetitionKind,
  RepetitionOptions,
  TestSummaryEvidence,
  ToolCheckResult,
  ToolGuardTier,
  ToolLoopConfig,
  ToolLoopGuard,
  ToolReminderTier,
} from "./types.js";

export {
  DEFAULT_CONFIG,
  DEFAULT_NOTICE_TEXT,
  DEFAULT_REPETITION_CONFIG,
  DEFAULT_TOOL_LOOP_CONFIG,
  resolveRepetitionConfig,
  resolveToolLoopConfig,
} from "./config.js";

export { findRepetitionLoop, normalizeStems } from "./detectors.js";

export {
  createRepetitionGuard,
  type CreateRepetitionGuardOptions,
} from "./repetition-guard.js";

export { createToolLoopGuard } from "./tool-loop-guard.js";

export { evaluateCompletionGate } from "./completion-gate.js";

export {
  guardAsyncIterable,
  type GuardAsyncIterableOptions,
} from "./stream.js";

export {
  canonicalizeToolArgs,
  sortJsonValue,
  wildcardMatch,
  wildcardToRegExp,
} from "./utils.js";
