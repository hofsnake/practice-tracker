import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Banner } from "../components";
import { buildStudentReport } from "../domain/reports";
import { scoreLine } from "../domain/scoring";
import { instructorFixPractice, instructorRemovePractice, type SkillPayload } from "../lib/api";
import { messageFrom } from "../lib/errors";
import { formatWhen } from "../lib/format";
import { useClassData } from "../lib/useClassData";

export function StudentPage() {
  const params = useParams();
  const studentId = Number(params.studentId);
  const { status, data, error, reload } = useClassData();
  const [openId, setOpenId] = useState<number | null>(null);
  const [checks, setChecks] = useState<Record<number, Record<number, boolean>>>({});
  const [fixStudentId, setFixStudentId] = useState<number | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const student = data?.students.find((item) => item.id === studentId) ?? null;
  const report = useMemo(() => {
    if (!data || !student) return null;
    return buildStudentReport(
      { id: student.id, studentNumber: student.studentNumber, archived: student.archived },
      data.practices,
      data.catalog,
    );
  }, [data, student]);

  const openBundle = (data?.practices ?? []).filter((row) => row.attemptId === openId && !row.deletedAt);

  function openFix(attemptId: number) {
    if (!data) return;
    const bundle = data.practices.filter((row) => row.attemptId === attemptId && !row.deletedAt);
    const next: Record<number, Record<number, boolean>> = {};
    for (const skill of bundle) {
      next[skill.skillId] = Object.fromEntries(skill.items.map((item) => [item.checklistItemId, item.isCorrect]));
    }
    setChecks(next);
    setFixStudentId(bundle[0]?.studentId ?? studentId);
    setConfirmRemove(false);
    setOpenId(attemptId);
    setFormError("");
  }

  async function saveFix() {
    if (!data || openId == null || fixStudentId == null) return;
    const skills: SkillPayload[] = openBundle.map((skill) => ({
      skill_id: skill.skillId,
      items: skill.items.map((item) => ({
        id: item.checklistItemId,
        correct: Boolean(checks[skill.skillId]?.[item.checklistItemId]),
      })),
    }));
    setBusy(true);
    setFormError("");
    try {
      await instructorFixPractice(openId, fixStudentId, skills);
      setOpenId(null);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (openId == null) return;
    setBusy(true);
    setFormError("");
    try {
      await instructorRemovePractice(openId);
      setOpenId(null);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading" && !data) return <p>Loading…</p>;
  if (!student || !report) {
    return (
      <div className="stack">
        {error ? <Banner kind="error">{error}</Banner> : <p>That student number is not on the list.</p>}
        <Link to="/instructor/students">Back to numbers</Link>
      </div>
    );
  }

  return (
    <div className="stack">
      <p className="kicker">Student number</p>
      <h1>{student.studentNumber}</h1>
      {student.archived ? <p className="fine">This number is hidden from scoring. Past practices are still here.</p> : null}
      {error ? <Banner kind="error">{error}</Banner> : null}
      {formError ? <Banner kind="error">{formError}</Banner> : null}

      <section className="stack">
        <h2>Scores over time</h2>
        {report.skills.length === 0 ? <p>No practices recorded yet.</p> : null}
        {report.skills.map((skill) => (
          <article key={skill.skillId} className="card stack tight">
            <h3>
              {skill.label}
              {skill.hidden ? <small> Hidden</small> : null}
            </h3>
            <p>
              {skill.attempts.length < 2
                ? `One practice so far: ${skill.latestPercent}%`
                : `First score ${skill.firstPercent}%. Latest score ${skill.latestPercent}%. ${skill.trend}.`}
              {skill.attemptsTo100 && skill.attempts.length > 1
                ? ` Reached 100% on attempt ${skill.attemptsTo100}.`
                : ""}
            </p>
            <ul className="plain">
              {skill.attempts.map((attempt) => (
                <li key={attempt.attemptSkillId}>
                  <button className="text-button" type="button" onClick={() => openFix(attempt.attemptId)}>
                    {formatWhen(attempt.submittedAt)} · {scoreLine(attempt.correct, attempt.total)}
                  </button>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </section>

      <section className="stack">
        <h2>Not practiced yet</h2>
        {report.notPracticed.length === 0 ? <p>Every skill that is turned on has at least one practice.</p> : null}
        <ul className="chips">
          {report.notPracticed.map((skill) => (
            <li key={skill.skillId}>{skill.label}</li>
          ))}
        </ul>
      </section>

      {openId != null && openBundle.length > 0 ? (
        <section className="card stack">
          <h2>Fix this practice</h2>
          <p className="fine">You can change the checks or the student number. The original steps stay as they were that day.</p>
          <div className="num-grid">
            {(data?.students ?? [])
              .filter((item) => !item.archived)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="num-btn"
                  aria-pressed={item.id === fixStudentId}
                  onClick={() => setFixStudentId(item.id)}
                >
                  {item.studentNumber}
                </button>
              ))}
          </div>
          {openBundle.map((skill) => (
            <div key={skill.attemptSkillId} className="stack tight">
              <h3>{skill.currentSkillName ?? skill.skillNameSnapshot}</h3>
              {skill.items
                .slice()
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map((item) => (
                  <button
                    key={item.checklistItemId}
                    type="button"
                    className="check-row"
                    aria-pressed={Boolean(checks[skill.skillId]?.[item.checklistItemId])}
                    onClick={() =>
                      setChecks((current) => ({
                        ...current,
                        [skill.skillId]: {
                          ...current[skill.skillId],
                          [item.checklistItemId]: !current[skill.skillId]?.[item.checklistItemId],
                        },
                      }))
                    }
                  >
                    <span className="box" aria-hidden="true" />
                    <span>{item.body}</span>
                  </button>
                ))}
            </div>
          ))}
          <button className="btn" type="button" disabled={busy} onClick={() => void saveFix()}>
            Save fixes
          </button>
          {confirmRemove ? (
            <button className="btn danger" type="button" disabled={busy} onClick={() => void remove()}>
              Yes, remove this practice
            </button>
          ) : (
            <button className="btn danger" type="button" onClick={() => setConfirmRemove(true)}>
              Remove this practice
            </button>
          )}
          <button className="btn secondary" type="button" onClick={() => setOpenId(null)}>
            Close
          </button>
        </section>
      ) : null}
    </div>
  );
}
