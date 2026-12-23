import type { CatalogSkill, PracticeSkill } from "./reports";
import { buildClassReport, buildStudentReport } from "./reports";
import { statusLabel } from "./analysis";
import { scorePercent } from "./scoring";
import { THRESHOLDS } from "./thresholds";

export type Sheet = {
  name: string;
  rows: (string | number)[][];
};

export type ExportStudent = {
  id: number;
  studentNumber: string;
  archived: boolean;
  createdAt: string;
};

type ClockParts = { date: string; time: string };

function parts(iso: string, timeZone: string): ClockParts {
  const value = new Date(iso);
  return {
    date: new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value),
    time: new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
    }).format(value),
  };
}

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

function splitNames(parent: string | null, name: string): [string, string] {
  if (parent) return [parent, name];
  return [name, ""];
}

function itemHeaders(count: number): string[] {
  const columns: string[] = [];
  for (let index = 1; index <= count; index += 1) {
    columns.push(`Item ${index}`, `Item ${index} correct`);
  }
  return columns;
}

function sortedItems(row: PracticeSkill) {
  return row.items.slice().sort((a, b) => a.sortOrder - b.sortOrder || a.checklistItemId - b.checklistItemId);
}

function itemCells(row: PracticeSkill, count: number): (string | number)[] {
  const cells: (string | number)[] = [];
  const items = sortedItems(row);
  for (let index = 0; index < count; index += 1) {
    const item = items[index];
    cells.push(item ? item.body : "", item ? yesNo(item.isCorrect) : "");
  }
  return cells;
}

const ATTEMPT_LEAD = [
  "Practice id",
  "Submitted (UTC)",
  "Date",
  "Time",
  "Student number",
  "Student hidden",
  "Skill",
  "Sub-skill",
  "Current skill",
  "Current sub-skill",
  "Skill hidden",
  "Correct",
  "Out of",
  "Percent",
];

function attemptLead(row: PracticeSkill, timeZone: string): (string | number)[] {
  const when = parts(row.submittedAt, timeZone);
  const [skill, subSkill] = splitNames(row.parentNameSnapshot, row.skillNameSnapshot);
  const [currentSkill, currentSub] = row.currentSkillName
    ? splitNames(row.currentParentName, row.currentSkillName)
    : ["", ""];
  return [
    row.attemptId,
    row.submittedAt,
    when.date,
    when.time,
    row.studentNumber,
    yesNo(row.studentArchived),
    skill,
    subSkill,
    currentSkill,
    currentSub,
    yesNo(row.skillArchived || row.parentArchived),
    row.correct,
    row.total,
    scorePercent(row.correct, row.total),
  ];
}

function byTime(a: PracticeSkill, b: PracticeSkill): number {
  return (
    a.submittedAt.localeCompare(b.submittedAt) ||
    a.studentNumber.localeCompare(b.studentNumber, undefined, { numeric: true }) ||
    a.attemptId - b.attemptId ||
    a.attemptSkillId - b.attemptSkillId
  );
}

