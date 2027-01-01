import { describe, expect, it } from "vitest";
import { evaluateCompletionGate } from "../src/completion-gate.js";

describe("evaluateCompletionGate — passing paths", () => {
  it("accepts a successful command exit code", () => {
    const result = evaluateCompletionGate({
      summary: "ran tests",
      evidence: [{ kind: "command", command: "npm test", exitCode: 0 }],
    });
    expect(result.allowed).toBe(true);
    expect(result.passed).toBe(true);
    expect(result.missing).toEqual([]);
    expect(result.evidence).toEqual([
      { kind: "command", command: "npm test", exitCode: 0 },
    ]);
  });

  it("accepts changed files and trims/dedupes entries", () => {
    const result = evaluateCompletionGate({
      evidence: [
        {
          kind: "files",
          changedFiles: [" src/a.ts ", "src/a.ts", "tests/a.test.ts"],
        },
      ],
    });
    expect(result.allowed).toBe(true);
    expect(result.evidence).toEqual([
      { kind: "files", changedFiles: ["src/a.ts", "tests/a.test.ts"] },
    ]);
  });

  it("accepts a passing test summary", () => {
    const result = evaluateCompletionGate({
      evidence: [
        {
          kind: "tests",
          passed: 12,
          failed: 0,
          total: 12,
          summary: "12 passed",
        },
      ],
    });
    expect(result.allowed).toBe(true);
    expect(result.evidence).toEqual([
      {
        kind: "tests",
        passed: 12,
        failed: 0,
        total: 12,
        summary: "12 passed",
      },
    ]);
  });

  it("accepts multiple green evidence items", () => {
    const result = evaluateCompletionGate({
      evidence: [
        { kind: "command", command: "npm run build", exitCode: 0 },
        { kind: "files", changedFiles: ["src/index.ts"] },
        { kind: "tests", passed: 3, failed: 0 },
      ],
    });
    expect(result.allowed).toBe(true);
    expect(result.evidence).toHaveLength(3);
  });
});

describe("evaluateCompletionGate — blocking paths", () => {
  it("blocks a non-object claim", () => {
    const result = evaluateCompletionGate(null);
    expect(result.allowed).toBe(false);
    expect(result.passed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("invalid-claim");
      expect(result.reason).toContain("completion gate blocked");
    }
  });

  it("blocks a claim with no evidence field or empty evidence", () => {
    for (const claim of [{}, { summary: "done" }, { evidence: [] }, { evidence: null }]) {
      const result = evaluateCompletionGate(claim);
      expect(result.allowed).toBe(false);
      if (!result.allowed) {
        expect(result.code).toBe("missing-evidence");
        expect(result.reason).toMatch(/without evidence|evidence/i);
      }
    }
  });

  it("blocks when evidence is not an array", () => {
    const result = evaluateCompletionGate({
      evidence: { kind: "command", command: "npm test", exitCode: 0 },
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("invalid-evidence");
      expect(result.reason).toContain("must be an array");
    }
  });

  it("blocks a failed command with its exit code in the reason", () => {
    const result = evaluateCompletionGate({
      evidence: [{ kind: "command", command: "npm test", exitCode: 2 }],
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("failed-evidence");
      expect(result.reason).toContain("npm test");
      expect(result.reason).toContain("2");
      expect(result.failures).toHaveLength(1);
    }
  });

  it("blocks malformed command evidence", () => {
    for (const evidence of [
      { kind: "command", command: "", exitCode: 0 },
      { kind: "command", exitCode: 0 },
      { kind: "command", command: "npm test", exitCode: "0" },
      { kind: "command", command: "npm test", exitCode: 0.5 },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.code).toBe("invalid-evidence");
    }
  });

  it("blocks empty or malformed changedFiles evidence", () => {
    for (const evidence of [
      { kind: "files", changedFiles: [] },
      { kind: "files", changedFiles: ["   "] },
      { kind: "files", changedFiles: ["ok.ts", 42] },
      { kind: "files" },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.code).toBe("invalid-evidence");
    }
  });

  it("blocks failing, empty, or inconsistent test summaries", () => {
    const failing = evaluateCompletionGate({
      evidence: [{ kind: "tests", passed: 4, failed: 1, total: 5 }],
    });
    expect(failing.allowed).toBe(false);
    if (!failing.allowed) {
      expect(failing.code).toBe("failed-evidence");
      expect(failing.reason).toContain("1 failure");
    }

    for (const evidence of [
      { kind: "tests", passed: 0, failed: 0 },
      { kind: "tests", passed: -1, failed: 0 },
      { kind: "tests", passed: 2, failed: 0, total: 3 },
      { kind: "tests", passed: "2", failed: 0 },
      { kind: "tests", passed: 2, failed: 0, summary: 123 },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.code).toBe("invalid-evidence");
    }
  });

  it("blocks unknown evidence kinds and non-object items", () => {
    for (const evidence of [
      { kind: "vibes", ok: true },
      { kind: "files", changedFiles: ["a.ts"] },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence, "nope"] });
      expect(result.allowed).toBe(false);
      if (!result.allowed) expect(result.code).toBe("invalid-evidence");
    }
  });

  it("blocks the whole claim when one evidence item is red even if another is green", () => {
    const result = evaluateCompletionGate({
      evidence: [
        { kind: "command", command: "npm test", exitCode: 0 },
        { kind: "tests", passed: 3, failed: 2 },
      ],
    });
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("failed-evidence");
      expect(result.evidence).toHaveLength(1);
      expect(result.failures.join("; ")).toContain("2 failure");
    }
  });
});

describe("evaluateCompletionGate — required evidence kinds", () => {
  it("requires every configured kind", () => {
    const claim = {
      evidence: [{ kind: "command", command: "npm test", exitCode: 0 }],
    };
    const blocked = evaluateCompletionGate(claim, { require: ["command", "tests"] });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.code).toBe("missing-required-evidence");
      expect(blocked.missing).toEqual(["tests"]);
      expect(blocked.reason).toContain("tests");
    }

    const passed = evaluateCompletionGate(
      {
        evidence: [
          { kind: "command", command: "npm test", exitCode: 0 },
          { kind: "tests", passed: 5, failed: 0 },
        ],
      },
      { require: ["command", "tests"] },
    );
    expect(passed.allowed).toBe(true);
  });

  it("rejects unknown required evidence kinds", () => {
    const result = evaluateCompletionGate(
      { evidence: [{ kind: "files", changedFiles: ["a.ts"] }] },
      { require: ["screenshots" as never] },
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.code).toBe("invalid-evidence");
      expect(result.reason).toContain("screenshots");
    }
  });
});
