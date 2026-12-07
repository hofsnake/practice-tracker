import { mkdir } from "node:fs/promises";
import pg from "pg";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const base = "http://127.0.0.1:5173";
const outDir = "docs/screenshots";
const classCode = "example-class";
const scorerKey = "screenshot-phone-key-0001";

const anon = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function seedHistory() {
  const roster = await anon.rpc("scorer_bootstrap", { p_class_code: classCode });
  if (roster.error) throw roster.error;
  const skillA = roster.data.skills.find((skill) => skill.name === "Example Skill A");
  const subB1 = roster.data.skills.find((skill) => skill.name === "Example Sub-skill B1");
  const itemsA = roster.data.items.filter((item) => item.skill_id === skillA.id).sort((a, b) => a.sort_order - b.sort_order);
  const itemsB = roster.data.items.filter((item) => item.skill_id === subB1.id);
  const student4 = roster.data.students.find((student) => student.student_number === "4");
  const student6 = roster.data.students.find((student) => student.student_number === "6");

  const patterns = [1, 2, 3];
  const ids = [];
  for (const correctCount of patterns) {
    const result = await anon.rpc("scorer_submit_attempt", {
      p_class_code: classCode,
      p_scorer_key: scorerKey,
      p_student_id: student4.id,
      p_skills: [{
        skill_id: skillA.id,
        items: itemsA.map((item, index) => ({ id: item.id, correct: index < correctCount })),
      }],
    });
    if (result.error) throw result.error;
    ids.push(result.data.attempt_id);
  }
  for (let time = 0; time < 2; time += 1) {
    const result = await anon.rpc("scorer_submit_attempt", {
      p_class_code: classCode,
      p_scorer_key: scorerKey,
      p_student_id: student6.id,
      p_skills: [{
        skill_id: skillA.id,
        items: itemsA.map((item, index) => ({ id: item.id, correct: index !== 1 })),
      }],
    });
    if (result.error) throw result.error;
    ids.push(result.data.attempt_id);
  }
  await anon.rpc("scorer_submit_attempt", {
    p_class_code: classCode,
    p_scorer_key: scorerKey,
    p_student_id: student4.id,
    p_skills: [{
      skill_id: subB1.id,
      items: itemsB.map((item) => ({ id: item.id, correct: true })),
    }],
  });

  const db = new pg.Client({ connectionString: process.env.DB_URL });
  await db.connect();
  await db.query("alter table public.attempts disable trigger attempts_protect");
  const days = ["2026-11-16 15:10:00+00", "2026-11-30 15:20:00+00", "2026-12-07 15:30:00+00", "2026-12-01 16:00:00+00", "2026-12-05 16:05:00+00"];
  for (let index = 0; index < ids.length; index += 1) {
    await db.query("update public.attempts set submitted_at = $2 where id = $1", [ids[index], days[index]]);
  }
  await db.query("alter table public.attempts enable trigger attempts_protect");
  await db.end();
}

async function shot(page, name, fullPage = false) {
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await mkdir(outDir, { recursive: true });
await seedHistory();

await page.goto(base);
await page.getByTestId("home-score").waitFor();
await shot(page, "01-home");

await page.getByTestId("home-score").click();
await page.getByTestId("class-code").fill(classCode);
await shot(page, "02-class-code");
await page.getByTestId("class-code-continue").click();
await page.getByTestId("student-7").waitFor();
await shot(page, "03-pick-student");

await page.getByTestId("student-7").click();
await page.getByRole("button", { name: /Example Skill A/ }).click();
await page.getByRole("button", { name: /Example Sub-skill B1/ }).click();
await shot(page, "04-pick-skills", true);

await page.getByRole("button", { name: /Show 2 checklists/ }).click();
await page.getByRole("button", { name: /Example step A1/ }).click();
await page.getByRole("button", { name: /Example step A2/ }).click();
await page.getByRole("button", { name: /Example step B1a/ }).click();
await shot(page, "05-checklist", true);

await page.getByTestId("save-practice").click();
await page.getByTestId("score-another").waitFor();
await shot(page, "06-saved");

await page.goto(`${base}/instructor/login`);
await page.getByLabel("Instructor email").fill("instructor@example.com");
await page.getByLabel("Password").fill("local-demo-password");
await shot(page, "07-instructor-login");
await page.getByTestId("instructor-sign-in").click();
await page.getByRole("heading", { name: "Class home" }).waitFor();
await shot(page, "08-instructor-home", true);

await page.getByRole("link", { name: "Students", exact: true }).click();
await page.getByRole("link", { name: "4", exact: true }).waitFor();
await shot(page, "09-students", true);

await page.getByRole("link", { name: "4", exact: true }).click();
await page.getByRole("heading", { name: "Scores over time" }).waitFor();
await shot(page, "10-student-detail", true);

await page.getByRole("link", { name: "Skills", exact: true }).click();
await page.getByRole("heading", { name: "Example Skill A" }).waitFor();
await shot(page, "11-skills", true);

await page.getByRole("link", { name: "Edit checklist" }).first().click();
await page.getByRole("button", { name: "Turn off" }).first().click();
await page.getByText(/turned on/).waitFor();
await shot(page, "12-checklist-editor", true);

await page.getByRole("link", { name: "Class", exact: true }).click();
await page.getByRole("heading", { name: "How the class is doing" }).waitFor();
await shot(page, "13-class-progress", true);

await page.getByRole("link", { name: "Settings", exact: true }).click();
await page.getByTestId("settings-class-code").waitFor();
await shot(page, "14-settings", true);

await browser.close();
console.log("Screenshots saved in docs/screenshots");
