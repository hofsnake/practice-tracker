import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildSheets } from "../domain/exportSheets";
import type { CatalogSkill, PracticeSkill } from "../domain/reports";
import { buildXlsx, cleanText, uniqueSheetNames } from "./xlsxWriter";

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
    expect(strFromU8(files["xl/sharedStrings.xml"])).toContain("Example step 1");
    expect(strFromU8(files["xl/workbook.xml"])).toContain("Attempts");
  });
});

describe("xlsx package structure (what Excel checks before it opens a file)", () => {
  const sheets = [
    { name: "Attempts", rows: [["Student", "Score"], ["4", 83], ["5", "a < b & \"c\""]] },
    { name: "Attempts", rows: [["dup"]] },
    { name: "Bad/Name?*[]:", rows: [["x"]] },
  ];

  it("starts with [Content_Types].xml and uses the official namespace", () => {
    const zip = buildXlsx(sheets);
    // A zip's first local file header is at byte 0; the name follows a 30 byte header.
    const firstName = new TextDecoder().decode(zip.slice(30, 30 + "[Content_Types].xml".length));
    expect(firstName).toBe("[Content_Types].xml");
    const files = unzipSync(zip);
    const types = strFromU8(files["[Content_Types].xml"]);
    expect(types).toContain("http://schemas.openxmlformats.org/package/2006/content-types");
    expect(types).not.toContain("schemas.microsoft.com/package");
    for (const part of ["xl/workbook.xml", "xl/styles.xml", "xl/sharedStrings.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet3.xml"]) {
      expect(files[part]).toBeDefined();
      expect(types).toContain(`/${part}`);
    }
  });

  it("gives every sheet a legal, unique name", () => {
    const names = uniqueSheetNames(sheets.map((sheet) => sheet.name));
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    for (const name of names) {
      expect(name.length).toBeGreaterThan(0);
      expect(name.length).toBeLessThanOrEqual(31);
      expect(name).not.toMatch(/[\\/?*[\]:]/);
    }
  });

  it("strips characters XML cannot hold and escapes the rest", () => {
    expect(cleanText("a\u0000b\u0007c\u000bd")).toBe("abcd");
    const files = unzipSync(buildXlsx(sheets));
    const strings = strFromU8(files["xl/sharedStrings.xml"]);
    expect(strings).toContain("a &lt; b &amp; &quot;c&quot;");
    expect(strings).not.toContain("a < b");
  });

  it("caps very long cells", () => {
    expect(cleanText("x".repeat(40000)).length).toBeLessThanOrEqual(32000);
  });
});
