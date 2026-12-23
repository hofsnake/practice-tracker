import { analyzeScores, emptyCounts, type ScoreAnalysis, type StatusCounts } from "./analysis";
import { scorePercent } from "./scoring";

export type TrendLabel =
  | "Not enough attempts yet"
  | "Improving"
  | "Holding steady"
  | "Going down";

/** Least-squares slope of percent vs attempt order. Null when there is only one score. */
export function trendSlope(percents: readonly number[]): number | null {
  const n = percents.length;
  if (n < 2) return null;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  percents.forEach((y, x) => {
    sumX += x;
    sumY += y;
    sumXY += x * y;
    sumXX += x * x;
  });
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) return 0;
  return (n * sumXY - sumX * sumY) / denom;
}

export function trendLabel(percents: readonly number[]): TrendLabel {
  const slope = trendSlope(percents);
  if (slope === null) return "Not enough attempts yet";
  if (slope >= 3) return "Improving";
  if (slope <= -3) return "Going down";
  return "Holding steady";
}

/** Attempts up to and including the first 100%, or null if they never got there. */
export function attemptsToReach100(percents: readonly number[]): number | null {
  const index = percents.indexOf(100);
  return index === -1 ? null : index + 1;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2;
  return sorted[mid];
}

export function skillLabel(parent: string | null | undefined, name: string): string {
  return parent ? `${parent} · ${name}` : name;
}

export type PracticeItem = {
  checklistItemId: number;
  body: string;
  sortOrder: number;
  isCorrect: boolean;
};

export type PracticeSkill = {
  attemptId: number;
  attemptSkillId: number;
  studentId: number;
  studentNumber: string;
  studentArchived: boolean;
  submittedAt: string;
  deletedAt: string | null;
  skillId: number;
  skillNameSnapshot: string;
  parentNameSnapshot: string | null;
  currentSkillName: string | null;
  currentParentName: string | null;
  skillArchived: boolean;
  parentArchived: boolean;
  correct: number;
  total: number;
  items: PracticeItem[];
};

export type CatalogSkill = {
  id: number;
  name: string;
  parentId: number | null;
  parentName: string | null;
  sortOrder: number;
  parentSortOrder: number;
  archived: boolean;
  parentArchived: boolean;
  activeItemCount: number;
  inactiveItemCount: number;
  removedItemCount: number;
};

export function isScorable(skill: CatalogSkill): boolean {
  return !skill.archived && !skill.parentArchived && skill.activeItemCount > 0;
}

export type StudentAttemptView = {
  attemptId: number;
  attemptSkillId: number;
  submittedAt: string;
  correct: number;
  total: number;
  percent: number;
  items: PracticeItem[];
};

export type StudentSkillView = {
  skillId: number;
  label: string;
  hidden: boolean;
  attempts: StudentAttemptView[];
  firstPercent: number | null;
  latestPercent: number | null;
  trend: TrendLabel;
  attemptsTo100: number | null;
  /** Oldest first. Used for the score-over-time chart. */
  history: { attemptId: number; submittedAt: string; percent: number }[];
  /** Consistency numbers: recent average, status, drop after 100%. */
  analysis: ScoreAnalysis;
};

export type StudentReport = {
  studentId: number;
  studentNumber: string;
  archived: boolean;
  skills: StudentSkillView[];
  notPracticed: { skillId: number; label: string }[];
};

export type MissedStep = {
  skillId: number;
  label: string;
  checklistItemId: number;
  body: string;
  timesScored: number;
  timesMissed: number;
  missPercent: number;
};

export type ClassSkillStat = {
  skillId: number;
  label: string;
  name: string;
  parentId: number | null;
  parentName: string | null;
  hidden: boolean;
  timesPracticed: number;
  studentCount: number;
  reached100: number;
  classSize: number;
  attemptsTo100: { attempts: number; students: number }[];
  medianAttemptsTo100: number | null;
  /** How many students are in each status for this skill. The five counts add up to classSize. */
  counts: StatusCounts;
  /** Class average of each practicing student's recent average. Null when nobody practiced. */
  recentAverage: number | null;
};

