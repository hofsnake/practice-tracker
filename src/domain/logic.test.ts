import { describe, expect, it } from "vitest";
import { buildSheets, exportContainsForbiddenHeader } from "./exportSheets";
import { analyzeScores, consistentMiss, statusLabel, summaryLine } from "./analysis";
import { canDeleteSkill } from "./unusedSkills";
import { buildActivity, buildClassInsights, buildStudentInsights } from "./insights";
import { buildClassReport, buildStudentReport, trendLabel } from "./reports";
import type { CatalogSkill, PracticeItem, PracticeSkill } from "./reports";
import {
  activeItems,
  editWindowOpen,
  rescoreSnapshot,
  sameIdSet,
  scorePercent,
  snapshotFromLive,
} from "./scoring";
import type { LiveItem } from "./scoring";
import { parseClassCode, parseStudentNumber } from "./validate";

function live(partial: Partial<LiveItem> & Pick<LiveItem, "id" | "body">): LiveItem {
  return {
    sortOrder: partial.id,
    isActive: true,
    archived: false,
    ...partial,
  };
}

const fiveSteps: LiveItem[] = [1, 2, 3, 4, 5].map((id) =>
  live({ id, body: `Example step ${id}`, sortOrder: id }),
);

describe("score percent", () => {
  it("matches the spec example: 5 of 6 is 83 and 5 of 5 is 100", () => {
    expect(scorePercent(5, 5)).toBe(100);
    expect(scorePercent(5, 6)).toBe(83);
    expect(scorePercent(0, 4)).toBe(0);
    expect(scorePercent(1, 3)).toBe(33);
    expect(scorePercent(2, 3)).toBe(67);
    expect(scorePercent(1, 8)).toBe(13);
  });
});

describe("versioned checklists", () => {
  it("keeps an old 5 of 5 at 100 with the original wording after the checklist changes", () => {
    const original = snapshotFromLive(fiveSteps, new Set([1, 2, 3, 4, 5]));
    expect(original).toMatchObject({ correct: 5, total: 5, percent: 100 });

    const revised = fiveSteps.map((item) =>
      item.id === 1 ? { ...item, body: "Example step 1 revised" } : item,
    );
    revised.push(live({ id: 6, body: "Example step 6", sortOrder: 6 }));

    expect(original.items[0]?.body).toBe("Example step 1");
    expect(original.percent).toBe(100);

    const next = snapshotFromLive(revised, new Set([1, 2, 3, 4, 5]));
    expect(next).toMatchObject({ correct: 5, total: 6, percent: 83 });
    expect(next.items[0]?.body).toBe("Example step 1 revised");

    const rescored = rescoreSnapshot(original.items, new Set([1, 2, 3, 4]));
    expect(rescored.items.map((item) => item.body)).toEqual(original.items.map((item) => item.body));
    expect(rescored).toMatchObject({ correct: 4, total: 5, percent: 80 });
  });

  it("does not count steps that are turned off or removed", () => {
    const partial = fiveSteps.map((item) => {
      if (item.id === 4) return { ...item, isActive: false };
      if (item.id === 5) return { ...item, archived: true };
      return item;
    });
    expect(activeItems(partial).map((item) => item.id)).toEqual([1, 2, 3]);
    const snap = snapshotFromLive(partial, new Set([1, 2, 3]));
    expect(snap).toMatchObject({ correct: 3, total: 3, percent: 100 });
    expect(sameIdSet(snap.items.map((item) => item.checklistItemId), [1, 2, 3])).toBe(true);
    expect(sameIdSet([1, 1, 2], [1, 2])).toBe(false);
  });

  it("scores each skill in one practice on its own", () => {
    const skillA = snapshotFromLive(fiveSteps.slice(0, 3), new Set([1, 2]));
    const skillB = snapshotFromLive(fiveSteps.slice(3), new Set([4, 5]));
    expect(skillA).toMatchObject({ correct: 2, total: 3, percent: 67 });
    expect(skillB).toMatchObject({ correct: 2, total: 2, percent: 100 });
  });
});

describe("edit window", () => {
  const submitted = new Date("2026-12-07T15:00:00.000Z");

  it("stays open through the exact end and then closes", () => {
    expect(editWindowOpen(submitted, new Date("2026-12-07T17:00:00.000Z"), 120)).toBe(true);
    expect(editWindowOpen(submitted, new Date("2026-12-07T17:00:00.001Z"), 120)).toBe(false);
  });
});

