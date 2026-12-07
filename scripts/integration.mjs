import assert from "node:assert/strict";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const dbUrl = process.env.DB_URL;
const classCode = "example-class";
const scorerKey = "integration-phone-key-0001";

const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const instructor = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

function failMessage(error) {
  return error?.message ?? String(error);
}

const db = new pg.Client({ connectionString: dbUrl });
await db.connect();
const percents = await db.query(
  "select round((5::numeric * 100) / 6)::int as five_of_six, round((1::numeric * 100) / 8)::int as one_of_eight",
);
assert.equal(percents.rows[0].five_of_six, 83);
assert.equal(percents.rows[0].one_of_eight, 13);

const blocked = await anon.from("students").select("student_number");
assert.ok(blocked.error, "anon should not be able to read the student table");
assert.equal(blocked.data, null);

const badCode = await anon.rpc("scorer_bootstrap", { p_class_code: "nope" });
assert.match(failMessage(badCode.error), /class code/i);

const roster = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
assert.equal(roster.error, null);
const skillA = roster.data.skills.find((skill) => skill.name === "Example Skill A");
const subB1 = roster.data.skills.find((skill) => skill.name === "Example Sub-skill B1");
const student = roster.data.students.find((item) => item.student_number === "4");
assert.ok(skillA && subB1 && student);
const seededItems = roster.data.items.filter((item) => item.skill_id === skillA.id);
assert.equal(seededItems.length, 3);

const signIn = await instructor.auth.signInWithPassword({
  email: "instructor@example.com",
  password: "local-demo-password",
});
assert.equal(signIn.error, null, failMessage(signIn.error));

for (const body of ["Example step A4", "Example step A5"]) {
  const inserted = await instructor.from("checklist_items").insert({
    skill_id: skillA.id,
    body,
    sort_order: 10,
    is_active: true,
  });
  assert.equal(inserted.error, null, failMessage(inserted.error));
}

const before = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
const skillAItems = before.data.items.filter((item) => item.skill_id === skillA.id);
assert.equal(skillAItems.length, 5);

const allCorrect = skillAItems.map((item) => ({ id: item.id, correct: true }));
const first = await anon.rpc("scorer_submit_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: allCorrect }],
});
assert.equal(first.error, null, failMessage(first.error));
assert.equal(first.data.skills[0].percent, 100);
assert.equal(first.data.skills[0].total, 5);
const originalBodies = first.data.skills[0].items.map((item) => item.body);

const added = await instructor.from("checklist_items").insert({
  skill_id: skillA.id,
  body: "Example step A6",
  sort_order: 6,
  is_active: true,
}).select("id").single();
assert.equal(added.error, null, failMessage(added.error));

const renamed = await instructor.from("checklist_items").update({ body: "Example step A1 revised" }).eq("id", skillAItems[0].id);
assert.equal(renamed.error, null, failMessage(renamed.error));

const stored = await instructor
  .from("attempt_skills")
  .select("correct_count, total_count, score_percent, attempt_items(body_snapshot)")
  .eq("attempt_id", first.data.attempt_id)
  .single();
assert.equal(stored.error, null, failMessage(stored.error));
assert.equal(stored.data.correct_count, 5);
assert.equal(stored.data.total_count, 5);
assert.equal(stored.data.score_percent, 100);
assert.deepEqual(
  stored.data.attempt_items.map((item) => item.body_snapshot).sort(),
  originalBodies.slice().sort(),
);
assert.ok(stored.data.attempt_items.some((item) => item.body_snapshot === "Example step A1"));

const fresh = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
const six = fresh.data.items.filter((item) => item.skill_id === skillA.id);
assert.equal(six.length, 6);
const fiveOfSix = six.map((item) => ({ id: item.id, correct: item.body !== "Example step A6" }));
const second = await anon.rpc("scorer_submit_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: fiveOfSix }],
});
assert.equal(second.error, null, failMessage(second.error));
assert.equal(second.data.skills[0].percent, 83);
assert.equal(second.data.skills[0].correct, 5);
assert.equal(second.data.skills[0].total, 6);

const stale = await anon.rpc("scorer_submit_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: allCorrect }],
});
assert.match(failMessage(stale.error), /checklist changed/i);

await instructor.from("checklist_items").update({ is_active: false }).eq("id", added.data.id);
const afterOff = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
const five = afterOff.data.items.filter((item) => item.skill_id === skillA.id);
assert.equal(five.length, 5);
const partial = await anon.rpc("scorer_submit_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: five.map((item) => ({ id: item.id, correct: true })) }],
});
assert.equal(partial.error, null, failMessage(partial.error));
assert.equal(partial.data.skills[0].percent, 100);
assert.equal(partial.data.skills[0].total, 5);

