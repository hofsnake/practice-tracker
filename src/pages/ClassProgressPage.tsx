import { useMemo, useState } from "react";
import { BarList, LineChart, StatusBar, StatusLegend } from "../charts";
import { summaryLine } from "../domain/analysis";
import { useClassContext } from "./ClassLayout";

function shortDate(ms: number): string {
  const date = new Date(ms);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function ClassProgressPage() {
  const { insights, classSize } = useClassContext();
  const skills = insights.report.skills.filter((skill) => !skill.hidden);
  const busiest = useMemo(
    () => skills.slice().sort((a, b) => b.timesPracticed - a.timesPracticed)[0]?.skillId ?? null,
    [skills],
  );
  const [picked, setPicked] = useState<number | null>(null);
  const skillId = picked ?? busiest;
  const skill = skills.find((item) => item.skillId === skillId) ?? null;
  const points = skillId == null ? [] : (insights.timelines[skillId] ?? []);

  if (!skill) return <p>No skills yet.</p>;

  const xMin = points[0]?.t ?? 0;
  const xLast = points[points.length - 1]?.t ?? 0;
  const xMax = xLast > xMin ? xLast : xMin + 86_400_000;
  const yMax = Math.max(1, classSize);
  const mid = Math.round(yMax / 2);
  const yTicks = [...new Set([0, mid, yMax])];
  const xTicks =
    points.length === 0
      ? []
      : [0, 1 / 3, 2 / 3, 1].map((share) => ({ x: xMin + (xMax - xMin) * share, label: shortDate(xMin + (xMax - xMin) * share) }));

  return (
    <div className="stack">
      <p className="lede">
        How many students have started this skill and how many have scored 100%, as the weeks go by. Out of {classSize}{" "}
        student numbers.
      </p>
      <label className="field">
        <span>Skill</span>
        <select className="picker" value={skill.skillId} onChange={(event) => setPicked(Number(event.target.value))}>
          {skills.map((item) => (
            <option key={item.skillId} value={item.skillId}>
              {item.label}
            </option>
          ))}
        </select>
      </label>

      <section className="card stack">
        <h2>{skill.label}</h2>
        {points.length === 0 ? (
          <p>Nobody has practiced this skill yet.</p>
        ) : (
          <>
            <LineChart
              ariaLabel={`Students who have practiced and students who reached 100 percent, ${skill.label}`}
              xMin={xMin}
              xMax={xMax}
              yMax={yMax}
              yTicks={yTicks}
              xTicks={xTicks}
              series={[
                { name: "Practiced", color: "#8a9aa8", shape: "step", dashed: true, points: points.map((p) => ({ x: p.t, y: p.practiced })) },
                { name: "Reached 100%", color: "#0e6b66", shape: "step", points: points.map((p) => ({ x: p.t, y: p.reached100 })) },
              ]}
            />
            <ul className="legend">
              <li>
                <span className="swatch" style={{ background: "#8a9aa8" }} /> Students who have practiced
              </li>
              <li>
                <span className="swatch" style={{ background: "#0e6b66" }} /> Students who reached 100%
              </li>
            </ul>
          </>
        )}
      </section>

      <section className="card stack tight">
        <h2>Where students are now</h2>
        <StatusBar counts={skill.counts} label={skill.label} />
        <StatusLegend />
        <p className="fine">{summaryLine(skill.counts)}</p>
        {skill.recentAverage === null ? null : (
          <p className="fine">Class recent average: {skill.recentAverage}% (average of each student's last few attempts).</p>
        )}
      </section>

      <section className="card stack">
        <h2>Tries to reach 100%</h2>
        {skill.attemptsTo100.length === 0 ? (
          <p>Nobody has reached 100% on this skill yet.</p>
        ) : (
          <BarList
            max={Math.max(...skill.attemptsTo100.map((bucket) => bucket.students))}
            rows={skill.attemptsTo100.map((bucket) => ({
              key: bucket.attempts,
              title: bucket.attempts === 1 ? "First attempt" : `Attempt ${bucket.attempts}`,
              value: bucket.students,
              valueText: `${bucket.students} ${bucket.students === 1 ? "student" : "students"}`,
            }))}
          />
        )}
        {skill.medianAttemptsTo100 === null ? null : (
          <p className="fine">Median: {skill.medianAttemptsTo100} {skill.medianAttemptsTo100 === 1 ? "attempt" : "attempts"} for the students who got there. See "Where students are now" above, since some of them may have slipped since.</p>
        )}
      </section>
    </div>
  );
}