describe("improvement", () => {
  it("uses the whole series and still exposes the first and latest scores", () => {
    const rising = [40, 70, 100];
    expect(trendLabel(rising)).toBe("Improving");
    expect(rising[0]).toBe(40);
    expect(rising[rising.length - 1]).toBe(100);

    expect(trendLabel([100, 80, 60])).toBe("Going down");
    expect(trendLabel([70, 72, 71])).toBe("Holding steady");
    expect(trendLabel([55])).toBe("Not enough attempts yet");
    expect(trendLabel([40, 90, 50])).toBe("Improving");
  });
});

function practice(partial: Partial<PracticeSkill> & Pick<PracticeSkill, "attemptId" | "skillId" | "studentId">): PracticeSkill {
  const items: PracticeItem[] = partial.items ?? [
    { checklistItemId: partial.skillId * 10 + 1, body: "Example step", sortOrder: 1, isCorrect: true },
  ];
  const correct = partial.correct ?? items.filter((item) => item.isCorrect).length;
  return {
    attemptSkillId: partial.attemptSkillId ?? partial.attemptId * 10 + partial.skillId,
    studentNumber: partial.studentNumber ?? String(partial.studentId),
    studentArchived: partial.studentArchived ?? false,
    submittedAt: partial.submittedAt ?? "2026-12-07T15:00:00.000Z",
    deletedAt: partial.deletedAt ?? null,
    skillNameSnapshot: partial.skillNameSnapshot ?? "Example Skill A",
    parentNameSnapshot: partial.parentNameSnapshot ?? null,
    currentSkillName: partial.currentSkillName ?? "Example Skill A",
    currentParentName: partial.currentParentName ?? null,
    skillArchived: partial.skillArchived ?? false,
    parentArchived: partial.parentArchived ?? false,
    correct,
    total: partial.total ?? items.length,
    items,
    ...partial,
  };
}

function catalogSkill(partial: Partial<CatalogSkill> & Pick<CatalogSkill, "id" | "name">): CatalogSkill {
  return {
    parentId: null,
    parentName: null,
    sortOrder: partial.id,
    parentSortOrder: partial.id,
    archived: false,
    parentArchived: false,
    activeItemCount: 1,
    inactiveItemCount: 0,
    removedItemCount: 0,
    ...partial,
  };
}

describe("class and student views", () => {
  const catalog = [
    catalogSkill({ id: 1, name: "Example Skill A", sortOrder: 1, parentSortOrder: 1 }),
    catalogSkill({ id: 2, name: "Example Skill B", sortOrder: 2, parentSortOrder: 2, activeItemCount: 0 }),
    catalogSkill({
      id: 3,
      name: "Example Sub-skill B1",
      parentId: 2,
      parentName: "Example Skill B",
      sortOrder: 1,
      parentSortOrder: 2,
    }),
  ];

  it("shows practiced skills, the ones not practiced, and attempts to 100%", () => {
    const practices = [
      practice({
        attemptId: 1,
        skillId: 1,
        studentId: 4,
        studentNumber: "4",
        submittedAt: "2026-12-07T15:00:00.000Z",
        correct: 1,
        total: 2,
        items: [
          { checklistItemId: 11, body: "Example step A1", sortOrder: 1, isCorrect: true },
          { checklistItemId: 12, body: "Old wording", sortOrder: 2, isCorrect: false },
        ],
      }),
      practice({
        attemptId: 2,
        skillId: 1,
        studentId: 4,
        studentNumber: "4",
        submittedAt: "2026-12-07T16:00:00.000Z",
        correct: 2,
        total: 2,
        items: [
          { checklistItemId: 11, body: "Example step A1", sortOrder: 1, isCorrect: true },
          { checklistItemId: 12, body: "New wording", sortOrder: 2, isCorrect: true },
        ],
      }),
    ];
    const report = buildStudentReport(
      { id: 4, studentNumber: "4", archived: false },
      practices,
      catalog,
    );
    expect(report.notPracticed.map((skill) => skill.label)).toEqual(["Example Skill B · Example Sub-skill B1"]);
    const skill = report.skills[0];
    expect(skill?.firstPercent).toBe(50);
    expect(skill?.latestPercent).toBe(100);
    expect(skill?.trend).toBe("Improving");
    expect(skill?.attemptsTo100).toBe(2);
    expect(skill?.attempts[0]?.percent).toBe(100);

    const classReport = buildClassReport(
      [
        { id: 4, archived: false },
        { id: 9, archived: false },
        { id: 8, archived: true },
      ],
      [
        ...practices,
        practice({
          attemptId: 3,
          skillId: 1,
          studentId: 8,
          studentArchived: true,
          submittedAt: "2026-12-07T14:00:00.000Z",
          correct: 0,
          total: 2,
          items: [
            { checklistItemId: 12, body: "Should not count", sortOrder: 2, isCorrect: false },
          ],
        }),
      ],
      catalog,
    );
    const skillA = classReport.skills.find((skill) => skill.skillId === 1);
    expect(classReport.classSize).toBe(2);
    expect(skillA).toMatchObject({
      timesPracticed: 2,
      studentCount: 1,
      reached100: 1,
      medianAttemptsTo100: 2,
    });
    const missed = classReport.missed.find((step) => step.checklistItemId === 12);
    expect(missed).toMatchObject({ body: "New wording", timesScored: 2, timesMissed: 1, missPercent: 50 });
  });
});

