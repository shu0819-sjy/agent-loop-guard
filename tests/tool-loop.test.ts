import { describe, expect, it } from "vitest";
import { createToolLoopGuard } from "../src/tool-loop-guard.js";
import { canonicalizeToolArgs } from "../src/utils.js";

describe("createToolLoopGuard — identical threshold", () => {
  it("allows calls below killIdenticalAt and blocks at threshold", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    const args = { path: "a.ts", mode: "r" };

    expect(guard.check("read", args).allowed).toBe(true);
    expect(guard.check("read", args).allowed).toBe(true);
    expect(guard.check("read", args).allowed).toBe(true);
    const blocked = guard.check("read", args);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.kind).toBe("identical");
      expect(blocked.count).toBe(4);
      expect(blocked.reason).toContain("read");
    }
  });

  it("treats different key order as the same call", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    expect(guard.check("write", { a: 1, b: 2 }).allowed).toBe(true);
    expect(guard.check("write", { b: 2, a: 1 }).allowed).toBe(true);
    const blocked = guard.check("write", { a: 1, b: 2 });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.kind).toBe("identical");
  });

  it("resets identical chain when args change", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    expect(guard.check("read", { path: "a" }).allowed).toBe(true);
    expect(guard.check("read", { path: "a" }).allowed).toBe(true);
    expect(guard.check("read", { path: "b" }).allowed).toBe(true);
    expect(guard.check("read", { path: "b" }).allowed).toBe(true);
    const blocked = guard.check("read", { path: "b" });
    expect(blocked.allowed).toBe(false);
  });
});

describe("createToolLoopGuard — user-message reset", () => {
  it("clears state on resetOnUserMessage", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 3 });
    const args = { q: "x" };
    guard.check("search", args);
    guard.check("search", args);
    guard.resetOnUserMessage();
    expect(guard.check("search", args).allowed).toBe(true);
    expect(guard.check("search", args).allowed).toBe(true);
    const blocked = guard.check("search", args);
    expect(blocked.allowed).toBe(false);
  });

  it("reset() also clears state", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 2 });
    guard.check("read", { n: 1 });
    guard.reset();
    expect(guard.check("read", { n: 1 }).allowed).toBe(true);
  });
});

describe("createToolLoopGuard — include/exclude wildcards", () => {
  it("ignores excluded tools entirely", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 2,
      exclude: ["todo_write", "status_*"],
    });
    for (let i = 0; i < 5; i++) {
      expect(guard.check("todo_write", { items: [] }).allowed).toBe(true);
      expect(guard.check("status_ping", {}).allowed).toBe(true);
    }
  });

  it("only tracks include patterns when include is non-empty", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 2,
      include: ["read", "write_*"],
      exclude: [],
    });
    for (let i = 0; i < 4; i++) {
      expect(guard.check("search", { q: 1 }).allowed).toBe(true);
    }
    expect(guard.check("read", { path: "a" }).allowed).toBe(true);
    const blocked = guard.check("read", { path: "a" });
    expect(blocked.allowed).toBe(false);

    expect(guard.check("write_file", { path: "b" }).allowed).toBe(true);
    const blockedWrite = guard.check("write_file", { path: "b" });
    expect(blockedWrite.allowed).toBe(false);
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
      expect(guard.check("read", { i }).allowed).toBe(true);
    }
  });

  it("blocks when same name density exceeds threshold in window", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 4,
      sameToolWindow: 6,
    });
    expect(guard.check("read", { i: 1 }).allowed).toBe(true);
    expect(guard.check("write", { i: 2 }).allowed).toBe(true);
    expect(guard.check("read", { i: 3 }).allowed).toBe(true);
    expect(guard.check("read", { i: 4 }).allowed).toBe(true);
    const blocked = guard.check("read", { i: 5 });
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.kind).toBe("same-tool");
      expect(blocked.count).toBeGreaterThanOrEqual(4);
    }
  });
});

describe("canonicalizeToolArgs", () => {
  it("ignores object key order", () => {
    expect(canonicalizeToolArgs({ z: 1, a: { c: 3, b: 2 } })).toBe(
      canonicalizeToolArgs({ a: { b: 2, c: 3 }, z: 1 }),
    );
  });
});

