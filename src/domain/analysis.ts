import { THRESHOLDS } from "./thresholds";

/**
 * Where one student stands on one skill.
 * solid: reached 100% and has held up.   dropped: reached 100% but scores fell afterwards.
 * working: practicing, not at 100% yet, not in trouble.   struggling: not at 100% and scores are low or it is taking many tries.
 * not-practiced: no attempts at all.
 */
export type SkillStatus = "solid" | "dropped" | "working" | "struggling" | "not-practiced";

export type StatusCounts = Record<SkillStatus, number>;

export function emptyCounts(): StatusCounts {
  return { solid: 0, dropped: 0, working: 0, struggling: 0, "not-practiced": 0 };
}

export type ScoreAnalysis = {
  attempts: number;
  firstPercent: number | null;
  latestPercent: number | null;
  /** Average of the last `recentWindow` attempts, rounded to a whole percent. */
  recentAverage: number | null;
  reached100: boolean;
  attemptsTo100: number | null;
  /** Set when the student hit 100% and then slipped. */
  dropped: { atAttempt: number; attemptsAfter: number; averageAfter: number } | null;
  /** True when the student is not at 100% and the recent scores are low. */
  lowAverage: boolean;
  /** True when the student has made more than the allowed number of attempts without 100%. */
  manyWithout100: boolean;
  status: SkillStatus;
};

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** `percents` must be in the order the attempts were made (oldest first). */
export function analyzeScores(percents: readonly number[]): ScoreAnalysis {
  const t = THRESHOLDS;
  const attempts = percents.length;
  if (attempts === 0) {
    return {
      attempts: 0,
      firstPercent: null,
      latestPercent: null,
      recentAverage: null,
      reached100: false,
      attemptsTo100: null,
      dropped: null,
      lowAverage: false,
      manyWithout100: false,
      status: "not-practiced",
    };
  }

  const recentAverage = Math.round(mean(percents.slice(-t.recentWindow)));
  const firstIndex = percents.indexOf(100);
  const reached100 = firstIndex !== -1;

  let dropped: ScoreAnalysis["dropped"] = null;
  if (reached100) {
    const lastIndex = percents.lastIndexOf(100);
    const after = percents.slice(lastIndex + 1);
    if (after.length >= t.droppedAfter100.minAttemptsAfter) {
      const averageAfter = mean(after.slice(-t.recentWindow));
      if (averageAfter < t.droppedAfter100.averageBelow) {
        dropped = { atAttempt: lastIndex + 1, attemptsAfter: after.length, averageAfter: Math.round(averageAfter) };
      }
    }
  }

  const lowAverage =
    !reached100 && attempts >= t.struggling.minAttempts && recentAverage < t.struggling.recentAverageBelow;
  const manyWithout100 = !reached100 && attempts > t.manyAttemptsWithout100;

  let status: SkillStatus;
  if (reached100) status = dropped ? "dropped" : "solid";
  else if (lowAverage || manyWithout100) status = "struggling";
  else status = "working";

  return {
    attempts,
    firstPercent: percents[0],
    latestPercent: percents[attempts - 1],
    recentAverage,
    reached100,
    attemptsTo100: reached100 ? firstIndex + 1 : null,
    dropped,
    lowAverage,
    manyWithout100,
    status,
  };
}

export type StepMiss = {
  checklistItemId: number;
  body: string;
  missedInWindow: number;
  windowSize: number;
  timesScored: number;
};

/**
 * `history` is every time one student was scored on one step, oldest first (true = done correctly).
 * Returns the miss summary when the step is a repeat problem, otherwise null.
 */
export function consistentMiss(
  history: readonly boolean[],
): { missedInWindow: number; windowSize: number } | null {
  const rule = THRESHOLDS.consistentStepMiss;
  if (history.length < rule.minScored) return null;
  if (history[history.length - 1]) return null;
  const windowed = history.slice(-rule.window);
  const missed = windowed.filter((ok) => !ok).length;
  if (missed / windowed.length < rule.missRate) return null;
  return { missedInWindow: missed, windowSize: windowed.length };
}

export function statusLabel(status: SkillStatus): string {
  switch (status) {
    case "solid":
      return "Reached 100%";
    case "dropped":
      return "Hit 100%, then dropped";
    case "working":
      return "Still working";
    case "struggling":
      return "Struggling";
    case "not-practiced":
      return "Hasn't practiced";
  }
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** One plain sentence for a set of counts, always showing the "haven't practiced" group by itself. */
export function summaryLine(counts: StatusCounts): string {
  const reached = counts.solid + counts.dropped;
  const practicing = counts.working + counts.struggling;
  const parts = [
    `${reached} reached 100%${counts.dropped > 0 ? ` (${counts.dropped} dropped since)` : ""}`,
    `${practicing} practicing, not at 100%${counts.struggling > 0 ? ` (${counts.struggling} struggling)` : ""}`,
    `${counts["not-practiced"]} ${plural(counts["not-practiced"], "hasn't", "haven't")} practiced`,
  ];
  return parts.join(" · ");
}
