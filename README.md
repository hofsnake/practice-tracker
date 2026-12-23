# ABSC 370 Practice Tracker

A phone-friendly web app for scoring hands-on practice in class. Students work in pairs. One person performs a skill. The other scores them against a checklist the instructor controls. The instructor can see each student, the whole class, and download Excel.

This is the first version. It covers the must-haves from Dr. Reagan McGee's spec (December 2026). It does not include a student self-view, teaching-assistant access, formal test-day results, or multiple semesters.

No course content is built in. The database seed is clearly labeled example data (`Example Skill A`, student numbers 1–12) so the app can be clicked through. Replace it with the real roster and checklists.

## Privacy

Students are stored as instructor-assigned numbers only.

- The app never asks for or stores a student name, email, or university ID.
- Student numbers are digits only, up to 6 digits, so a name cannot be typed into that field.
- There is no notes field and no record of which person scored.
- A scoring phone keeps a random key in its own browser so it can fix a mistake during the edit window. That key is not a person, is not shown, and is not included in Excel.
- Hiding a skill or a student number archives it. Past practices stay in the database and in the download.
- A skill or sub-skill that has never been scored can be deleted. A skill that has any saved practice, including a removed one, can only be hidden.

The instructor account is a real login. Students do not get accounts. They enter a class code, then tap a number. The class code can only score. It cannot open instructor pages.

## How a practice is scored

1. Enter the class code (the phone remembers it until the tab is closed).
2. Tap the student number. Anyone can score any number, including their own.
3. Tap one or more skills. Each skill still gets its own score.
4. Check the steps they did correctly. An unchecked step counts as missed.
5. Tap **Save this practice**. The time is saved automatically.
6. On the confirmation screen, tap **Score again** to score the same student number and the same skill or skills with a fresh unchecked checklist. **Score another student** still goes back to the number list.

The score is the percent of steps that were turned on, rounded to the nearest whole number. 5 of 6 is 83%. 5 of 5 is 100%.

If the instructor later adds, rewords, reorders, or turns steps off, old practices keep the steps, wording, and score from the moment they were saved. A new practice uses the checklist as it is now.

The same phone can fix or remove a practice for **2 hours** by default (Settings, 15 minutes to 8 hours). After that, only the instructor can change it. Removing a practice hides it from the class views. It stays on the **Removed attempts** sheet in Excel.

## Instructor pages

- **Student numbers** — add, renumber, or hide a number.
- **Skills and checklists** — create skills and sub-skills, rename, reorder, hide, delete a skill that has never been scored, and edit steps. **Turn off** means that step stays on the checklist but does not count until it is turned back on. Delete asks for confirmation and is refused if the skill or any of its sub-skills has ever been scored.
- **How the class is doing** — **Students to check** sits near the top of Overview. Skills and sub-skills are labeled and grouped, and each group can be folded. Other tabs show how often each skill was practiced, which steps are missed most, and how many students have reached 100% plus how many attempts that took. Hidden student numbers are left out of these counts. Their practices still export.
- **Student page** — a compact summary at the top shows each skill's status, latest score, and recent average. The per-skill graphs stay below it.
- **Download Excel** — a fresh workbook, not a copy of an old spreadsheet.
- **Settings** — class code and the fix window.

Improvement on a student page is the trend across every practice of that skill (improving, holding steady, or going down), with the first and latest scores shown beside it.

A student is flagged for not hitting 100% consistently when they have scored 100% on that skill at least once, and at least 2 of their most recent up-to-5 attempts on that skill are below 100%. One miss after a 100% does not raise this flag.

### Excel workbook

| Sheet | What a row is |
| --- | --- |
| Attempts | One practice of one skill, with Item 1, Item 1 correct, and so on |
| Attempt steps | One checklist step, easier to filter |
| Student skills | First score, latest score, trend, and attempts to reach 100% |
| Class summary | Times practiced, students at 100%, median attempts to get there, and how many students are not hitting 100% consistently |
| Missed steps | Times scored, times missed, miss percent |
| Students | Number and whether it is hidden |
| Skills | Steps turned on, turned off, and removed |
| Removed attempts | Practices that were removed, kept on purpose |

Times in Date and Time columns use the timezone of the computer that downloads the file. Submitted (UTC) is the exact stored time.

## Run it locally

You need Node.js 22+, Docker, and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```bash
npm install
supabase start
npm run env:sync
npm run db:reset
npm run dev
```

Open http://127.0.0.1:5173

| | |
| --- | --- |
| Instructor email | `instructor@example.com` |
| Password | `local-demo-password` |
| Class code | `example-class` |

These are for the local demo only. Change them before a real class. The local password is created by `scripts/ensure-instructor.mjs` after each database reset.

`npm test` checks scoring, checklist versioning, partial checklists, trends, and the Excel rows without a database. `npm run test:db` runs the same rules against the local database (submit, edit the live checklist, confirm the old practice is unchanged, edit window, archive).

Phone-size screenshots of the scoring flow and instructor pages are in `docs/screenshots/`. Regenerate them with the dev server running and `npm run screenshots`.

### Local config

`supabase/config.jsonc` turns off public sign-up and turns off services this app does not use (Realtime, Storage, Studio, analytics, edge functions). Auth, Postgres, and the Data API stay on. Turn a service back on in that file if you want it.

The migration sets `auto_expose_new_tables` off for the local API and then grants access explicitly. The anonymous key can call the scoring functions only. It cannot read tables.

## Deploy

1. Create a Supabase project (Postgres 17 to match `supabase/config.jsonc`). If project creation offers **Automatically expose new tables**, leave it off. The migration grants the access it needs.
2. In Authentication, keep email sign-in on and **disable new sign-ups**. Set the site URL to the address where you will host the site, and add that address under redirect URLs.
3. Apply the database:

   ```bash
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

   Or paste `supabase/migrations/20261207194820_practice_tracker.sql` and then `supabase/migrations/20261223010000_delete_unused_skills.sql` into the SQL editor. Do not run `supabase/seed.sql` on a real class unless you want the example numbers and example skills. The first migration's class code starts as `change-me-now`. The second migration only adds a safe delete for skills that have never been scored. It does not change existing students, skills, or practices.
4. In Authentication, create the instructor user. Then, in the SQL editor:

   ```sql
   insert into public.instructors (user_id)
   select id from auth.users
   where email = 'you@example.edu';
   ```

5. Build the site with the project's API URL and anon (or publishable) key. Never put the service role key in the frontend or in a `VITE_` variable.

   ```bash
   VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co \
   VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY \
   npm run build
   ```

6. Host the `dist/` folder as a static site. Cloudflare Pages, Netlify, or Vercel all work. Set the same two variables in the host's build environment:

   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`

7. Sign in, open Settings, and set a class code before anyone scores. Then add student numbers and the real skills.

Local scripts also read `SUPABASE_SERVICE_ROLE_KEY` and `DB_URL`. Those stay on your machine. They are not part of the hosted site.
