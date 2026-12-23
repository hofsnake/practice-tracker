import type { CatalogSkill, PracticeItem, PracticeSkill } from "../domain/reports";
import { messageFrom } from "./errors";
import { instructorClient, scorerClient } from "./supabase";

export type RosterItem = { id: number; body: string; sort_order: number };
export type RosterSkill = {
  id: number;
  name: string;
  parent_id: number | null;
  sort_order: number;
  items: RosterItem[];
};
export type RosterStudent = { id: number; student_number: string };
export type Roster = { students: RosterStudent[]; skills: RosterSkill[] };

export type SkillPayload = {
  skill_id: number;
  items: { id: number; correct: boolean }[];
};

export type SavedPractice = {
  attempt_id: number;
  submitted_at: string;
  student_id: number;
  student_number: string;
  skills: {
    skill_id: number;
    name: string;
    parent_name: string | null;
    correct: number;
    total: number;
    percent: number;
    items: { id: number; body: string; sort_order: number; correct: boolean }[];
  }[];
};

export type StudentRecord = {
  id: number;
  studentNumber: string;
  archived: boolean;
  createdAt: string;
};

export type SkillRecord = {
  id: number;
  name: string;
  parentId: number | null;
  sortOrder: number;
  archived: boolean;
};

export type ItemRecord = {
  id: number;
  skillId: number;
  body: string;
  sortOrder: number;
  isActive: boolean;
  archived: boolean;
};

export type ClassData = {
  students: StudentRecord[];
  skills: SkillRecord[];
  items: ItemRecord[];
  catalog: CatalogSkill[];
  practices: PracticeSkill[];
};

export type Settings = {
  class_code: string;
  edit_window_minutes: number;
};

const SCORER_KEY = "absc370.scorerKey";
const CLASS_CODE = "absc370.classCode";

export function getScorerKey(): string {
  const existing = localStorage.getItem(SCORER_KEY);
  if (existing && existing.length >= 20 && existing.length <= 200) return existing;
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(SCORER_KEY, key);
  return key;
}

export function storedClassCode(): string {
  return sessionStorage.getItem(CLASS_CODE) ?? "";
}

export function rememberClassCode(code: string): void {
  sessionStorage.setItem(CLASS_CODE, code);
}

export function forgetClassCode(): void {
  sessionStorage.removeItem(CLASS_CODE);
}

type Row = Record<string, unknown>;

function rowsOf(data: unknown): Row[] {
  return Array.isArray(data) ? (data as Row[]) : [];
}

function num(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  throw new Error("The class data came back incomplete. Reload the page.");
}

function str(row: Row, key: string): string {
  const value = row[key];
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  throw new Error("The class data came back incomplete. Reload the page.");
}

function optionalStr(row: Row, key: string): string | null {
  const value = row[key];
  if (value == null) return null;
  return String(value);
}

