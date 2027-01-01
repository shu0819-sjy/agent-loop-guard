import { resolveToolLoopConfig } from "./config.js";
import type {
  ToolCheckResult,
  ToolLoopConfig,
  ToolLoopGuard,
  ToolReminderTier,
} from "./types.js";
import { canonicalizeToolArgs, wildcardToRegExp } from "./utils.js";

const ARGS_PREVIEW_MAX = 160;

function previewArgs(canonical: string): string {
  if (canonical.length <= ARGS_PREVIEW_MAX) return canonical;
  return `${canonical.slice(0, ARGS_PREVIEW_MAX)}…`;
}

function pickTier(
  count: number,
  warnAt: number,
  escalateAt: number,
): ToolReminderTier | null {
  if (escalateAt > 0 && count >= escalateAt) return "escalate";
  if (warnAt > 0 && count >= warnAt) return "warn";
  return null;
}

/**
 * Pre-execute hard kill for identical / same-name tool spam, preceded by a
 * tiered reminder ladder (warn -> escalate -> block).
 * Argument key order is ignored via canonicalizeToolArgs.
 */
export function createToolLoopGuard(
  partial?: Partial<ToolLoopConfig>,
): ToolLoopGuard {
  const config = resolveToolLoopConfig(partial);
  const includePatterns = config.include.map(wildcardToRegExp);
  const excludePatterns = config.exclude.map(wildcardToRegExp);

  let identical: { key: string; count: number } | null = null;
  let nameWindow: string[] = [];

  function tracked(toolName: string): boolean {
    if (includePatterns.length > 0 && !includePatterns.some((p) => p.test(toolName))) {
      return false;
    }
    return !excludePatterns.some((p) => p.test(toolName));
  }

  function buildReminder(
    tier: ToolReminderTier,
    kind: "identical" | "same-tool",
    toolName: string,
    canonical: string,
    count: number,
    threshold: number,
  ): string {
    if (kind === "same-tool") {
      if (tier === "warn") {
        return (
          `[agent-loop-guard] reminder (warn): "${toolName}" appeared ${count} times in the ` +
          `last ${config.sameToolWindow} tracked calls (hard limit ${threshold}). ` +
          `Vary your tools or finish the task instead of hammering this one.`
        );
      }
      return (
        `[agent-loop-guard] warning (escalate): "${toolName}" appeared ${count}/${threshold} times ` +
        `in the last ${config.sameToolWindow} tracked calls (last args: ${previewArgs(canonical)}). ` +
        `The next hit will be blocked — switch tools, change approach, or finish.`
      );
    }
    if (tier === "warn") {
      return (
        `[agent-loop-guard] reminder (warn): identical call "${toolName}" repeated ${count} ` +
        `time(s) with the same arguments (hard limit ${threshold}). If the last result did not ` +
        `help, change the arguments or approach before calling again.`
      );
    }
    return (
      `[agent-loop-guard] warning (escalate): identical call "${toolName}" repeated ` +
      `${count}/${threshold} times (args: ${previewArgs(canonical)}). The next repeat will be ` +
      `blocked — inspect the previous result, change arguments/approach, or finish the task.`
    );
  }

  return {
    check(toolName: string, args: unknown): ToolCheckResult {
      if (!tracked(toolName)) {
        return { allowed: true, count: 0 };
      }

      const canonical = canonicalizeToolArgs(args);
      const key = JSON.stringify([toolName, canonical]);
      const identicalCount =
        identical !== null && identical.key === key ? identical.count + 1 : 1;
      identical = { key, count: identicalCount };

      if (identicalCount >= config.killIdenticalAt) {
        return {
          allowed: false,
          count: identicalCount,
          kind: "identical",
          tier: "block",
          reason:
            `[agent-loop-guard] identical tool call blocked: "${toolName}" × ${identicalCount} ` +
            `(threshold ${config.killIdenticalAt}). Do not repeat the same arguments — ` +
            `change approach, change arguments, or finish the task.`,
        };
      }

      let sameNameHits = 0;
      if (config.killSameToolAt > 0) {
        nameWindow.push(toolName);
        while (nameWindow.length > config.sameToolWindow) nameWindow.shift();
        sameNameHits = nameWindow.filter((n) => n === toolName).length;
        if (sameNameHits >= config.killSameToolAt) {
          return {
            allowed: false,
            count: sameNameHits,
            kind: "same-tool",
            tier: "block",
            reason:
              `[agent-loop-guard] tool-name loop blocked: "${toolName}" appeared ${sameNameHits} ` +
              `times in the last ${config.sameToolWindow} tracked calls ` +
              `(threshold ${config.killSameToolAt}). Switch tools or finish — stop hammering this one.`,
          };
        }
      }

      const identicalTier = pickTier(
        identicalCount,
        config.warnIdenticalAt,
        config.escalateIdenticalAt,
      );
      const sameToolTier =
        config.killSameToolAt > 0
          ? pickTier(sameNameHits, config.warnSameToolAt, config.escalateSameToolAt)
          : null;

      let tier: ToolReminderTier | null = identicalTier;
      let repetition: "identical" | "same-tool" = "identical";
      let tierCount = identicalCount;
      let tierThreshold = config.killIdenticalAt;
      if (
        sameToolTier !== null &&
        (tier === null || (sameToolTier === "escalate" && tier === "warn"))
      ) {
        tier = sameToolTier;
        repetition = "same-tool";
        tierCount = sameNameHits;
        tierThreshold = config.killSameToolAt;
      }

      if (tier === null) {
        return { allowed: true, count: identicalCount };
      }

      return {
        allowed: true,
        count: identicalCount,
        tier,
        repetition,
        reminder: buildReminder(
          tier,
          repetition,
          toolName,
          canonical,
          tierCount,
          tierThreshold,
        ),
      };
    },

    resetOnUserMessage(): void {
      identical = null;
      nameWindow = [];
    },

    reset(): void {
      identical = null;
      nameWindow = [];
    },
  };
}
