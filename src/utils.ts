/**
 * Shared utilities: wildcard matching and JSON canonicalization.
 */

/** Convert a simple glob (`*` only) into a case-sensitive RegExp. */
export function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
  return new RegExp(`^${escaped.replaceAll("*", ".*")}$`);
}

/** Case-insensitive model / name matching against a list of wildcards. */
export function wildcardMatch(value: string, patterns: string[]): boolean {
  if (!patterns.length) return true;
  return patterns.some((pattern) => {
    const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
    const re = new RegExp(`^${escaped.replaceAll("*", ".*")}$`, "i");
    return re.test(value);
  });
}

/** True only for plain objects (`{}` / `Object.create(null)`), not class instances. */
function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively sort plain-object keys so argument identity ignores key order.
 * Non-plain objects (Date, RegExp, class instances, ...) are kept as-is so
 * JSON.stringify can still use their toJSON / own serialization instead of
 * collapsing every instance to `{}`. Cycles become the marker "[Circular]".
 */
export function sortJsonValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const out = value.map((item) => sortJsonValue(item, seen));
    seen.delete(value);
    return out;
  }
  if (value !== null && typeof value === "object" && isPlainObject(value)) {
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    const record = value as Record<string, unknown>;
    // Null-prototype target so keys like "__proto__" stay own data properties.
    const sorted: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortJsonValue(record[key], seen);
    }
    seen.delete(value);
    return sorted;
  }
  return value;
}

/** Stable string form of tool arguments (key-order independent). */
export function canonicalizeToolArgs(args: unknown): string {
  try {
    const serialized = JSON.stringify(sortJsonValue(args));
    return serialized === undefined ? "undefined" : serialized;
  } catch {
    return String(args);
  }
}

/** Count non-overlapping occurrences of `needle` inside `haystack`. */
export function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const at = haystack.indexOf(needle, from);
    if (at < 0) break;
    count += 1;
    from = at + needle.length;
  }
  return count;
}