describe("createToolLoopGuard — tiered repeated-call reminders", () => {
  it("escalates warn -> escalate -> block on the default ladder", () => {
    const guard = createToolLoopGuard();
    const args = { path: "a.ts" };
    const first = guard.check("read", args);
    expect(first.allowed).toBe(true);
    expect(first.tier).toBeUndefined();
    expect(first.reminder).toBeUndefined();

    const second = guard.check("read", args);
    expect(second.allowed).toBe(true);
    expect(second.count).toBe(2);
    expect(second.tier).toBe("warn");
    expect(second.repetition).toBe("identical");
    expect(second.reminder).toMatch(/reminder \(warn\)/);
    expect(second.reminder).toContain("read");

    const third = guard.check("read", args);
    expect(third.allowed).toBe(true);
    expect(third.count).toBe(3);
    expect(third.tier).toBe("escalate");
    expect(third.reminder).toMatch(/warning \(escalate\)/);
    expect(third.reminder).toContain("a.ts");

    const fourth = guard.check("read", args);
    expect(fourth.allowed).toBe(false);
    expect(fourth.tier).toBe("block");
    expect(fourth.kind).toBe("identical");
    expect(fourth.count).toBe(4);
  });

  it("resets the ladder when arguments change", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    guard.check("read", { path: "a" });
    expect(guard.check("read", { path: "a" }).tier).toBe("warn");
    const switched = guard.check("read", { path: "b" });
    expect(switched.allowed).toBe(true);
    expect(switched.count).toBe(1);
    expect(switched.tier).toBeUndefined();
  });

  it("resets the ladder on resetOnUserMessage", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    guard.check("read", { path: "a" });
    expect(guard.check("read", { path: "a" }).tier).toBe("warn");
    guard.resetOnUserMessage();
    const afterReset = guard.check("read", { path: "a" });
    expect(afterReset.count).toBe(1);
    expect(afterReset.tier).toBeUndefined();
  });

  it("disables tiers when the kill threshold is too low or tiers are 0", () => {
    const tight = createToolLoopGuard({ killIdenticalAt: 2 });
    expect(tight.check("read", { path: "a" }).tier).toBeUndefined();
    const blocked = tight.check("read", { path: "a" });
    expect(blocked.allowed).toBe(false);
    expect(blocked.tier).toBe("block");

    const off = createToolLoopGuard({
      killIdenticalAt: 5,
      warnIdenticalAt: 0,
      escalateIdenticalAt: 0,
    });
    for (let i = 1; i <= 4; i += 1) {
      const verdict = off.check("read", { path: "a" });
      expect(verdict.allowed).toBe(true);
      expect(verdict.tier).toBeUndefined();
    }
    expect(off.check("read", { path: "a" }).allowed).toBe(false);
  });

  it("drops tiers that collide with the hard kill threshold", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 3,
      warnIdenticalAt: 3,
      escalateIdenticalAt: 3,
    });
    expect(guard.check("read", { path: "a" }).tier).toBeUndefined();
    expect(guard.check("read", { path: "a" }).tier).toBeUndefined();
    expect(guard.check("read", { path: "a" }).allowed).toBe(false);
  });

  it("truncates long argument previews in the escalate reminder", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    const args = { path: "x".repeat(400) };
    guard.check("read", args);
    guard.check("read", args);
    const third = guard.check("read", args);
    expect(third.tier).toBe("escalate");
    expect(third.reminder).toContain("…");
    expect(third.reminder!.length).toBeLessThan(400);
  });

  it("supports a tiered same-tool window when configured", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 4,
      warnSameToolAt: 2,
      escalateSameToolAt: 3,
      sameToolWindow: 6,
    });
    expect(guard.check("read", { i: 1 }).tier).toBeUndefined();
    expect(guard.check("write", { i: 2 }).tier).toBeUndefined();
    const warn = guard.check("read", { i: 3 });
    expect(warn.allowed).toBe(true);
    expect(warn.tier).toBe("warn");
    expect(warn.repetition).toBe("same-tool");
    const escalate = guard.check("read", { i: 4 });
    expect(escalate.allowed).toBe(true);
    expect(escalate.tier).toBe("escalate");
    expect(escalate.reminder).toContain("read");
    const blocked = guard.check("read", { i: 5 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.kind).toBe("same-tool");
    expect(blocked.tier).toBe("block");
  });

  it("keeps same-tool tiers disabled by default", () => {
    const guard = createToolLoopGuard({
      killIdenticalAt: 100,
      killSameToolAt: 4,
      sameToolWindow: 6,
    });
    const verdict = guard.check("read", { i: 1 });
    expect(verdict.allowed).toBe(true);
    expect(verdict.tier).toBeUndefined();
  });

  it("does not break the legacy allowed/count contract on warn and escalate", () => {
    const guard = createToolLoopGuard({ killIdenticalAt: 4 });
    const args = { q: "same" };
    const r1 = guard.check("search", args);
    const r2 = guard.check("search", args);
    const r3 = guard.check("search", args);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(true);
    expect([r1.count, r2.count, r3.count]).toEqual([1, 2, 3]);
  });
});
