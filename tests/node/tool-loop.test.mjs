import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createToolLoopGuard } from "../../dist/tool-loop-guard.js";
import { canonicalizeToolArgs } from "../../dist/utils.js";

describe("createToolLoopGuard — identical threshold", () => {
  it("allows calls below killIdenticalAt and blocks at threshold", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    const args = { path: "a.ts", mode: "r" };
    assert.equal(guard.check("read", args).allowed, true);
    assert.equal(guard.check("read", args).allowed, true);
    assert.equal(guard.check("read", args).allowed, true);
    const blocked = guard.check("read", args);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.kind, "identical");
    assert.equal(blocked.count, 4);
    assert.match(blocked.reason, /read/);
  });

  it("treats different key order as the same call", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    assert.equal(guard.check("write", { a: 1, b: 2 }).allowed, true);
    assert.equal(guard.check("write", { b: 2, a: 1 }).allowed, true);
    const blocked = guard.check("write", { a: 1, b: 2 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.kind, "identical");
  });

  it("resets identical chain when args change", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    assert.equal(guard.check("read", { path: "a" }).allowed, true);
    assert.equal(guard.check("read", { path: "a" }).allowed, true);
    assert.equal(guard.check("read", { path: "b" }).allowed, true);
    assert.equal(guard.check("read", { path: "b" }).allowed, true);
    assert.equal(guard.check("read", { path: "b" }).allowed, false);
  });
});

describe("createToolLoopGuard — user-message reset", () => {
  it("clears state on resetOnUserMessage", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    const args = { q: "x" };
    guard.check("search", args);
    guard.check("search", args);
    guard.resetOnUserMessage();
    assert.equal(guard.check("search", args).allowed, true);
    assert.equal(guard.check("search", args).allowed, true);
    assert.equal(guard.check("search", args).allowed, false);
  });

  it("reset() also clears state", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 2 });
    guard.check("read", { n: 1 });
    guard.reset();
    assert.equal(guard.check("read", { n: 1 }).allowed, true);
  });
});

describe("createToolLoopGuard — include/exclude wildcards", () => {
  it("ignores excluded tools entirely", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 2,
      exclude: ["todo_write", "status_*"],
    });
    for (let i = 0; i < 5; i++) {
      assert.equal(guard.check("todo_write", { items: [] }).allowed, true);
      assert.equal(guard.check("status_ping", {}).allowed, true);
    }
  });

  it("only tracks include patterns when include is non-empty", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 2,
      include: ["read", "write_*"],
      exclude: [],
    });
    for (let i = 0; i < 4; i++) {
      assert.equal(guard.check("search", { q: 1 }).allowed, true);
    }
    assert.equal(guard.check("read", { path: "a" }).allowed, true);
    assert.equal(guard.check("read", { path: "a" }).allowed, false);
    assert.equal(guard.check("write_file", { path: "b" }).allowed, true);
    assert.equal(guard.check("write_file", { path: "b" }).allowed, false);
  });
});

describe("createToolLoopGuard — sameTool sliding window", () => {
  it("is disabled when killSameToolAt is 0", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 0,
      sameToolWindow: 10,
    });
    for (let i = 0; i < 12; i++) {
      assert.equal(guard.check("read", { i }).allowed, true);
    }
  });

  it("blocks when same name density exceeds threshold in window", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 4,
      sameToolWindow: 6,
    });
    assert.equal(guard.check("read", { i: 1 }).allowed, true);
    assert.equal(guard.check("write", { i: 2 }).allowed, true);
    assert.equal(guard.check("read", { i: 3 }).allowed, true);
    assert.equal(guard.check("read", { i: 4 }).allowed, true);
    const blocked = guard.check("read", { i: 5 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.kind, "same-tool");
    assert.ok(blocked.count >= 4);
  });
});

describe("canonicalizeToolArgs", () => {
  it("ignores object key order", () => {
    assert.equal(
      canonicalizeToolArgs({ z: 1, a: { c: 3, b: 2 } }),
      canonicalizeToolArgs({ a: { b: 2, c: 3 }, z: 1 }),
    );
  });
});

describe("createToolLoopGuard — tiered repeated-call reminders", () => {
  it("escalates warn -> escalate -> block on the default ladder", () => {
    const guard = createToolLoopGuard();
    const args = { path: "a.ts" };
    const first = guard.check("read", args);
    assert.equal(first.allowed, true);
    assert.equal(first.tier, undefined);
    assert.equal(first.reminder, undefined);

    const second = guard.check("read", args);
    assert.equal(second.allowed, true);
    assert.equal(second.count, 2);
    assert.equal(second.tier, "warn");
    assert.equal(second.repetition, "identical");
    assert.match(second.reminder, /reminder \(warn\)/);
    assert.match(second.reminder, /read/);

    const third = guard.check("read", args);
    assert.equal(third.allowed, true);
    assert.equal(third.tier, "escalate");
    assert.match(third.reminder, /warning \(escalate\)/);
    assert.match(third.reminder, /a\.ts/);

    const fourth = guard.check("read", args);
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.tier, "block");
    assert.equal(fourth.kind, "identical");
    assert.equal(fourth.count, 4);
  });

  it("resets on argument change and resetOnUserMessage", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    guard.check("read", { path: "a" });
    assert.equal(guard.check("read", { path: "a" }).tier, "warn");
    const switched = guard.check("read", { path: "b" });
    assert.equal(switched.count, 1);
    assert.equal(switched.tier, undefined);

    guard.check("read", { path: "b" });
    guard.resetOnUserMessage();
    const afterReset = guard.check("read", { path: "b" });
    assert.equal(afterReset.count, 1);
    assert.equal(afterReset.tier, undefined);
  });

  it("disables tiers when thresholds are 0 or collide with kill", () => {
    const off = createToolLoopGuard({
      killIdenticalAt: 5,
      warnIdenticalAt: 0,
      escalateIdenticalAt: 0,
    });
    for (let i = 1; i <= 4; i += 1) {
      const verdict = off.check("read", { path: "a" });
      assert.equal(verdict.allowed, true);
      assert.equal(verdict.tier, undefined);
    }
    assert.equal(off.check("read", { path: "a" }).allowed, false);

    const tight = createToolLoopGuard({
      killIdenticalAt: 3,
      warnIdenticalAt: 3,
      escalateIdenticalAt: 3,
    });
    assert.equal(tight.check("read", { path: "a" }).tier, undefined);
    assert.equal(tight.check("read", { path: "a" }).tier, undefined);
    assert.equal(tight.check("read", { path: "a" }).allowed, false);
  });

  it("supports a tiered same-tool window when configured", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 4,
      warnSameToolAt: 2,
      escalateSameToolAt: 3,
      sameToolWindow: 6,
    });
    assert.equal(guard.check("read", { i: 1 }).tier, undefined);
    assert.equal(guard.check("write", { i: 2 }).tier, undefined);
    const warn = guard.check("read", { i: 3 });
    assert.equal(warn.tier, "warn");
    assert.equal(warn.repetition, "same-tool");
    const escalate = guard.check("read", { i: 4 });
    assert.equal(escalate.tier, "escalate");
    const blocked = guard.check("read", { i: 5 });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.kind, "same-tool");
    assert.equal(blocked.tier, "block");
  });

  it("truncates long argument previews in the escalate reminder", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    const args = { path: "x".repeat(400) };
    guard.check("read", args);
    guard.check("read", args);
    const third = guard.check("read", args);
    assert.equal(third.tier, "escalate");
    assert.match(third.reminder, /…/);
    assert.ok(third.reminder.length < 400);
  });
});
