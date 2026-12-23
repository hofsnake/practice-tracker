/**
 * Every cut-off used for the red flags and the status counts lives here.
 * Change a number, run the tests, and the whole app follows. Nothing else hardcodes these.
 * Chosen Dec 9, 2026 as sensible starting points. Reagan can tune them after she sees real data.
 * The second red flag was redefined Dec 23, 2026: not hitting 100% consistently.
 */
export const THRESHOLDS = {
  /** "Recent performance" is the average of this many most recent attempts at one skill. */
  recentWindow: 3,

  /** Never reached 100%, at least this many attempts, and the recent average is below the line: "struggling". */
  struggling: { minAttempts: 2, recentAverageBelow: 70 },

  /** More than this many attempts at one skill without ever reaching 100% is flagged. */
  manyAttemptsWithout100: 5,

  /**
   * "Not hitting 100% consistently": the student has scored 100% on this skill at least once,
   * and at least `minBelow100` of their most recent up-to-`recentWindow` attempts on that skill
   * are below 100%. Example that should flag: 100, 80, 100, 90, 100, 90.
   */
  inconsistentAfter100: { recentWindow: 5, minBelow100: 2 },

  /**
   * "Keeps missing a step": the student has been scored on that step at least `minScored` times,
   * the most recent time was a miss, and at least `missRate` of their last `window` tries were misses.
   * No more than `maxPerSkill` of these are shown for one skill.
   */
  consistentStepMiss: { minScored: 3, window: 4, missRate: 0.75, maxPerSkill: 3 },

  /** Class step analysis: steps scored fewer times than this are left out of the ranking (too little to go on). */
  classStepMinScored: 3,
  /** Class step analysis: how many of the most-missed steps to chart at once. */
  classStepShow: 12,

  /** Overview: how many "students to check" to list before "show all". */
  attentionListShow: 10,

  /** Practice-frequency chart: use daily columns up to this many days, weekly columns beyond that. */
  dailyColumnsMaxDays: 42,
} as const;

export type Thresholds = typeof THRESHOLDS;
