import { consistentMiss, emptyCounts, type StatusCounts } from "./analysis";
import { buildClassReport, buildStudentReport } from "./reports";
import type { CatalogSkill, ClassReport, PracticeSkill, StudentReport } from "./reports";
import { scorePercent } from "./scoring";
import { THRESHOLDS } from "./thresholds";

export type FlagKind = "dropped" | "many-attempts" | "low-average" | "step-miss";

export type Flag = {
  kind: FlagKind;
  skillId: number;
  skillLabel: string;
  text: string;
};

const FLAG_ORDER: Record<FlagKind, number> = { dropped: 0, "many-attempts": 1, "low-average": 2, "step-miss": 3 };

function attemptsWord(n: number): string {
  return n === 1 ? "1 attempt" : `${n} attempts`;
}

export type StudentInsights = {
  report: StudentReport;
  /** Red flags across every skill, most serious first. */
  flags: Flag[];
  skillsPracticed: number;
  skillsAvailable: number;
};

export function buildStudentInsights(
  student: { id: number; studentNumber: string; archived: boolean },
  practices: readonly PracticeSkill[],
  catalog: readonly CatalogSkill[],
): StudentInsights {
  const report = buildStudentReport(student, practices, catalog);
  const t = THRESHOLDS;

  // Every time this student was scored on each step, oldest first, grouped by skill.
  const mine = practices
    .filter((row) => row.studentId === student.id && !row.deletedAt)
    .slice()
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.attemptId - b.attemptId);
  const stepHistory = new Map<number, Map<number, { body: string; history: boolean[] }>>();
  for (const row of mine) {
    const bySkill = stepHistory.get(row.skillId) ?? new Map();
    for (const item of row.items) {
      const entry = bySkill.get(item.checklistItemId) ?? { body: item.body, history: [] };
      entry.body = item.body;
      entry.history.push(item.isCorrect);
      bySkill.set(item.checklistItemId, entry);
    }
    stepHistory.set(row.skillId, bySkill);
  }

  const flags: Flag[] = [];
  for (const skill of report.skills) {
    if (skill.hidden) continue;
    const a = skill.analysis;
    const base = { skillId: skill.skillId, skillLabel: skill.label };
    const recentCount = Math.min(t.recentWindow, a.attempts);

    if (a.dropped) {
      const used = Math.min(t.recentWindow, a.dropped.attemptsAfter);
      flags.push({
        ...base,
        kind: "dropped",
        text: `Last scored 100% on attempt ${a.dropped.atAttempt}, then averaged ${a.dropped.averageAfter}% over the last ${attemptsWord(used)} since.`,
      });
    }
    if (a.manyWithout100) {
      flags.push({
        ...base,
        kind: "many-attempts",
        text: `${attemptsWord(a.attempts)} and still no 100%. The last ${attemptsWord(recentCount)} averaged ${a.recentAverage}%.`,
      });
    } else if (a.lowAverage) {
      flags.push({
        ...base,
        kind: "low-average",
        text: `No 100% yet, and the last ${attemptsWord(recentCount)} averaged ${a.recentAverage}%.`,
      });
    }

    const misses: { text: string; missed: number }[] = [];
    for (const [, step] of stepHistory.get(skill.skillId) ?? []) {
      const miss = consistentMiss(step.history);
      if (!miss) continue;
      misses.push({
        missed: miss.missedInWindow,
        text: `Keeps missing "${step.body}" (missed ${miss.missedInWindow} of the last ${miss.windowSize} times).`,
      });
    }
    misses
      .sort((x, y) => y.missed - x.missed)
      .slice(0, t.consistentStepMiss.maxPerSkill)
      .forEach((miss) => flags.push({ ...base, kind: "step-miss", text: miss.text }));
  }
  flags.sort((a, b) => FLAG_ORDER[a.kind] - FLAG_ORDER[b.kind]);

  return {
    report,
    flags,
    skillsPracticed: report.skills.filter((skill) => !skill.hidden).length,
    skillsAvailable: report.skills.filter((skill) => !skill.hidden).length + report.notPracticed.length,
  };
}

export type StudentGroup = "not-started" | "needs-attention" | "practicing";

export type StudentSummary = {
  id: number;
  studentNumber: string;
  practices: number;
  skillsPracticed: number;
  flags: Flag[];
  group: StudentGroup;
};

export type TimelinePoint = {
  /** Milliseconds since 1970. */
  t: number;
  /** Students who have practiced this skill at least once by this time. */
  practiced: number;
  /** Students who have scored 100% on this skill at least once by this time. */
  reached100: number;
};

export type ActivityBucket = { key: string; label: string; count: number };