describe("excel export", () => {
  it("builds one row per attempt-skill and leaves out identity fields", () => {
    const catalog = [catalogSkill({ id: 1, name: "Example Skill A", sortOrder: 1, parentSortOrder: 1 })];
    const students = [
      { id: 4, studentNumber: "4", archived: false, createdAt: "2026-12-01T00:00:00.000Z" },
    ];
    const kept = practice({
      attemptId: 10,
      skillId: 1,
      studentId: 4,
      studentNumber: "4",
      submittedAt: "2026-12-07T18:00:00.000Z",
      correct: 5,
      total: 6,
      items: [1, 2, 3, 4, 5, 6].map((id) => ({
        checklistItemId: id,
        body: `Example step ${id}`,
        sortOrder: id,
        isCorrect: id !== 6,
      })),
    });
    const gone = practice({
      attemptId: 9,
      skillId: 1,
      studentId: 4,
      studentNumber: "4",
      deletedAt: "2026-12-07T19:00:00.000Z",
      correct: 1,
      total: 1,
    });
    const sheets = buildSheets({
      students,
      catalog,
      practices: [kept, gone],
      timeZone: "UTC",
    });
    expect(sheets.map((sheet) => sheet.name)).toEqual([
      "Attempts",
      "Attempt steps",
      "Student skills",
      "Class summary",
      "Missed steps",
      "Students",
      "Skills",
      "Removed attempts",
    ]);
    const attempts = sheets[0];
    expect(attempts?.rows[0]?.slice(0, 5)).toEqual([
      "Practice id",
      "Submitted (UTC)",
      "Date",
      "Time",
      "Student number",
    ]);
    expect(attempts?.rows).toHaveLength(2);
    expect(attempts?.rows[1]?.[0]).toBe(10);
    expect(attempts?.rows[1]?.[13]).toBe(83);
    expect(attempts?.rows[1]?.slice(14, 18)).toEqual(["Example step 1", "Yes", "Example step 2", "Yes"]);
    expect(JSON.stringify(sheets)).not.toContain("scorer");
    expect(JSON.stringify(sheets)).not.toContain("@");
    expect(exportContainsForbiddenHeader(sheets)).toBeNull();
    const removed = sheets.find((sheet) => sheet.name === "Removed attempts");
    expect(removed?.rows).toHaveLength(2);
    expect(removed?.rows[1]?.[0]).toBe(9);
  });
});

describe("privacy of entered values", () => {
  it("accepts student numbers and class codes and rejects names and emails", () => {
    expect(parseStudentNumber("04")).toBe("04");
    expect(parseStudentNumber("12")).toBe("12");
    expect(parseStudentNumber("Jane")).toBeNull();
    expect(parseStudentNumber("12a")).toBeNull();
    expect(parseStudentNumber("student@ku.edu")).toBeNull();
    expect(parseStudentNumber("1234567")).toBeNull();
    expect(parseClassCode("example-class")).toBe("example-class");
    expect(parseClassCode("ab")).toBeNull();
    expect(parseClassCode("has space")).toBeNull();
    expect(parseClassCode("teacher@ku.edu")).toBeNull();
  });
});

