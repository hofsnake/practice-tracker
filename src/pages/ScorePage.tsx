import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Banner, Field, Shell } from "../components";
import { scoreLine } from "../domain/scoring";
import { parseClassCode, parseStudentNumber } from "../domain/validate";
import {
  forgetClassCode,
  instructorSignedIn,
  loadRoster,
  recentPractices,
  rememberClassCode,
  removeOwnPractice,
  signOutInstructor,
  storedClassCode,
  submitPractice,
  updateOwnPractice,
  type Roster,
  type RosterSkill,
  type SavedPractice,
  type SkillPayload,
} from "../lib/api";
import { messageFrom } from "../lib/errors";
import { formatWhen } from "../lib/format";

type Step = "code" | "student" | "skills" | "checklist" | "saved" | "recent" | "fix";
type Checks = Record<number, Record<number, boolean>>;

function groups(skills: RosterSkill[]) {
  const tops = skills.filter((skill) => skill.parent_id == null).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  return tops.map((parent) => ({
    parent,
    children: skills
      .filter((skill) => skill.parent_id === parent.id)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id),
  }));
}

function checksFromPractice(practice: SavedPractice): Checks {
  const checks: Checks = {};
  for (const skill of practice.skills) {
    checks[skill.skill_id] = Object.fromEntries(skill.items.map((item) => [item.id, item.correct]));
  }
  return checks;
}

function payloadFrom(skills: RosterSkill[], selected: number[], checks: Checks): SkillPayload[] {
  return selected.map((skillId) => {
    const skill = skills.find((item) => item.id === skillId);
    const mark = checks[skillId] ?? {};
    return {
      skill_id: skillId,
      items: (skill?.items ?? []).map((item) => ({ id: item.id, correct: Boolean(mark[item.id]) })),
    };
  });
}

function tally(skill: RosterSkill, mark: Record<number, boolean> | undefined) {
  const correct = skill.items.filter((item) => mark?.[item.id]).length;
  return { correct, total: skill.items.length };
}