export type ClassInsights = {
  report: ClassReport;
  students: StudentSummary[];
  groups: { notStarted: number; needsAttention: number; practicing: number };
  /** Totals across all skills: how many students are in each status, counting every student-skill pair once. */
  pairCounts: StatusCounts;
  timelines: Record<number, TimelinePoint[]>;
  activity: ActivityBucket[];
  activityUnit: "day" | "week";
  totalPractices: number;
};

function dayKey(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}

function dayNumber(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function dayLabel(num: number): string {
  const date = new Date(num * 86_400_000);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

export function buildActivity(
  isoTimes: readonly string[],
  timeZone: string,
): { unit: "day" | "week"; buckets: ActivityBucket[] } {
  if (isoTimes.length === 0) return { unit: "day", buckets: [] };
  const days = isoTimes.map((iso) => dayNumber(dayKey(iso, timeZone)));
  const first = Math.min(...days);
  const last = Math.max(...days);
  const weekly = last - first + 1 > THRESHOLDS.dailyColumnsMaxDays;
  const bucketOf = (day: number) => (weekly ? Math.floor((day + 3) / 7) : day);
  const counts = new Map<number, number>();
  for (const day of days) counts.set(bucketOf(day), (counts.get(bucketOf(day)) ?? 0) + 1);
  const buckets: ActivityBucket[] = [];
  for (let b = bucketOf(first); b <= bucketOf(last); b += 1) {
    const startDay = weekly ? b * 7 - 3 : b;
    buckets.push({ key: String(b), label: dayLabel(startDay), count: counts.get(b) ?? 0 });
  }
  return { unit: weekly ? "week" : "day", buckets };
}

export function buildClassInsights(
  students: readonly { id: number; studentNumber: string; archived: boolean }[],
  practices: readonly PracticeSkill[],
  catalog: readonly CatalogSkill[],
  timeZone = "UTC",
): ClassInsights {
  const report = buildClassReport(students, practices, catalog);
  const active = students.filter((student) => !student.archived);
  const activeIds = new Set(active.map((student) => student.id));
  const live = practices.filter((row) => !row.deletedAt && activeIds.has(row.studentId));

  const summaries: StudentSummary[] = active
    .slice()
    .sort((a, b) => a.studentNumber.localeCompare(b.studentNumber, undefined, { numeric: true }))
    .map((student) => {
      const insights = buildStudentInsights(student, practices, catalog);
      const count = live.filter((row) => row.studentId === student.id).length;
      const group: StudentGroup = count === 0 ? "not-started" : insights.flags.length > 0 ? "needs-attention" : "practicing";
      return {
        id: student.id,
        studentNumber: student.studentNumber,
        practices: count,
        skillsPracticed: insights.skillsPracticed,
        flags: insights.flags,
        group,
      };
    });

  const groups = {
    notStarted: summaries.filter((s) => s.group === "not-started").length,
    needsAttention: summaries.filter((s) => s.group === "needs-attention").length,
    practicing: summaries.filter((s) => s.group === "practicing").length,
  };

  const pairCounts = emptyCounts();
  for (const skill of report.skills) {
    if (skill.hidden) continue;
    for (const key of Object.keys(pairCounts) as (keyof StatusCounts)[]) pairCounts[key] += skill.counts[key];
  }

  // Cumulative class progress per skill.
  const timelines: Record<number, TimelinePoint[]> = {};
  const bySkill = new Map<number, PracticeSkill[]>();
  for (const row of live) {
    const list = bySkill.get(row.skillId) ?? [];
    list.push(row);
    bySkill.set(row.skillId, list);
  }
  for (const [skillId, rows] of bySkill) {
    const ordered = rows
      .slice()
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.attemptId - b.attemptId);
    const firstSeen = new Set<number>();
    const firstHundred = new Set<number>();
    const points: TimelinePoint[] = [];
    for (const row of ordered) {
      let changed = false;
      if (!firstSeen.has(row.studentId)) {
        firstSeen.add(row.studentId);
        changed = true;
      }
      if (scorePercent(row.correct, row.total) === 100 && !firstHundred.has(row.studentId)) {
        firstHundred.add(row.studentId);
        changed = true;
      }
      if (changed) {
        points.push({ t: new Date(row.submittedAt).getTime(), practiced: firstSeen.size, reached100: firstHundred.size });
      }
    }
    timelines[skillId] = points;
  }

  const activity = buildActivity(
    live.map((row) => row.submittedAt),
    timeZone,
  );

  return {
    report,
    students: summaries,
    groups,
    pairCounts,
    timelines,
    activity: activity.buckets,
    activityUnit: activity.unit,
    totalPractices: live.length,
  };
}