export type ClassReport = {
  classSize: number;
  skills: ClassSkillStat[];
  missed: MissedStep[];
};

function orderTuple(skill: CatalogSkill | undefined, id: number): [number, number, number, number] {
  if (!skill) return [1, 0, 0, id];
  if (skill.parentId == null) return [0, skill.sortOrder, -1, skill.id];
  return [0, skill.parentSortOrder, skill.sortOrder, skill.id];
}

function compareIds(a: number, b: number, catalogById: Map<number, CatalogSkill>): number {
  const left = orderTuple(catalogById.get(a), a);
  const right = orderTuple(catalogById.get(b), b);
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

export function buildStudentReport(
  student: { id: number; studentNumber: string; archived: boolean },
  practices: readonly PracticeSkill[],
  catalog: readonly CatalogSkill[],
): StudentReport {
  const catalogById = new Map(catalog.map((skill) => [skill.id, skill]));
  const bySkill = new Map<number, PracticeSkill[]>();
  for (const row of practices) {
    if (row.studentId !== student.id || row.deletedAt) continue;
    const list = bySkill.get(row.skillId) ?? [];
    list.push(row);
    bySkill.set(row.skillId, list);
  }

  const skillIds = new Set<number>([
    ...bySkill.keys(),
    ...catalog.filter(isScorable).map((skill) => skill.id),
  ]);
  const ordered = [...skillIds].sort((a, b) => compareIds(a, b, catalogById));

  const skills: StudentSkillView[] = [];
  const notPracticed: { skillId: number; label: string }[] = [];

  for (const skillId of ordered) {
    const meta = catalogById.get(skillId);
    const rows = (bySkill.get(skillId) ?? [])
      .slice()
      .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.attemptId - b.attemptId);
    const label = meta
      ? skillLabel(meta.parentName, meta.name)
      : skillLabel(rows[0]?.parentNameSnapshot, rows[0]?.skillNameSnapshot ?? `Skill ${skillId}`);
    if (rows.length === 0) {
      if (meta && isScorable(meta)) notPracticed.push({ skillId, label });
      continue;
    }
    const chronological = rows.map((row) => scorePercent(row.correct, row.total));
    skills.push({
      skillId,
      label,
      hidden: meta ? meta.archived || meta.parentArchived : true,
      attempts: rows
        .slice()
        .reverse()
        .map((row) => ({
          attemptId: row.attemptId,
          attemptSkillId: row.attemptSkillId,
          submittedAt: row.submittedAt,
          correct: row.correct,
          total: row.total,
          percent: scorePercent(row.correct, row.total),
          items: row.items
            .slice()
            .sort((a, b) => a.sortOrder - b.sortOrder || a.checklistItemId - b.checklistItemId),
        })),
      firstPercent: chronological[0] ?? null,
      latestPercent: chronological[chronological.length - 1] ?? null,
      trend: trendLabel(chronological),
      attemptsTo100: attemptsToReach100(chronological),
      history: rows.map((row, index) => ({
        attemptId: row.attemptId,
        submittedAt: row.submittedAt,
        percent: chronological[index],
      })),
      analysis: analyzeScores(chronological),
    });
  }

  return {
    studentId: student.id,
    studentNumber: student.studentNumber,
    archived: student.archived,
    skills,
    notPracticed,
  };
}