async function fetchAll(table: string, columns: string): Promise<Row[]> {
  const pageSize = 1000;
  const all: Row[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await instructorClient
      .from(table)
      .select(columns)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(messageFrom(error));
    const chunk = rowsOf(data);
    all.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return all;
}

function groupRoster(data: unknown): Roster {
  const payload = (data ?? {}) as {
    students?: RosterStudent[];
    skills?: Omit<RosterSkill, "items">[];
    items?: (RosterItem & { skill_id: number })[];
  };
  const bySkill = new Map<number, RosterItem[]>();
  for (const item of payload.items ?? []) {
    const list = bySkill.get(item.skill_id) ?? [];
    list.push({ id: item.id, body: item.body, sort_order: item.sort_order });
    bySkill.set(item.skill_id, list);
  }
  return {
    students: payload.students ?? [],
    skills: (payload.skills ?? []).map((skill) => ({
      ...skill,
      items: (bySkill.get(skill.id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
    })),
  };
}

async function rpc<T>(client: typeof scorerClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(messageFrom(error));
  return data as T;
}

export async function loadRoster(classCode: string): Promise<Roster> {
  const data = await rpc<unknown>(scorerClient, "scorer_bootstrap", { p_class_code: classCode });
  return groupRoster(data);
}

export async function submitPractice(
  classCode: string,
  studentId: number,
  skills: SkillPayload[],
): Promise<SavedPractice> {
  return rpc<SavedPractice>(scorerClient, "scorer_submit_attempt", {
    p_class_code: classCode,
    p_scorer_key: getScorerKey(),
    p_student_id: studentId,
    p_skills: skills,
  });
}

export async function recentPractices(classCode: string): Promise<SavedPractice[]> {
  const data = await rpc<SavedPractice[]>(scorerClient, "scorer_recent_attempts", {
    p_class_code: classCode,
    p_scorer_key: getScorerKey(),
  });
  return data ?? [];
}

export async function updateOwnPractice(
  classCode: string,
  attemptId: number,
  studentId: number,
  skills: SkillPayload[],
): Promise<SavedPractice> {
  return rpc<SavedPractice>(scorerClient, "scorer_update_attempt", {
    p_class_code: classCode,
    p_scorer_key: getScorerKey(),
    p_attempt_id: attemptId,
    p_student_id: studentId,
    p_skills: skills,
  });
}

export async function removeOwnPractice(classCode: string, attemptId: number): Promise<void> {
  await rpc(scorerClient, "scorer_delete_attempt", {
    p_class_code: classCode,
    p_scorer_key: getScorerKey(),
    p_attempt_id: attemptId,
  });
}

export async function loadSettings(): Promise<Settings> {
  const { data, error } = await instructorClient
    .from("app_settings")
    .select("class_code, edit_window_minutes")
    .eq("id", 1)
    .single();
  if (error) throw new Error(messageFrom(error));
  return data as Settings;
}

export async function saveSettings(settings: Settings): Promise<void> {
  const { error } = await instructorClient
    .from("app_settings")
    .update({
      class_code: settings.class_code,
      edit_window_minutes: settings.edit_window_minutes,
    })
    .eq("id", 1);
  if (error) throw new Error(messageFrom(error));
}

export async function loadClassData(): Promise<ClassData> {
  const [studentRows, skillRows, itemRows, attemptRows, attemptSkillRows, attemptItemRows] = await Promise.all([
    fetchAll("students", "id, student_number, archived_at, created_at"),
    fetchAll("skills", "id, name, parent_id, sort_order, archived_at"),
    fetchAll("checklist_items", "id, skill_id, body, sort_order, is_active, archived_at"),
    fetchAll("attempts", "id, student_id, submitted_at, updated_at, deleted_at"),
    fetchAll(
      "attempt_skills",
      "id, attempt_id, skill_id, skill_name_snapshot, parent_name_snapshot, correct_count, total_count, score_percent",
    ),
    fetchAll("attempt_items", "id, attempt_skill_id, checklist_item_id, body_snapshot, sort_order, is_correct"),
  ]);

  const students: StudentRecord[] = studentRows
    .map((row) => ({
      id: num(row, "id"),
      studentNumber: str(row, "student_number"),
      archived: optionalStr(row, "archived_at") !== null,
      createdAt: str(row, "created_at"),
    }))
    .sort((a, b) => Number(a.studentNumber) - Number(b.studentNumber) || a.id - b.id);

  const skills: SkillRecord[] = skillRows.map((row) => ({
    id: num(row, "id"),
    name: str(row, "name"),
    parentId: row.parent_id == null ? null : num(row, "parent_id"),
    sortOrder: num(row, "sort_order"),
    archived: optionalStr(row, "archived_at") !== null,
  }));
  const skillById = new Map(skills.map((skill) => [skill.id, skill]));

  const items: ItemRecord[] = itemRows.map((row) => ({
    id: num(row, "id"),
    skillId: num(row, "skill_id"),
    body: str(row, "body"),
    sortOrder: num(row, "sort_order"),
    isActive: row.is_active === true,
    archived: optionalStr(row, "archived_at") !== null,
  }));

  const catalog: CatalogSkill[] = skills.map((skill) => {
    const parent = skill.parentId == null ? null : skillById.get(skill.parentId) ?? null;
    const mine = items.filter((item) => item.skillId === skill.id);
    return {
      id: skill.id,
      name: skill.name,
      parentId: skill.parentId,
      parentName: parent?.name ?? null,
      sortOrder: skill.sortOrder,
      parentSortOrder: parent?.sortOrder ?? skill.sortOrder,
      archived: skill.archived,
      parentArchived: parent?.archived ?? false,
      activeItemCount: mine.filter((item) => item.isActive && !item.archived).length,
      inactiveItemCount: mine.filter((item) => !item.isActive && !item.archived).length,
      removedItemCount: mine.filter((item) => item.archived).length,
    };
  });

  const studentsById = new Map(students.map((student) => [student.id, student]));
  const attemptsById = new Map(attemptRows.map((row) => [num(row, "id"), row]));
  const itemsByAttemptSkill = new Map<number, PracticeItem[]>();
  for (const row of attemptItemRows) {
    const attemptSkillId = num(row, "attempt_skill_id");
    const list = itemsByAttemptSkill.get(attemptSkillId) ?? [];
    list.push({
      checklistItemId: num(row, "checklist_item_id"),
      body: str(row, "body_snapshot"),
      sortOrder: num(row, "sort_order"),
      isCorrect: row.is_correct === true,
    });
    itemsByAttemptSkill.set(attemptSkillId, list);
  }

  const practices: PracticeSkill[] = attemptSkillRows.map((row) => {
    const attempt = attemptsById.get(num(row, "attempt_id"));
    if (!attempt) throw new Error("A practice is missing its time. Reload the page.");
    const student = studentsById.get(num(attempt, "student_id"));
    const skill = skillById.get(num(row, "skill_id"));
    const parent = skill?.parentId == null ? null : skillById.get(skill.parentId) ?? null;
    const practiceItems = itemsByAttemptSkill.get(num(row, "id")) ?? [];
    return {
      attemptId: num(row, "attempt_id"),
      attemptSkillId: num(row, "id"),
      studentId: num(attempt, "student_id"),
      studentNumber: student?.studentNumber ?? "?",
      studentArchived: student?.archived ?? false,
      submittedAt: str(attempt, "submitted_at"),
      deletedAt: optionalStr(attempt, "deleted_at"),
      skillId: num(row, "skill_id"),
      skillNameSnapshot: str(row, "skill_name_snapshot"),
      parentNameSnapshot: optionalStr(row, "parent_name_snapshot"),
      currentSkillName: skill?.name ?? null,
      currentParentName: parent?.name ?? null,
      skillArchived: skill?.archived ?? true,
      parentArchived: parent?.archived ?? false,
      correct: num(row, "correct_count"),
      total: num(row, "total_count"),
      items: practiceItems,
    };
  });

  return { students, skills, items, catalog, practices };
}

async function write(table: string, values: Row, id?: number): Promise<void> {
  const query = id == null ? instructorClient.from(table).insert(values) : instructorClient.from(table).update(values).eq("id", id);
  const { error } = await query;
  if (error) throw new Error(messageFrom(error));
}

export async function addStudent(studentNumber: string): Promise<void> {
  await write("students", { student_number: studentNumber });
}

export async function renameStudent(id: number, studentNumber: string): Promise<void> {
  await write("students", { student_number: studentNumber }, id);
}

export async function setStudentHidden(id: number, hidden: boolean): Promise<void> {
  await write("students", { archived_at: hidden ? new Date().toISOString() : null }, id);
}

export async function addSkill(name: string, parentId: number | null, sortOrder: number): Promise<void> {
  await write("skills", { name, parent_id: parentId, sort_order: sortOrder });
}

export async function renameSkill(id: number, name: string): Promise<void> {
  await write("skills", { name }, id);
}

export async function setSkillHidden(id: number, hidden: boolean): Promise<void> {
  await write("skills", { archived_at: hidden ? new Date().toISOString() : null }, id);
}

export async function deleteUnusedSkill(id: number): Promise<void> {
  await rpc(instructorClient, "instructor_delete_unused_skill", { p_skill_id: id });
}

export async function reorderSkills(orderedIds: number[]): Promise<void> {
  await Promise.all(orderedIds.map((id, index) => write("skills", { sort_order: index + 1 }, id)));
}

export async function addStep(skillId: number, body: string, sortOrder: number): Promise<void> {
  await write("checklist_items", { skill_id: skillId, body, sort_order: sortOrder, is_active: true });
}

export async function saveStep(id: number, values: { body?: string; is_active?: boolean; sort_order?: number; archived_at?: string | null }): Promise<void> {
  await write("checklist_items", values, id);
}

export async function reorderSteps(orderedIds: number[]): Promise<void> {
  await Promise.all(orderedIds.map((id, index) => write("checklist_items", { sort_order: index + 1 }, id)));
}

export async function instructorFixPractice(attemptId: number, studentId: number, skills: SkillPayload[]): Promise<void> {
  await rpc(instructorClient, "instructor_update_attempt", {
    p_attempt_id: attemptId,
    p_student_id: studentId,
    p_skills: skills,
  });
}

export async function instructorRemovePractice(attemptId: number): Promise<void> {
  await rpc(instructorClient, "instructor_delete_attempt", { p_attempt_id: attemptId });
}

export async function instructorSignedIn(): Promise<boolean> {
  const { data } = await instructorClient.auth.getSession();
  return Boolean(data.session);
}

export async function signOutInstructor(): Promise<void> {
  await instructorClient.auth.signOut();
}
