import { describe, expect, it } from "vitest";
import { buildSheets, exportContainsForbiddenHeader } from "./exportSheets";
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
