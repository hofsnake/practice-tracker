import { useMemo } from "react";
import { Banner } from "../components";
import { buildClassReport } from "../domain/reports";
import { useClassData } from "../lib/useClassData";

export function ClassPage() {
  const { status, data, error } = useClassData();
  const report = useMemo(() => {
    if (!data) return null;
    return buildClassReport(
      data.students.map((student) => ({ id: student.id, archived: student.archived })),
      data.practices,
      data.catalog,
    );
  }, [data]);

  if (status === "loading" && !report) return <p>Loading…</p>;
  if (!report) return error ? <Banner kind="error">{error}</Banner> : <p>Loading…</p>;

  const missed = report.missed.filter((step) => step.timesMissed > 0).slice(0, 15);

  return (
    <div className="stack">
      <h1>How the class is doing</h1>
      <p className="lede">
        Counts use the {report.classSize} student numbers that are not hidden. 100% means every step that was turned on
        that day.
      </p>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <section className="stack">
        <h2>How often skills were practiced</h2>
        {report.skills.map((skill) => (
          <article key={skill.skillId} className="card stack tight">
            <h3>
              {skill.label}
              {skill.hidden ? <small> Hidden</small> : null}
            </h3>
            <p>
              Practiced {skill.timesPracticed} {skill.timesPracticed === 1 ? "time" : "times"} by {skill.studentCount}{" "}
              {skill.studentCount === 1 ? "student" : "students"}.
            </p>
            <p>
              {skill.reached100} of {skill.classSize} students have scored 100%.
              {skill.medianAttemptsTo100 == null
                ? ""
                : ` For those students, it took a median of ${skill.medianAttemptsTo100} ${skill.medianAttemptsTo100 === 1 ? "attempt" : "attempts"}.`}
            </p>
            {skill.attemptsTo100.length > 0 ? (
              <ul className="plain">
                {skill.attemptsTo100.map((bucket) => (
                  <li key={bucket.attempts}>
                    {bucket.students} {bucket.students === 1 ? "student" : "students"} got there in {bucket.attempts}{" "}
                    {bucket.attempts === 1 ? "attempt" : "attempts"}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}
      </section>

      <section className="stack">
        <h2>Steps students miss most</h2>
        {missed.length === 0 ? <p>No missed steps yet.</p> : null}
        {missed.map((step) => (
          <article key={step.checklistItemId} className="card stack tight">
            <h3>{step.body}</h3>
            <p>{step.label}</p>
            <p>
              Missed {step.timesMissed} of {step.timesScored} times ({step.missPercent}%).
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