export function buildClassReport(
  students: readonly { id: number; archived: boolean }[],
  practices: readonly PracticeSkill[],
  catalog: readonly CatalogSkill[],
): ClassReport {
  const activeStudents = new Set(students.filter((student) => !student.archived).map((student) => student.id));
  const catalogById = new Map(catalog.map((skill) => [skill.id, skill]));
  const live = practices.filter((row) => !row.deletedAt && activeStudents.has(row.studentId));
  const bySkill = new Map<number, PracticeSkill[]>();
  for (const row of live) {
    const list = bySkill.get(row.skillId) ?? [];
    list.push(row);
    bySkill.set(row.skillId, list);
  }

  const skillIds = new Set<number>([
    ...bySkill.keys(),
    ...catalog.filter(isScorable).map((skill) => skill.id),
  ]);

  const skills: ClassSkillStat[] = [...skillIds]
    .sort((a, b) => compareIds(a, b, catalogById))
    .map((skillId) => {
      const meta = catalogById.get(skillId);
      const rows = bySkill.get(skillId) ?? [];
      const label = meta
        ? skillLabel(meta.parentName, meta.name)
        : skillLabel(rows[0]?.parentNameSnapshot, rows[0]?.skillNameSnapshot ?? `Skill ${skillId}`);
      const byStudent = new Map<number, PracticeSkill[]>();
      for (const row of rows) {
        const list = byStudent.get(row.studentId) ?? [];
        list.push(row);
        byStudent.set(row.studentId, list);
      }
      const to100: number[] = [];
      const counts = emptyCounts();
      const recents: number[] = [];
      for (const studentRows of byStudent.values()) {
        const chronological = studentRows
          .slice()
          .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.attemptId - b.attemptId)
          .map((row) => scorePercent(row.correct, row.total));
        const taken = attemptsToReach100(chronological);
        if (taken !== null) to100.push(taken);
        const analysis = analyzeScores(chronological);
        counts[analysis.status] += 1;
        if (analysis.recentAverage !== null) recents.push(analysis.recentAverage);
      }
      counts["not-practiced"] = Math.max(0, activeStudents.size - byStudent.size);
      const spread = new Map<number, number>();
      for (const taken of to100) spread.set(taken, (spread.get(taken) ?? 0) + 1);
      return {
        skillId,
        label,
        name: meta?.name ?? rows[0]?.skillNameSnapshot ?? `Skill ${skillId}`,
        parentId: meta?.parentId ?? null,
        parentName: meta?.parentName ?? rows[0]?.parentNameSnapshot ?? null,
        hidden: meta ? meta.archived || meta.parentArchived : true,
        timesPracticed: rows.length,
        studentCount: byStudent.size,
        reached100: to100.length,
        classSize: activeStudents.size,
        attemptsTo100: [...spread.entries()]
          .map(([attempts, count]) => ({ attempts, students: count }))
          .sort((a, b) => a.attempts - b.attempts),
        medianAttemptsTo100: median(to100),
        counts,
        recentAverage: recents.length === 0 ? null : Math.round(recents.reduce((a, b) => a + b, 0) / recents.length),
      };
    });

  const missedMap = new Map<number, MissedStep>();
  const ordered = live
    .slice()
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.attemptId - b.attemptId);
  for (const row of ordered) {
    const meta = catalogById.get(row.skillId);
    const label = meta
      ? skillLabel(meta.parentName, meta.name)
      : skillLabel(row.parentNameSnapshot, row.skillNameSnapshot);
    for (const item of row.items) {
      const existing = missedMap.get(item.checklistItemId);
      const timesScored = (existing?.timesScored ?? 0) + 1;
      const timesMissed = (existing?.timesMissed ?? 0) + (item.isCorrect ? 0 : 1);
      missedMap.set(item.checklistItemId, {
        skillId: row.skillId,
        label,
        checklistItemId: item.checklistItemId,
        body: item.body,
        timesScored,
        timesMissed,
        missPercent: scorePercent(timesMissed, timesScored),
      });
    }
  }

  const missed = [...missedMap.values()].sort(
    (a, b) => b.timesMissed - a.timesMissed || b.missPercent - a.missPercent || a.label.localeCompare(b.label),
  );

  return { classSize: activeStudents.size, skills, missed };
}
