import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Banner } from "../components";
import { LineChart, STATUS_COLOR } from "../charts";
import { statusLabel } from "../domain/analysis";
import { buildStudentInsights } from "../domain/insights";
import { THRESHOLDS } from "../domain/thresholds";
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
  const insights = useMemo(() => {
    if (!data || !student) return null;
    return buildStudentInsights(
      { id: student.id, studentNumber: student.studentNumber, archived: student.archived },
      data.practices,
      data.catalog,
    );
  }, [data, student]);
  const report = insights?.report ?? null;
  const fixRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (openId != null) fixRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [openId]);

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

  const flaggedSkillIds = new Set((insights?.flags ?? []).map((flag) => flag.skillId));
  const skillCards = report.skills
    .slice()
    .sort((a, b) => Number(flaggedSkillIds.has(b.skillId)) - Number(flaggedSkillIds.has(a.skillId)));
  const catalogOrder = new Map((data?.catalog ?? []).map((skill, index) => [skill.id, index]));
  const summarySkills = [
    ...report.skills.map((skill) => ({
      skillId: skill.skillId,
      label: skill.label,
      hidden: skill.hidden,
      status: skill.analysis.status,
      latestPercent: skill.analysis.latestPercent,
      recentAverage: skill.analysis.recentAverage,
      attempts: skill.analysis.attempts,
    })),
    ...report.notPracticed.map((skill) => ({
      skillId: skill.skillId,
      label: skill.label,
      hidden: false,
      status: "not-practiced" as const,
      latestPercent: null as number | null,
      recentAverage: null as number | null,
      attempts: 0,
    })),
  ].sort((a, b) => (catalogOrder.get(a.skillId) ?? 999) - (catalogOrder.get(b.skillId) ?? 999) || a.skillId - b.skillId);
  const allAttempts = report.skills
    .flatMap((skill) => skill.attempts.map((attempt) => ({ ...attempt, label: skill.label })))
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt) || b.attemptSkillId - a.attemptSkillId);
  const flags = insights?.flags ?? [];

  return (
    <div className="stack">
      <p className="kicker">Student number</p>
      <h1>{student.studentNumber}</h1>
      {student.archived ? <p className="fine">This number is hidden from scoring. Past practices are still here.</p> : null}
      {error ? <Banner kind="error">{error}</Banner> : null}
      {formError ? <Banner kind="error">{formError}</Banner> : null}

      <p className="fine">
        Practiced {insights?.skillsPracticed ?? 0} of {insights?.skillsAvailable ?? 0} skills
        {report.skills.length === 0 ? "." : `, ${allAttempts.length} ${allAttempts.length === 1 ? "practice" : "practices"} in all.`}
      </p>

      <section className="stack tight" data-testid="skill-summary">
        <h2>Skill summary</h2>
        <p className="fine">Each skill at a glance. The graphs below still show every attempt.</p>
        <ul className="skill-summary">
          {summarySkills.map((skill) => (
            <li key={skill.skillId}>
              <a className="skill-tile" href={`#skill-${skill.skillId}`} onClick={(event) => {
                event.preventDefault();
                document.getElementById(`skill-${skill.skillId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}>
                <span className="skill-tile-bar" style={{ background: STATUS_COLOR[skill.status] }} aria-hidden="true" />
                <span className="skill-tile-body">
                  <strong>{skill.label}</strong>
                  {skill.hidden ? <small> Hidden</small> : null}
                  <span className="fine">{statusLabel(skill.status)}</span>
                  <span className="skill-tile-score">
                    {skill.attempts === 0
                      ? "No score yet"
                      : skill.attempts === 1
                        ? `Latest ${skill.latestPercent}%`
                        : `Latest ${skill.latestPercent}% · recent avg ${skill.recentAverage}%`}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className={`card stack ${flags.length === 0 ? "flag-card none" : "flag-card"}`} data-testid="red-flags">
        <h2>{flags.length === 0 ? "No red flags" : `Red flags (${flags.length})`}</h2>
        {flags.length === 0 ? (
          <p>
            {report.skills.length === 0
              ? "No practices recorded yet, so there is nothing to flag."
              : "Nothing stands out right now."}
          </p>
        ) : (
          <ul className="flag-list">
            {flags.map((flag, index) => (
              <li key={`${flag.kind}-${flag.skillId}-${index}`}>
                <b>{flag.skillLabel}</b>
                <span>{flag.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack">
        <h2>Progress by skill</h2>
        {report.skills.length === 0 ? <p>No practices recorded yet.</p> : null}
        {skillCards.map((skill) => {
          const a = skill.analysis;
          const n = skill.history.length;
          const every = Math.max(1, Math.ceil(n / 8));
          return (
            <article key={skill.skillId} id={`skill-${skill.skillId}`} className="card stack tight">
              <h3>
                {skill.label}
                {skill.hidden ? <small> Hidden</small> : null}
              </h3>
              <p>
                <span className="badge" style={{ background: STATUS_COLOR[a.status] }}>
                  {statusLabel(a.status)}
                </span>
              </p>
              <LineChart
                ariaLabel={`Scores over time for ${skill.label}: ${skill.history.map((h) => `${h.percent} percent`).join(", ")}`}
                xMin={1}
                xMax={Math.max(1, n)}
                yMax={100}
                yTicks={[0, 50, 100]}
                yUnit="%"
                refLines={[{ y: 100, label: "100%" }]}
                xTicks={skill.history.map((_, i) => ({ x: i + 1, label: String(i + 1) })).filter((_, i) => i % every === 0)}
                series={[{ name: skill.label, color: "#0e6b66", points: skill.history.map((h, i) => ({ x: i + 1, y: h.percent })) }]}
              />
              <p className="fine">Attempt number along the bottom, score up the side.</p>
              <p className="mini-line">
                <span>First {a.firstPercent}%</span>
                <span>Latest {a.latestPercent}%</span>
                {n > 1 ? (
                  <span>
                    Last {Math.min(THRESHOLDS.recentWindow, n)} averaged {a.recentAverage}%
                  </span>
                ) : null}
                {n > 1 ? <span>{skill.trend}</span> : null}
                {a.attemptsTo100 ? <span>100% on attempt {a.attemptsTo100}</span> : <span>No 100% yet</span>}
              </p>
            </article>
          );
        })}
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

      <details className="card" data-testid="all-attempts">
        <summary>See all attempts ({allAttempts.length}) and fix or remove one</summary>
        <ul className="plain">
          {allAttempts.map((attempt) => (
            <li key={attempt.attemptSkillId}>
              <button className="text-button" type="button" onClick={() => openFix(attempt.attemptId)}>
                {attempt.label} · {formatWhen(attempt.submittedAt)} · {scoreLine(attempt.correct, attempt.total)}
              </button>
            </li>
          ))}
        </ul>
      </details>

      {openId != null && openBundle.length > 0 ? (
        <section className="card stack" ref={fixRef}>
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
