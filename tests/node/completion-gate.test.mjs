import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCompletionGate } from "../../dist/completion-gate.js";

describe("evaluateCompletionGate — passing paths", () => {
  it("accepts a successful command exit code", () => {
    const result = evaluateCompletionGate({
      evidence: [{ kind: "command", command: "npm test", exitCode: 0 }],
    });
    assert.equal(result.allowed, true);
    assert.equal(result.passed, true);
    assert.deepEqual(result.missing, []);
  });

  it("accepts changed files and trims/dedupes entries", () => {
    const result = evaluateCompletionGate({
      evidence: [{ kind: "files", changedFiles: [" a.ts ", "a.ts", "b.ts"] }],
    });
    assert.equal(result.allowed, true);
    assert.deepEqual(result.evidence, [
      { kind: "files", changedFiles: ["a.ts", "b.ts"] },
    ]);
  });

  it("accepts a passing test summary", () => {
    const result = evaluateCompletionGate({
      evidence: [{ kind: "tests", passed: 7, failed: 0, total: 7, summary: "7 passed" }],
    });
    assert.equal(result.allowed, true);
    assert.equal(result.evidence[0].kind, "tests");
  });
});

describe("evaluateCompletionGate — blocking paths", () => {
  it("blocks missing evidence with a clear reason", () => {
    for (const claim of [null, {}, { evidence: [] }, { evidence: null }]) {
      const result = evaluateCompletionGate(claim);
      assert.equal(result.allowed, false);
      assert.equal(result.passed, false);
      assert.ok(result.reason.includes("completion gate blocked"));
      assert.ok(result.code === "missing-evidence" || result.code === "invalid-claim");
    }
  });

  it("blocks non-array evidence", () => {
    const result = evaluateCompletionGate({
      evidence: { kind: "command", command: "npm test", exitCode: 0 },
    });
    assert.equal(result.allowed, false);
    assert.equal(result.code, "invalid-evidence");
  });

  it("blocks a failed command exit code", () => {
    const result = evaluateCompletionGate({
      evidence: [{ kind: "command", command: "npm test", exitCode: 1 }],
    });
    assert.equal(result.allowed, false);
    assert.equal(result.code, "failed-evidence");
    assert.match(result.reason, /npm test/);
    assert.match(result.reason, /1/);
  });

  it("blocks malformed command evidence", () => {
    for (const evidence of [
      { kind: "command", command: "", exitCode: 0 },
      { kind: "command", command: "npm test", exitCode: "0" },
      { kind: "command", command: "npm test", exitCode: 0.5 },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      assert.equal(result.allowed, false);
      assert.equal(result.code, "invalid-evidence");
    }
  });

  it("blocks empty or malformed changed files", () => {
    for (const evidence of [
      { kind: "files", changedFiles: [] },
      { kind: "files", changedFiles: ["  "] },
      { kind: "files", changedFiles: ["a.ts", 1] },
      { kind: "files" },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      assert.equal(result.allowed, false);
      assert.equal(result.code, "invalid-evidence");
    }
  });

  it("blocks failing or inconsistent test summaries", () => {
    const failing = evaluateCompletionGate({
      evidence: [{ kind: "tests", passed: 2, failed: 1, total: 3 }],
    });
    assert.equal(failing.allowed, false);
    assert.equal(failing.code, "failed-evidence");

    for (const evidence of [
      { kind: "tests", passed: 0, failed: 0 },
      { kind: "tests", passed: 2, failed: 0, total: 5 },
      { kind: "tests", passed: -1, failed: 0 },
      { kind: "tests", passed: 2, failed: 0, summary: 1 },
    ]) {
      const result = evaluateCompletionGate({ evidence: [evidence] });
      assert.equal(result.allowed, false);
      assert.equal(result.code, "invalid-evidence");
    }
  });

  it("blocks unknown evidence kinds and mixed red/green evidence", () => {
    const unknown = evaluateCompletionGate({ evidence: [{ kind: "vibes" }] });
    assert.equal(unknown.allowed, false);
    assert.equal(unknown.code, "invalid-evidence");

    const mixed = evaluateCompletionGate({
      evidence: [
        { kind: "command", command: "npm test", exitCode: 0 },
        { kind: "tests", passed: 3, failed: 2 },
      ],
    });
    assert.equal(mixed.allowed, false);
    assert.equal(mixed.code, "failed-evidence");
    assert.equal(mixed.evidence.length, 1);
  });
});

describe("evaluateCompletionGate — required evidence kinds", () => {
  it("requires every configured kind", () => {
    const blocked = evaluateCompletionGate(
      { evidence: [{ kind: "command", command: "npm test", exitCode: 0 }] },
      { require: ["command", "tests"] },
    );
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.code, "missing-required-evidence");
    assert.deepEqual(blocked.missing, ["tests"]);

    const passed = evaluateCompletionGate(
      {
        evidence: [
          { kind: "command", command: "npm test", exitCode: 0 },
          { kind: "tests", passed: 5, failed: 0 },
        ],
      },
      { require: ["command", "tests"] },
    );
    assert.equal(passed.allowed, true);
  });

  it("rejects unknown required kinds", () => {
    const result = evaluateCompletionGate(
      { evidence: [{ kind: "files", changedFiles: ["a.ts"] }] },
      { require: ["screenshots"] },
    );
    assert.equal(result.allowed, false);
    assert.equal(result.code, "invalid-evidence");
  });
});
