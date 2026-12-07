import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildSheets } from "../domain/exportSheets";
import type { CatalogSkill, PracticeSkill } from "../domain/reports";
import { buildXlsx } from "./xlsxWriter";

describe("xlsx file", () => {
  it("writes the attempt percent into a real workbook", () => {
    const catalog: CatalogSkill[] = [
      {
        id: 1,
        name: "Example Skill A",
        parentId: null,
        parentName: null,
        sortOrder: 1,
        parentSortOrder: 1,
        archived: false,
        parentArchived: false,
        activeItemCount: 6,
        inactiveItemCount: 0,
        removedItemCount: 0,
      },
    ];
    const practice: PracticeSkill = {
      attemptId: 10,
      attemptSkillId: 1,
      studentId: 4,
      studentNumber: "4",
      studentArchived: false,
      submittedAt: "2026-12-07T18:00:00.000Z",
      deletedAt: null,
      skillId: 1,
      skillNameSnapshot: "Example Skill A",
      parentNameSnapshot: null,
      currentSkillName: "Example Skill A",
      currentParentName: null,
      skillArchived: false,
      parentArchived: false,
      correct: 5,
      total: 6,
      items: [{ checklistItemId: 1, body: "Example step 1", sortOrder: 1, isCorrect: true }],
    };
    const sheets = buildSheets({
      students: [{ id: 4, studentNumber: "4", archived: false, createdAt: "2026-12-01T00:00:00.000Z" }],
      catalog,
      practices: [practice],
      timeZone: "UTC",
    });
    const files = unzipSync(buildXlsx(sheets));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain(">83<");
    expect(sheet).toContain("Example step 1");
    expect(strFromU8(files["xl/workbook.xml"])).toContain("Attempts");
  });
});
