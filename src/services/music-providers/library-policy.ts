export const LIBRARY_REVALIDATE_MS = 15 * 60_000;
export const LIBRARY_CHANGES_MS = 5 * 60_000;
export const LIBRARY_GC_MS = 60 * 60_000;

export function retryLibraryDelay(failures: number): number {
  return Math.min(15, 2 ** Math.max(0, failures - 1)) * 60_000;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) {
    return false;
  }
  if (aIsArray) {
    const listB = b as unknown[];
    if (a.length !== listB.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!sameValue(a[i], listB[i])) {
        return false;
      }
    }
    return true;
  }

  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  let countA = 0;
  for (const key of Object.keys(recordA)) {
    const valueA = recordA[key];
    if (valueA === undefined) {
      continue;
    }
    countA++;
    if (!sameValue(valueA, recordB[key])) {
      return false;
    }
  }
  let countB = 0;
  for (const key of Object.keys(recordB)) {
    if (recordB[key] !== undefined) {
      countB++;
    }
  }
  return countA === countB;
}

export function reuseLibraryItems<T extends { id: string }>(previous: readonly T[], next: T[]): T[] {
  const old = new Map(previous.map((item) => [item.id, item]));
  let unchanged = previous.length === next.length;
  const result = next.map((item, index) => {
    const before = old.get(item.id);
    const same = before !== undefined && sameValue(before, item);
    const value = same ? before : item;
    unchanged &&= value === previous[index];
    return value;
  });
  return unchanged ? (previous as T[]) : result;
}
