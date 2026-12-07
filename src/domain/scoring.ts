/** Percent of steps done correctly. 5 of 6 is 83, matching the database. */
export function scorePercent(correct: number, total: number): number {
  if (
    !Number.isInteger(correct) ||
    !Number.isInteger(total) ||
    total <= 0 ||
    correct < 0 ||
    correct > total
  ) {
    throw new Error(`Invalid score: ${correct} of ${total}`);
  }
  return Math.round((correct * 100) / total);
}

export function scoreLine(correct: number, total: number): string {
  return `${correct} of ${total} · ${scorePercent(correct, total)}%`;
}

/** Inclusive of the exact end of the window. */
export function editWindowOpen(submittedAt: Date, now: Date, windowMinutes: number): boolean {
  return submittedAt.getTime() + windowMinutes * 60_000 >= now.getTime();
}

export type LiveItem = {
  id: number;
  body: string;
  sortOrder: number;
  isActive: boolean;
  archived: boolean;
};

export type SnapshotItem = {
  checklistItemId: number;
  body: string;
  sortOrder: number;
  isCorrect: boolean;
};

export type ScoreSnapshot = {
  items: SnapshotItem[];
  correct: number;
  total: number;
  percent: number;
};

export function activeItems(items: readonly LiveItem[]): LiveItem[] {
  return items
    .filter((item) => item.isActive && !item.archived)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

/** Freeze the steps that are turned on right now. Later edits do not change this copy. */
export function snapshotFromLive(
  items: readonly LiveItem[],
  correctIds: ReadonlySet<number>,
): ScoreSnapshot {
  const active = activeItems(items);
  if (active.length === 0) {
    throw new Error("No steps are turned on for this skill.");
  }
  const snap: SnapshotItem[] = active.map((item) => ({
    checklistItemId: item.id,
    body: item.body,
    sortOrder: item.sortOrder,
    isCorrect: correctIds.has(item.id),
  }));
  const correct = snap.filter((item) => item.isCorrect).length;
  return {
    items: snap,
    correct,
    total: snap.length,
    percent: scorePercent(correct, snap.length),
  };
}

/** Change only which steps were correct. Wording and which steps count stay frozen. */
export function rescoreSnapshot(
  items: readonly SnapshotItem[],
  correctIds: ReadonlySet<number>,
): ScoreSnapshot {
  const next = items.map((item) => ({
    ...item,
    isCorrect: correctIds.has(item.checklistItemId),
  }));
  const correct = next.filter((item) => item.isCorrect).length;
  return {
    items: next,
    correct,
    total: next.length,
    percent: scorePercent(correct, next.length),
  };
}

export function sameIdSet(left: readonly number[], right: readonly number[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  if (rightSet.size !== right.length) return false;
  return left.every((id) => rightSet.has(id));
}
