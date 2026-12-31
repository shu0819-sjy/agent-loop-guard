import { resolveRepetitionConfig } from "./config.js";
import { findRepetitionLoop } from "./detectors.js";
import type {
  GuardPushResult,
  RepetitionConfig,
  RepetitionGuard,
  RepetitionOptions,
} from "./types.js";

export type CreateRepetitionGuardOptions = RepetitionOptions;

/**
 * Streaming repetition guard with character-throttle.
 * Pass `{ strict: true }` for reasoning / thinking streams
 * (skips density and unique-ratio detectors).
 */
export function createRepetitionGuard(
  options?: CreateRepetitionGuardOptions,
): RepetitionGuard {
  const { strict = false, ...partial } = options ?? {};
  const config: RepetitionConfig = resolveRepetitionConfig(partial);
  let text = "";
  let sinceCheck = 0;

  return {
    push(delta: string): GuardPushResult {
      // Defensive: JS callers may pass undefined / null / non-string chunks.
      // Ignoring them keeps the throttle counter numeric (a number delta used
      // to turn sinceCheck into NaN and silently disable all later checks).
      if (typeof delta !== "string" || delta.length === 0) return null;
      text += delta;
      sinceCheck += delta.length;
      if (sinceCheck < config.checkEveryChars) return null;
      sinceCheck = 0;
      return findRepetitionLoop(text, { ...config, strict });
    },
    snapshot(): string {
      return text;
    },
    reset(): void {
      text = "";
      sinceCheck = 0;
    },
  };
}