export function buildSheets(input: {
  students: readonly ExportStudent[];
  catalog: readonly CatalogSkill[];
  practices: readonly PracticeSkill[];
  timeZone: string;
}): Sheet[] {
  const { students, catalog, practices, timeZone } = input;
  const catalogById = new Map(catalog.map((skill) => [skill.id, skill]));
  const active = practices.filter((row) => !row.deletedAt).slice().sort(byTime);
  const removed = practices.filter((row) => row.deletedAt).slice().sort(byTime);
  const itemCount = active.reduce((max, row) => Math.max(max, row.items.length), 0);
  const removedItemCount = removed.reduce((max, row) => Math.max(max, row.items.length), 0);

  const attempts: Sheet = {
    name: "Attempts",
    rows: [
      [...ATTEMPT_LEAD, ...itemHeaders(itemCount)],
      ...active.map((row) => [...attemptLead(row, timeZone), ...itemCells(row, itemCount)]),
    ],
  };

  const removedSheet: Sheet = {
    name: "Removed attempts",
    rows: [
      [...ATTEMPT_LEAD, "Removed at (UTC)", ...itemHeaders(removedItemCount)],
      ...removed.map((row) => [
        ...attemptLead(row, timeZone),
        row.deletedAt ?? "",
        ...itemCells(row, removedItemCount),
      ]),
    ],
  };

  const steps: Sheet = {
    name: "Attempt steps",
    rows: [
      [
        "Practice id",
        "Submitted (UTC)",
        "Date",
        "Time",
        "Student number",
        "Student hidden",
        "Skill",
        "Sub-skill",
        "Step number",
        "Step",
        "Correct",
        "Removed",
      ],
    ],
  };
  for (const row of [...active, ...removed].sort(byTime)) {
    const when = parts(row.submittedAt, timeZone);
    const [skill, subSkill] = splitNames(row.parentNameSnapshot, row.skillNameSnapshot);
    sortedItems(row).forEach((item, index) => {
      steps.rows.push([
        row.attemptId,
        row.submittedAt,
        when.date,
        when.time,
        row.studentNumber,
        yesNo(row.studentArchived),
        skill,
        subSkill,
        index + 1,
        item.body,
        yesNo(item.isCorrect),
        yesNo(Boolean(row.deletedAt)),
      ]);
    });
  }

  const studentSkills: Sheet = {
    name: "Student skills",
    rows: [
      [
        "Student number",
        "Student hidden",
        "Skill",
        "Sub-skill",
        "Practices",
        "First percent",
        "Latest percent",
        "Trend",
        "Reached 100%",
        "Attempts to reach 100%",
        `Recent average (last ${THRESHOLDS.recentWindow})`,
        "Status",
      ],
    ],
  };
  const orderedStudents = students
    .slice()
    .sort((a, b) => a.studentNumber.localeCompare(b.studentNumber, undefined, { numeric: true }));
  for (const student of orderedStudents) {
    const report = buildStudentReport(
      { id: student.id, studentNumber: student.studentNumber, archived: student.archived },
      practices,
      catalog,
    );
    const rows = [
      ...report.skills.map((skill) => ({
        skillId: skill.skillId,
        practices: skill.attempts.length,
        first: skill.firstPercent,
        latest: skill.latestPercent,
        trend: skill.trend,
        reached: skill.attemptsTo100 !== null,
        taken: skill.attemptsTo100,
        recent: skill.analysis.recentAverage,
        status: statusLabel(skill.analysis.status),
      })),
      ...report.notPracticed.map((skill) => ({
        skillId: skill.skillId,
        practices: 0,
        first: null as number | null,
        latest: null as number | null,
        trend: "",
        reached: false,
        taken: null as number | null,
        recent: null as number | null,
        status: statusLabel("not-practiced"),
      })),
    ];
    for (const skill of rows) {
      const meta = catalogById.get(skill.skillId);
      const [parent, name] = meta ? splitNames(meta.parentName, meta.name) : ["", ""];
      studentSkills.rows.push([
        student.studentNumber,
        yesNo(student.archived),
        parent,
        name,
        skill.practices,
        skill.first ?? "",
        skill.latest ?? "",
        skill.trend,
        skill.practices === 0 ? "" : yesNo(skill.reached),
        skill.taken ?? "",
        skill.recent ?? "",
        skill.status,
      ]);
    }
  }

  const classReport = buildClassReport(students, practices, catalog);
  const classSummary: Sheet = {
    name: "Class summary",
    rows: [
      [
        "Skill",
        "Sub-skill",
        "Skill hidden",
        "Times practiced",
        "Students who practiced",
        "Students who reached 100%",
        "Class size",
        "Median attempts to reach 100%",
        "Reached 100% and holding",
        "Not hitting 100% consistently",
        "Practicing, not at 100%",
        "Struggling",
        "Haven't practiced",
        `Class recent average (last ${THRESHOLDS.recentWindow})`,
      ],
      ...classReport.skills.map((skill) => {
        const meta = catalogById.get(skill.skillId);
        const [parent, name] = meta
          ? splitNames(meta.parentName, meta.name)
          : splitNames(null, skill.label);
        return [
          parent,
          name,
          yesNo(skill.hidden),
          skill.timesPracticed,
          skill.studentCount,
          skill.reached100,
          skill.classSize,
          skill.medianAttemptsTo100 ?? "",
          skill.counts.solid,
          skill.counts.dropped,
          skill.counts.working,
          skill.counts.struggling,
          skill.counts["not-practiced"],
          skill.recentAverage ?? "",
        ];
      }),
    ],
  };

  const missed: Sheet = {
    name: "Missed steps",
    rows: [
      ["Skill", "Sub-skill", "Step", "Times scored", "Times missed", "Miss percent"],
      ...classReport.missed.map((step) => {
        const meta = catalogById.get(step.skillId);
        const [parent, name] = meta ? splitNames(meta.parentName, meta.name) : splitNames(null, step.label);
        return [parent, name, step.body, step.timesScored, step.timesMissed, step.missPercent];
      }),
    ],
  };

  const studentSheet: Sheet = {
    name: "Students",
    rows: [
      ["Student number", "Hidden", "Added (UTC)"],
      ...orderedStudents.map((student) => [
        student.studentNumber,
        yesNo(student.archived),
        student.createdAt,
      ]),
    ],
  };

  const skillSheet: Sheet = {
    name: "Skills",
    rows: [
      ["Skill", "Sub-skill", "Hidden", "Steps turned on", "Steps turned off", "Steps removed"],
      ...catalog
        .slice()
        .sort((a, b) => {
          const aGroup = a.parentId == null ? a.sortOrder : a.parentSortOrder;
          const bGroup = b.parentId == null ? b.sortOrder : b.parentSortOrder;
          if (aGroup !== bGroup) return aGroup - bGroup;
          const aChild = a.parentId == null ? -1 : a.sortOrder;
          const bChild = b.parentId == null ? -1 : b.sortOrder;
          return aChild - bChild || a.id - b.id;
        })
        .map((skill) => {
          const [parent, name] = splitNames(skill.parentName, skill.name);
          return [
            parent,
            name,
            yesNo(skill.archived || skill.parentArchived),
            skill.activeItemCount,
            skill.inactiveItemCount,
            skill.removedItemCount,
          ];
        }),
    ],
  };

  return [attempts, steps, studentSkills, classSummary, missed, studentSheet, skillSheet, removedSheet];
}

export const FORBIDDEN_EXPORT_HEADERS = [
  "student name",
  "email",
  "e-mail",
  "scorer",
  "who scored",
  "notes",
  "note",
  "student id",
  "university id",
  "phone key",
];

export function headersOf(sheets: readonly Sheet[]): string[] {
  return sheets.flatMap((sheet) => (sheet.rows[0] ?? []).map(String));
}

export function exportContainsForbiddenHeader(sheets: readonly Sheet[]): string | null {
  const headers = headersOf(sheets).map((header) => header.toLowerCase());
  return FORBIDDEN_EXPORT_HEADERS.find((forbidden) => headers.includes(forbidden)) ?? null;
}
