import { useState } from "react";
import { Link } from "react-router-dom";
import { StatusBar, StatusLegend, SegmentBar } from "../charts";
import { summaryLine } from "../domain/analysis";
import { THRESHOLDS } from "../domain/thresholds";
import { useClassContext } from "./ClassLayout";

const GROUP_COLORS = { notStarted: "#d3cbbd", needsAttention: "#b84a2e", practicing: "#0e6b66" };

export function ClassOverviewPage() {
  const { insights, classSize } = useClassContext();
  const [showAll, setShowAll] = useState(false);
  const { groups, students, report } = insights;

  const attention = students
    .filter((student) => student.group === "needs-attention")
    .sort((a, b) => b.flags.length - a.flags.length || a.studentNumber.localeCompare(b.studentNumber, undefined, { numeric: true }));
  const shownAttention = showAll ? attention : attention.slice(0, THRESHOLDS.attentionListShow);
  const notStarted = students.filter((student) => student.group === "not-started");
  const skills = report.skills.filter((skill) => !skill.hidden);

  return (
    <div className="stack">
      <p className="lede">
        Counts use the {classSize} student numbers that are not hidden. A student who has not practiced is kept apart from
        one who is practicing and struggling.
      </p>

      <div className="stat-grid">
        <div className="stat">
          <strong>{insights.totalPractices}</strong>
          <span>practices saved</span>
        </div>
        <div className="stat">
          <strong>{groups.practicing + groups.needsAttention}</strong>
          <span>of {classSize} have practiced</span>
        </div>
        <div className="stat">
          <strong>{groups.notStarted}</strong>
          <span>haven't practiced yet</span>
        </div>
        <div className="stat">
          <strong>{groups.needsAttention}</strong>
          <span>practicing, with a red flag</span>
        </div>
      </div>

      <section className="stack tight card">
        <h2>Students</h2>
        <SegmentBar
          label="Students"
          segments={[
            { key: "p", label: "Practicing, no red flags", value: groups.practicing, color: GROUP_COLORS.practicing },
            { key: "a", label: "Practicing, with a red flag", value: groups.needsAttention, color: GROUP_COLORS.needsAttention },
            { key: "n", label: "Haven't practiced", value: groups.notStarted, color: GROUP_COLORS.notStarted, dark: true },
          ]}
        />
        <ul className="legend">
          <li>
            <span className="swatch" style={{ background: GROUP_COLORS.practicing }} /> Practicing, no red flags
          </li>
          <li>
            <span className="swatch" style={{ background: GROUP_COLORS.needsAttention }} /> Practicing, with a red flag
          </li>
          <li>
            <span className="swatch" style={{ background: GROUP_COLORS.notStarted }} /> Haven't practiced
          </li>
        </ul>
      </section>

      <section className="stack">
        <h2>Where each skill stands</h2>
        <StatusLegend />
        {skills.length === 0 ? <p>No skills yet.</p> : null}
        {skills.map((skill) => (
          <article key={skill.skillId} className="card stack tight">
            <h3>{skill.label}</h3>
            <StatusBar counts={skill.counts} label={skill.label} />
            <p className="fine">{summaryLine(skill.counts)}</p>
            <p className="mini-line">
              <span>
                Practiced {skill.timesPracticed} {skill.timesPracticed === 1 ? "time" : "times"}
              </span>
              {skill.recentAverage === null ? null : <span>Recent average {skill.recentAverage}%</span>}
              {skill.medianAttemptsTo100 === null ? null : (
                <span>
                  Median {skill.medianAttemptsTo100} {skill.medianAttemptsTo100 === 1 ? "attempt" : "attempts"} to reach 100%
                </span>
              )}
            </p>
          </article>
        ))}
      </section>

      <section className="stack">
        <h2>Students to check</h2>
        {attention.length === 0 ? <p>No red flags right now.</p> : null}
        <ul className="plain">
          {shownAttention.map((student) => (
            <li key={student.id} className="card stack tight">
              <Link className="num-link" to={`/instructor/students/${student.id}`}>
                {student.studentNumber}
              </Link>
              <p className="fine">
                {student.flags.length} {student.flags.length === 1 ? "red flag" : "red flags"}
              </p>
              <p>
                <b>{student.flags[0]?.skillLabel}:</b> {student.flags[0]?.text}
              </p>
            </li>
          ))}
        </ul>
        {attention.length > shownAttention.length ? (
          <button className="btn secondary" type="button" onClick={() => setShowAll(true)}>
            Show all {attention.length}
          </button>
        ) : null}
      </section>

      <section className="stack">
        <h2>Haven't practiced at all</h2>
        {notStarted.length === 0 ? <p>Every student number has at least one practice.</p> : null}
        <ul className="chips">
          {notStarted.map((student) => (
            <li key={student.id}>
              <Link to={`/instructor/students/${student.id}`}>{student.studentNumber}</Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