describe("consistency and red flags", () => {
  it("flags a student who hits 100% but does not keep hitting it", () => {
    // Reagan's example: 100, 80, 100, 90, 100, 90.
    const a = analyzeScores([100, 80, 100, 90, 100, 90]);
    expect(a.reached100).toBe(true);
    expect(a.attemptsTo100).toBe(1);
    expect(a.dropped).toEqual({ recentAttempts: 5, below100: 3 });
    expect(a.status).toBe("dropped");
    expect(a.latestPercent).toBe(90);
  });

  it("does not flag a single miss after 100%, or scores that never reached 100%", () => {
    expect(analyzeScores([100, 90]).status).toBe("solid");
    expect(analyzeScores([100, 90]).dropped).toBeNull();
    expect(analyzeScores([70, 80, 90]).dropped).toBeNull();
    expect(analyzeScores([100]).status).toBe("solid");
  });

  it("keeps a student who stays at 100% marked as solid", () => {
    expect(analyzeScores([70, 100, 100]).status).toBe("solid");
    expect(analyzeScores([100, 100, 100, 100, 100]).status).toBe("solid");
    expect(analyzeScores([80, 100, 100, 100, 90, 100]).status).toBe("solid");
  });

  it("looks only at the most recent five attempts after 100% has been reached", () => {
    // Two misses sit outside the last five, and the recent window is all 100s.
    expect(analyzeScores([100, 80, 70, 100, 100, 100, 100, 100]).status).toBe("solid");
    // Two of the last five are below 100, even if the latest score is 100.
    expect(analyzeScores([100, 80, 100, 90, 100]).dropped).toEqual({ recentAttempts: 5, below100: 2 });
  });

  it("separates struggling from still working from not practiced", () => {
    expect(analyzeScores([]).status).toBe("not-practiced");
    expect(analyzeScores([50, 60]).status).toBe("struggling");
    expect(analyzeScores([60, 90]).status).toBe("working");
    expect(analyzeScores([80]).status).toBe("working");
    // More than the allowed number of attempts with no 100% is a flag even with decent scores.
    expect(analyzeScores([80, 85, 90, 90, 90, 90]).manyWithout100).toBe(true);
    expect(analyzeScores([80, 85, 90, 90, 90]).manyWithout100).toBe(false);
  });

  it("flags a step only when it keeps being missed", () => {
    expect(consistentMiss([false, false])).toBeNull();
    expect(consistentMiss([true, false, false, false])).not.toBeNull();
    expect(consistentMiss([false, false, false, true])).toBeNull();
    expect(consistentMiss([true, true, true, false])).toBeNull();
  });

  const catalog = [
    catalogSkill({ id: 1, name: "Example Skill A", sortOrder: 1 }),
    catalogSkill({ id: 2, name: "Example Skill B", sortOrder: 2 }),
  ];
  const step = (ok: boolean) => [
    { checklistItemId: 11, body: "Example step", sortOrder: 1, isCorrect: ok },
    { checklistItemId: 12, body: "Other step", sortOrder: 2, isCorrect: true },
  ];
  const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T15:00:00.000Z`;

  it("builds red flags for one student", () => {
    const practices = [
      practice({ attemptId: 1, skillId: 1, studentId: 1, submittedAt: day(1), items: [
        { checklistItemId: 11, body: "Example step", sortOrder: 1, isCorrect: true },
        { checklistItemId: 12, body: "Other step", sortOrder: 2, isCorrect: true } ] }),
      practice({ attemptId: 2, skillId: 1, studentId: 1, submittedAt: day(2), items: step(false) }),
      practice({ attemptId: 3, skillId: 1, studentId: 1, submittedAt: day(3), items: step(false) }),
      practice({ attemptId: 4, skillId: 1, studentId: 1, submittedAt: day(4), items: step(false) }),
    ];
    const result = buildStudentInsights({ id: 1, studentNumber: "1", archived: false }, practices, catalog);
    const kinds = result.flags.map((flag) => flag.kind);
    expect(kinds).toContain("dropped");
    expect(result.flags.find((flag) => flag.kind === "dropped")?.text).toMatch(/below 100%/);
    expect(kinds).toContain("step-miss");
    expect(result.flags.every((flag) => flag.skillLabel === "Example Skill A")).toBe(true);
    expect(result.skillsPracticed).toBe(1);
    expect(result.skillsAvailable).toBe(2);
  });

  it("splits students who have not practiced from those who are struggling", () => {
    const students = [1, 2, 3, 4].map((id) => ({ id, studentNumber: String(id), archived: false }));
    const practices = [
      // student 1: reached 100%, holding
      practice({ attemptId: 1, skillId: 1, studentId: 1, submittedAt: day(1), items: step(true) }),
      // student 2: practicing, low scores
      practice({ attemptId: 2, skillId: 1, studentId: 2, submittedAt: day(1), items: [
        { checklistItemId: 11, body: "Example step", sortOrder: 1, isCorrect: false },
        { checklistItemId: 12, body: "Other step", sortOrder: 2, isCorrect: false } ] }),
      practice({ attemptId: 3, skillId: 1, studentId: 2, submittedAt: day(2), items: [
        { checklistItemId: 11, body: "Example step", sortOrder: 1, isCorrect: false },
        { checklistItemId: 12, body: "Other step", sortOrder: 2, isCorrect: true } ] }),
    ];
    const result = buildClassInsights(students, practices, catalog, "UTC");
    const skillA = result.report.skills.find((skill) => skill.skillId === 1)!;
    expect(skillA.counts.solid).toBe(1);
    expect(skillA.counts.struggling).toBe(1);
    expect(skillA.counts["not-practiced"]).toBe(2);
    const total = Object.values(skillA.counts).reduce((sum, n) => sum + n, 0);
    expect(total).toBe(4);
    expect(result.groups.notStarted).toBe(2);
    expect(result.groups.needsAttention + result.groups.practicing).toBe(2);
    expect(summaryLine(skillA.counts)).toContain("2 haven't practiced");
    expect(statusLabel("dropped")).toBe("Not hitting 100% consistently");
    expect(statusLabel("solid")).toBe("Reached 100% and holding");
  });

  it("allows deleting a skill only when it and its sub-skills have never been scored", () => {
    const skills = [
      { id: 1, parentId: null },
      { id: 2, parentId: null },
      { id: 3, parentId: 2 },
    ];
    expect(canDeleteSkill(1, skills, [])).toBe(true);
    expect(canDeleteSkill(1, skills, [{ skillId: 1 }])).toBe(false);
    expect(canDeleteSkill(2, skills, [{ skillId: 3 }])).toBe(false);
    expect(canDeleteSkill(3, skills, [{ skillId: 3 }])).toBe(false);
    expect(canDeleteSkill(3, skills, [{ skillId: 1 }])).toBe(true);
  });

  it("buckets practices by day, then by week for long spans", () => {
    const short = buildActivity([day(1), day(1), day(3)], "UTC");
    expect(short.unit).toBe("day");
    expect(short.buckets.map((b) => b.count)).toEqual([2, 0, 1]);
    const long = buildActivity(["2026-09-01T12:00:00.000Z", "2026-12-01T12:00:00.000Z"], "UTC");
    expect(long.unit).toBe("week");
    expect(long.buckets.reduce((sum, b) => sum + b.count, 0)).toBe(2);
  });

  it("includes consistency columns in the export without identity fields", () => {
    const practices = [practice({ attemptId: 1, skillId: 1, studentId: 1, submittedAt: day(1), items: step(true) })];
    const sheets = buildSheets({
      students: [{ id: 1, studentNumber: "1", archived: false, createdAt: day(1) }],
      catalog,
      practices,
      timeZone: "UTC",
    });
    const header = sheets.find((sheet) => sheet.name === "Student skills")!.rows[0].map(String);
    expect(header.some((h) => h.startsWith("Recent average"))).toBe(true);
    expect(header).toContain("Status");
    const classHeader = sheets.find((sheet) => sheet.name === "Class summary")!.rows[0].map(String);
    expect(classHeader).toContain("Haven't practiced");
    expect(classHeader).toContain("Not hitting 100% consistently");
    expect(classHeader).not.toContain("Hit 100% then dropped");
    expect(JSON.stringify(sheets)).not.toContain("@");
  });
});
