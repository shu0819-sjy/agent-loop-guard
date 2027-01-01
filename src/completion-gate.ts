import type {
  CompletionClaim,
  CompletionEvidence,
  CompletionEvidenceKind,
  CompletionGateFailureCode,
  CompletionGateOptions,
  CompletionGateResult,
} from "./types.js";

const BLOCK_PREFIX = "[agent-loop-guard] completion gate blocked: ";
const KNOWN_KINDS: readonly CompletionEvidenceKind[] = ["command", "files", "tests"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKnownKind(value: unknown): value is CompletionEvidenceKind {
  return typeof value === "string" && (KNOWN_KINDS as readonly string[]).includes(value);
}

function blocked(
  code: CompletionGateFailureCode,
  detail: string,
  evidence: CompletionEvidence[],
  missing: CompletionEvidenceKind[],
  failures: string[],
): CompletionGateResult {
  return {
    allowed: false,
    passed: false,
    code,
    reason: `${BLOCK_PREFIX}${detail}`,
    evidence,
    missing,
    failures,
  };
}

function normalizeRequired(options?: CompletionGateOptions): {
  kinds: CompletionEvidenceKind[];
  unknown: string[];
} {
  const raw = options?.require;
  if (!Array.isArray(raw)) return { kinds: [], unknown: [] };
  const kinds: CompletionEvidenceKind[] = [];
  const unknown: string[] = [];
  for (const entry of raw) {
    if (isKnownKind(entry)) {
      if (!kinds.includes(entry)) kinds.push(entry);
    } else {
      unknown.push(String(entry));
    }
  }
  return { kinds, unknown };
}

/**
 * Evidence-based completion gate.
 *
 * A completion claim passes only when it carries at least one verifiable
 * evidence item (successful command exit code, non-empty changed-file list,
 * or a passing test summary) and every attached evidence item is valid and
 * green. Anything else returns `allowed: false` with a machine-readable
 * `code`, a human-readable `reason`, and per-item `failures`.
 */
export function evaluateCompletionGate(
  claim: unknown,
  options?: CompletionGateOptions,
): CompletionGateResult {
  const required = normalizeRequired(options);
  if (required.unknown.length > 0) {
    return blocked(
      "invalid-evidence",
      `unknown required evidence kind(s): ${required.unknown.join(", ")} ` +
        `(supported: ${KNOWN_KINDS.join(", ")}).`,
      [],
      [],
      [],
    );
  }

  if (!isRecord(claim)) {
    return blocked(
      "invalid-claim",
      "no completion claim object was provided; include verifiable evidence " +
        "(command exit code, changed files, or test summary).",
      [],
      [],
      [],
    );
  }

  const typedClaim = claim as CompletionClaim & Record<string, unknown>;
  const rawEvidence: unknown = typedClaim.evidence;
  if (rawEvidence !== null && rawEvidence !== undefined && !Array.isArray(rawEvidence)) {
    return blocked(
      "invalid-evidence",
      "\"evidence\" must be an array of evidence objects.",
      [],
      [...required.kinds],
      ["evidence must be an array"],
    );
  }
  if (!Array.isArray(rawEvidence) || rawEvidence.length === 0) {
    return blocked(
      "missing-evidence",
      "completion was claimed without evidence; attach at least one of: " +
        "command exitCode=0, changedFiles, or a passing test summary.",
      [],
      [...required.kinds],
      [],
    );
  }

  const failures: string[] = [];
  const valid: CompletionEvidence[] = [];
  let hasFailedEvidence = false;

  for (let index = 0; index < rawEvidence.length; index += 1) {
    const item: unknown = rawEvidence[index];
    if (!isRecord(item)) {
      failures.push(`evidence[${index}] must be an object`);
      continue;
    }
    const kind = item.kind;
    if (kind === "command") {
      const command = typeof item.command === "string" ? item.command.trim() : "";
      const exitCode = item.exitCode;
      if (!command) {
        failures.push(`evidence[${index}] (command) is missing a non-empty "command" string`);
        continue;
      }
      if (typeof exitCode !== "number" || !Number.isInteger(exitCode)) {
        failures.push(`evidence[${index}] (command) requires an integer "exitCode"`);
        continue;
      }
      if (exitCode !== 0) {
        hasFailedEvidence = true;
        failures.push(`command exited with code ${exitCode}: ${command}`);
        continue;
      }
      valid.push({ kind: "command", command, exitCode: 0 });
      continue;
    }
    if (kind === "files") {
      const rawFiles = item.changedFiles;
      if (!Array.isArray(rawFiles)) {
        failures.push(`evidence[${index}] (files) requires a "changedFiles" string array`);
        continue;
      }
      const files: string[] = [];
      const seen = new Set<string>();
      let bad = false;
      for (const entry of rawFiles) {
        if (typeof entry !== "string" || entry.trim().length === 0) {
          failures.push(
            `evidence[${index}] (files) changedFiles entries must be non-empty strings`,
          );
          bad = true;
          break;
        }
        const trimmed = entry.trim();
        if (!seen.has(trimmed)) {
          seen.add(trimmed);
          files.push(trimmed);
        }
      }
      if (bad) continue;
      if (files.length === 0) {
        failures.push(`evidence[${index}] (files) lists no changed files`);
        continue;
      }
      valid.push({ kind: "files", changedFiles: files });
      continue;
    }
    if (kind === "tests") {
      const passed = item.passed;
      const failed = item.failed;
      const total = item.total;
      const summary = item.summary;
      if (
        typeof passed !== "number" ||
        !Number.isInteger(passed) ||
        passed < 0 ||
        typeof failed !== "number" ||
        !Number.isInteger(failed) ||
        failed < 0
      ) {
        failures.push(
          `evidence[${index}] (tests) requires non-negative integer "passed" and "failed" counts`,
        );
        continue;
      }
      if (total !== undefined && (typeof total !== "number" || !Number.isInteger(total) || total < 0)) {
        failures.push(`evidence[${index}] (tests) "total" must be a non-negative integer`);
        continue;
      }
      if (summary !== undefined && typeof summary !== "string") {
        failures.push(`evidence[${index}] (tests) "summary" must be a string`);
        continue;
      }
      if (typeof total === "number" && total !== passed + failed) {
        failures.push(
          `evidence[${index}] (tests) inconsistent summary: total ${total} !== passed ${passed} + failed ${failed}`,
        );
        continue;
      }
      if (failed > 0) {
        hasFailedEvidence = true;
        failures.push(`tests reported ${failed} failure(s) (${passed} passed)`);
        continue;
      }
      if (passed === 0) {
        failures.push(`evidence[${index}] (tests) reports 0 passed tests`);
        continue;
      }
      const normalized: CompletionEvidence = { kind: "tests", passed, failed };
      if (typeof total === "number") normalized.total = total;
      if (typeof summary === "string" && summary.trim().length > 0) {
        normalized.summary = summary.trim();
      }
      valid.push(normalized);
      continue;
    }
    failures.push(`evidence[${index}] has unknown kind ${JSON.stringify(kind)}`);
  }

  if (failures.length > 0) {
    const code: CompletionGateFailureCode = hasFailedEvidence
      ? "failed-evidence"
      : "invalid-evidence";
    return blocked(
      code,
      failures.join("; "),
      valid,
      required.kinds.filter((kind) => !valid.some((e) => e.kind === kind)),
      failures,
    );
  }

  if (required.kinds.length > 0) {
    const missing = required.kinds.filter((kind) => !valid.some((e) => e.kind === kind));
    if (missing.length > 0) {
      return blocked(
        "missing-required-evidence",
        `missing required evidence kind(s): ${missing.join(", ")}; provide at least one ` +
          `valid item for each required kind.`,
        valid,
        missing,
        [],
      );
    }
  }

  return { allowed: true, passed: true, evidence: valid, missing: [] };
}