export function ScorePage() {
  const [step, setStep] = useState<Step>("code");
  const [code, setCode] = useState(storedClassCode());
  const [roster, setRoster] = useState<Roster | null>(null);
  const [studentId, setStudentId] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [checks, setChecks] = useState<Checks>({});
  const [saved, setSaved] = useState<SavedPractice | null>(null);
  const [recent, setRecent] = useState<SavedPractice[]>([]);
  const [fixing, setFixing] = useState<SavedPractice | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    void instructorSignedIn().then(setSignedIn);
    const stored = storedClassCode();
    if (!stored) return;
    void loadRoster(stored)
      .then((next) => {
        setRoster(next);
        setStep("student");
      })
      .catch(() => {
        forgetClassCode();
        setCode("");
      });
  }, []);

  const student = roster?.students.find((item) => item.id === studentId) ?? null;
  const chosenSkills = useMemo(() => {
    if (!roster) return [];
    if (fixing) {
      return fixing.skills.map((skill) => ({
        id: skill.skill_id,
        name: skill.parent_name ? `${skill.parent_name} · ${skill.name}` : skill.name,
        parent_id: null,
        sort_order: 0,
        items: skill.items.map((item) => ({ id: item.id, body: item.body, sort_order: item.sort_order })),
      }));
    }
    return roster.skills.filter((skill) => selected.includes(skill.id));
  }, [roster, selected, fixing]);

  async function openCode(nextCode: string) {
    setBusy(true);
    setError("");
    try {
      const next = await loadRoster(nextCode);
      rememberClassCode(nextCode);
      setCode(nextCode);
      setRoster(next);
      setStudentId(null);
      setSelected([]);
      setStep("student");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function reloadRoster() {
    if (!code) return;
    setBusy(true);
    setError("");
    try {
      const next = await loadRoster(code);
      setRoster(next);
      setError("Checklists reloaded.");
    } catch (err) {
      const text = messageFrom(err);
      if (text.includes("class code")) {
        forgetClassCode();
        setStep("code");
      }
      setError(text);
    } finally {
      setBusy(false);
    }
  }

  function toggleSkill(id: number) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function startChecklist() {
    if (!roster) return;
    const next: Checks = {};
    for (const skill of roster.skills.filter((item) => selected.includes(item.id))) {
      next[skill.id] = Object.fromEntries(skill.items.map((item) => [item.id, false]));
    }
    setChecks(next);
    setFixing(null);
    setError("");
    setStep("checklist");
  }

  function toggleItem(skillId: number, itemId: number) {
    setChecks((current) => ({
      ...current,
      [skillId]: { ...current[skillId], [itemId]: !current[skillId]?.[itemId] },
    }));
  }

  async function saveNew() {
    if (!roster || studentId == null) return;
    setBusy(true);
    setError("");
    try {
      const result = await submitPractice(code, studentId, payloadFrom(roster.skills, selected, checks));
      setSaved(result);
      setStep("saved");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function scoreAgain() {
    if (!saved || !code) return;
    const nextStudentId = saved.student_id;
    const nextSelected = saved.skills.map((skill) => skill.skill_id);
    setBusy(true);
    setError("");
    try {
      const next = await loadRoster(code);
      const available = nextSelected.filter((id) => next.skills.some((skill) => skill.id === id && skill.items.length > 0));
      setRoster(next);
      setStudentId(nextStudentId);
      setSelected(available);
      setSaved(null);
      setFixing(null);
      if (available.length === 0) {
        setChecks({});
        setError("Those skills are not available to score right now. Pick the skills again.");
        setStep("skills");
        return;
      }
      const fresh: Checks = {};
      for (const skill of next.skills.filter((item) => available.includes(item.id))) {
        fresh[skill.id] = Object.fromEntries(skill.items.map((item) => [item.id, false]));
      }
      setChecks(fresh);
      setStep("checklist");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function openRecent() {
    setBusy(true);
    setError("");
    try {
      setRecent(await recentPractices(code));
      setStep("recent");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  function beginFix(practice: SavedPractice) {
    setFixing(practice);
    setStudentId(practice.student_id);
    setChecks(checksFromPractice(practice));
    setSelected(practice.skills.map((skill) => skill.skill_id));
    setError("");
    setStep("fix");
  }

  async function saveFix() {
    if (!fixing || studentId == null) return;
    setBusy(true);
    setError("");
    try {
      const skills = fixing.skills.map((skill) => ({
        skill_id: skill.skill_id,
        items: skill.items.map((item) => ({ id: item.id, correct: Boolean(checks[skill.skill_id]?.[item.id]) })),
      }));
      const result = await updateOwnPractice(code, fixing.attempt_id, studentId, skills);
      setSaved(result);
      setFixing(null);
      setStep("saved");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeFix() {
    if (!fixing) return;
    setBusy(true);
    setError("");
    try {
      await removeOwnPractice(code, fixing.attempt_id);
      setFixing(null);
      setStep("student");
      setError("That practice was removed.");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  const filteredStudents = (roster?.students ?? []).filter((item) => {
    const query = parseStudentNumber(filter) ?? filter.replace(/\D/g, "");
    return query === "" || item.student_number.includes(query);
  });

  return (
    <Shell
      title={
        step === "code"
          ? "Class code"
          : step === "student"
            ? "Who practiced?"
            : step === "skills"
              ? "Which skills?"
              : step === "saved"
                ? "Saved"
                : step === "recent"
                  ? "Recent scores"
                  : "Check the steps"
      }
      lede={
        step === "code"
          ? "The instructor shares this with the class. It is not a personal login."
          : step === "student"
            ? "Tap the student number. You can score any number, including your own."
            : step === "skills"
              ? "Tap every skill in this practice. You can pick more than one."
              : step === "checklist" || step === "fix"
                ? "Check each step they did correctly. Leave a step unchecked if they missed it."
                : undefined
      }
      back={step === "code" ? { to: "/", label: "Home" } : undefined}
    >
      {signedIn ? (
        <Banner kind="ok">
          This phone is signed in as the instructor.{" "}
          <button
            className="text-button"
            type="button"
            onClick={() => {
              void signOutInstructor().then(() => setSignedIn(false));
            }}
          >
            Sign out before handing it to a student.
          </button>
        </Banner>
      ) : null}
      {error ? <Banner kind={error === "Checklists reloaded." || error.startsWith("That practice was removed") ? "ok" : "error"}>{error}</Banner> : null}

      {step === "code" ? (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = parseClassCode(code);
            if (!parsed) {
              setError("Use the class code from the instructor. Letters, numbers, and hyphens only.");
              return;
            }
            void openCode(parsed);
          }}
        >
          <Field label="Class code">
            <input
              data-testid="class-code"
              value={code}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <button className="btn" type="submit" disabled={busy} data-testid="class-code-continue">
            {busy ? "Checking…" : "Continue"}
          </button>
          {import.meta.env.DEV ? <p className="fine">Local demo code: example-class</p> : null}
        </form>
      ) : null}

      {step === "student" && roster ? (
        <div className="stack">
          <Field label="Find a number" hint="Digits only.">
            <input
              inputMode="numeric"
              value={filter}
              data-testid="student-filter"
              onChange={(event) => setFilter(event.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </Field>
          <div className="num-grid">
            {filteredStudents.map((item) => (
              <button
                key={item.id}
                type="button"
                className="num-btn"
                data-testid={`student-${item.student_number}`}
                onClick={() => {
                  setStudentId(item.id);
                  setSelected([]);
                  setError("");
                  setStep("skills");
                }}
              >
                {item.student_number}
              </button>
            ))}
          </div>
          {filteredStudents.length === 0 ? <p>No number matches.</p> : null}
          <button className="btn secondary" type="button" onClick={() => void openRecent()}>
            Fix a score from this phone
          </button>
          <button
            className="text-button"
            type="button"
            onClick={() => {
              forgetClassCode();
              setStep("code");
            }}
          >
            Use a different class code
          </button>
        </div>
      ) : null}

      {step === "skills" && roster ? (
        <div className="stack">
          <p className="who">Student {student?.student_number}</p>
          {groups(roster.skills).map(({ parent, children }) => (
            <section key={parent.id} className="stack tight">
              {parent.items.length > 0 ? (
                <SelectSkill skill={parent} label={parent.name} pressed={selected.includes(parent.id)} onToggle={toggleSkill} />
              ) : (
                <h2>{parent.name}</h2>
              )}
              {children.map((child) => (
                <SelectSkill
                  key={child.id}
                  skill={child}
                  label={child.name}
                  pressed={selected.includes(child.id)}
                  onToggle={toggleSkill}
                />
              ))}
            </section>
          ))}
          <div className="sticky-bar stack">
            <button className="btn" type="button" disabled={selected.length === 0} onClick={startChecklist}>
              {selected.length === 0 ? "Pick at least one skill" : `Show ${selected.length === 1 ? "checklist" : `${selected.length} checklists`}`}
            </button>
            <button className="btn secondary" type="button" onClick={() => setStep("student")}>
              Back to numbers
            </button>
          </div>
        </div>
      ) : null}

      {(step === "checklist" || step === "fix") && roster ? (
        <div className="stack">
          <p className="who">Student {roster.students.find((item) => item.id === studentId)?.student_number ?? fixing?.student_number}</p>
          {step === "fix" ? (
            <details className="card">
              <summary>Wrong student number?</summary>
              <div className="num-grid">
                {roster.students.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="num-btn"
                    aria-pressed={item.id === studentId}
                    onClick={() => setStudentId(item.id)}
                  >
                    {item.student_number}
                  </button>
                ))}
              </div>
            </details>
          ) : null}
          {chosenSkills.map((skill) => {
            const mark = checks[skill.id] ?? {};
            const score = tally(skill, mark);
            const parent = roster.skills.find((item) => item.id === skill.parent_id);
            const title = parent ? `${parent.name} · ${skill.name}` : skill.name;
            return (
              <section key={skill.id} className="stack tight">
                <h2>
                  {title}
                  <span> {scoreLine(score.correct, score.total)}</span>
                </h2>
                {skill.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="check-row"
                    aria-pressed={Boolean(mark[item.id])}
                    data-testid={`item-${item.id}`}
                    onClick={() => toggleItem(skill.id, item.id)}
                  >
                    <span className="box" aria-hidden="true" />
                    <span>{item.body}</span>
                  </button>
                ))}
              </section>
            );
          })}
          <div className="sticky-bar stack">
            <button
              className="btn"
              type="button"
              disabled={busy}
              data-testid="save-practice"
              onClick={() => void (step === "fix" ? saveFix() : saveNew())}
            >
              {busy ? "Saving…" : step === "fix" ? "Save fixes" : "Save this practice"}
            </button>
            {step === "checklist" ? (
              <button className="btn secondary" type="button" onClick={() => void reloadRoster()}>
                Reload steps
              </button>
            ) : (
              <button className="btn danger" type="button" disabled={busy} onClick={() => void removeFix()}>
                Remove this practice
              </button>
            )}
            <button className="btn secondary" type="button" onClick={() => setStep(step === "fix" ? "recent" : "skills")}>
              Back
            </button>
          </div>
        </div>
      ) : null}

      {step === "saved" && saved ? (
        <div className="stack">
          <p className="who">
            Student {saved.student_number} · {formatWhen(saved.submitted_at)}
          </p>
          <ul className="plain">
            {saved.skills.map((skill) => (
              <li key={skill.skill_id}>
                <strong>{skill.parent_name ? `${skill.parent_name} · ${skill.name}` : skill.name}</strong>
                <span className="score-line">{scoreLine(skill.correct, skill.total)}</span>
              </li>
            ))}
          </ul>
          <button
            className="btn"
            type="button"
            data-testid="score-again"
            disabled={busy}
            onClick={() => void scoreAgain()}
          >
            {busy ? "Opening checklist…" : "Score again"}
          </button>
          <p className="fine">Same student number and the same skill{saved.skills.length === 1 ? "" : "s"}, with a fresh unchecked checklist.</p>
          <button
            className="btn secondary"
            type="button"
            data-testid="score-another"
            onClick={() => {
              setStudentId(null);
              setSelected([]);
              setChecks({});
              setSaved(null);
              setError("");
              setStep("student");
            }}
          >
            Score another student
          </button>
          <button className="btn secondary" type="button" data-testid="fix-this" onClick={() => beginFix(saved)}>
            Fix this score
          </button>
          <Link className="text-button" to="/">
            Done
          </Link>
        </div>
      ) : null}

      {step === "recent" ? (
        <div className="stack">
          {recent.length === 0 ? <p>No scores from this phone can be changed right now.</p> : null}
          {recent.map((practice) => (
            <button key={practice.attempt_id} type="button" className="list-btn" onClick={() => beginFix(practice)}>
              <strong>Student {practice.student_number}</strong>
              <span>{formatWhen(practice.submitted_at)}</span>
              <span>
                {practice.skills.map((skill) => `${skill.name} ${scoreLine(skill.correct, skill.total)}`).join(" · ")}
              </span>
            </button>
          ))}
          <button className="btn secondary" type="button" onClick={() => setStep("student")}>
            Back to numbers
          </button>
        </div>
      ) : null}
    </Shell>
  );
}

function SelectSkill({
  skill,
  label,
  pressed,
  onToggle,
}: {
  skill: RosterSkill;
  label: string;
  pressed: boolean;
  onToggle: (id: number) => void;
}) {
  return (
    <button type="button" className="select-row" aria-pressed={pressed} onClick={() => onToggle(skill.id)}>
      <span className="box" aria-hidden="true" />
      <span>
        {label}
        <small>{skill.items.length === 1 ? "1 step" : `${skill.items.length} steps`}</small>
      </span>
    </button>
  );
}