const b1Items = fresh.data.items.filter((item) => item.skill_id === subB1.id);
const multi = await anon.rpc("scorer_submit_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_student_id: student.id,
  p_skills: [
    { skill_id: skillA.id, items: five.map((item) => ({ id: item.id, correct: true })) },
    { skill_id: subB1.id, items: b1Items.map((item, index) => ({ id: item.id, correct: index === 0 })) },
  ],
});
assert.equal(multi.error, null, failMessage(multi.error));
assert.equal(multi.data.skills.length, 2);
const multiA = multi.data.skills.find((skill) => skill.skill_id === skillA.id);
const multiB = multi.data.skills.find((skill) => skill.skill_id === subB1.id);
assert.equal(multiA.percent, 100);
assert.equal(multiB.percent, 50);

const fixed = await anon.rpc("scorer_update_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_attempt_id: partial.data.attempt_id,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: five.map((item, index) => ({ id: item.id, correct: index !== 0 })) }],
});
assert.equal(fixed.error, null, failMessage(fixed.error));
assert.equal(fixed.data.skills[0].correct, 4);
assert.equal(fixed.data.skills[0].total, 5);
assert.equal(fixed.data.submitted_at, partial.data.submitted_at);
assert.equal(fixed.data.skills[0].items.find((item) => item.body === "Example step A1 revised")?.correct, false);

const otherPhone = await anon.rpc("scorer_update_attempt", {
  p_class_code: classCode,
  p_scorer_key: "different-phone-key-000000",
  p_attempt_id: partial.data.attempt_id,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: five.map((item) => ({ id: item.id, correct: true })) }],
});
assert.match(failMessage(otherPhone.error), /cannot change/i);

await db.query("alter table public.attempts disable trigger attempts_protect");
await db.query("update public.attempts set submitted_at = now() - interval '3 hours' where id = $1", [
  partial.data.attempt_id,
]);
await db.query("alter table public.attempts enable trigger attempts_protect");

const expired = await anon.rpc("scorer_update_attempt", {
  p_class_code: classCode,
  p_scorer_key: scorerKey,
  p_attempt_id: partial.data.attempt_id,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: five.map((item) => ({ id: item.id, correct: true })) }],
});
assert.match(failMessage(expired.error), /time to change/i);

const instructorFix = await instructor.rpc("instructor_update_attempt", {
  p_attempt_id: partial.data.attempt_id,
  p_student_id: student.id,
  p_skills: [{ skill_id: skillA.id, items: five.map((item) => ({ id: item.id, correct: true })) }],
});
assert.equal(instructorFix.error, null, failMessage(instructorFix.error));
assert.equal(instructorFix.data.skills[0].percent, 100);

const hiddenStudent = roster.data.students.find((item) => item.student_number === "12");
const archived = await instructor.from("students").update({ archived_at: new Date().toISOString() }).eq("id", hiddenStudent.id);
assert.equal(archived.error, null, failMessage(archived.error));
const afterArchive = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
assert.equal(afterArchive.data.students.some((item) => item.student_number === "12"), false);
const stillThere = await instructor.from("students").select("student_number").eq("id", hiddenStudent.id).single();
assert.equal(stillThere.data.student_number, "12");

const { data: created, error: createError } = await instructor.auth.admin
  ? { data: null, error: new Error("anon client has no admin") }
  : { data: null, error: null };
assert.ok(createError || created === null);

const outsider = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const extra = await admin.auth.admin.createUser({
  email: "not-instructor@example.com",
  password: "local-demo-password",
  email_confirm: true,
});
assert.equal(extra.error, null, failMessage(extra.error));
const outsiderSignIn = await outsider.auth.signInWithPassword({
  email: "not-instructor@example.com",
  password: "local-demo-password",
});
assert.equal(outsiderSignIn.error, null, failMessage(outsiderSignIn.error));
const leaked = await outsider.from("students").select("student_number");
assert.equal(leaked.error, null);
assert.deepEqual(leaked.data, []);
const denied = await outsider.from("students").insert({ student_number: "99" });
assert.ok(denied.error);

const hash = await db.query("select scorer_key_hash from public.attempts where id = $1", [first.data.attempt_id]);
assert.equal(hash.rows[0].scorer_key_hash.length, 64);
const exposed = await instructor.from("attempts").select("scorer_key_hash").limit(1);
assert.ok(exposed.error, "the phone key hash must not be readable through the API");

await db.end();
console.log("Database checks passed.");
