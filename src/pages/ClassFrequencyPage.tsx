import { BarList, ColumnChart } from "../charts";
import { useClassContext } from "./ClassLayout";

export function ClassFrequencyPage() {
  const { insights, classSize } = useClassContext();
  const skills = insights.report.skills
    .filter((skill) => !skill.hidden)
    .slice()
    .sort((a, b) => b.timesPracticed - a.timesPracticed || a.label.localeCompare(b.label));
  const most = Math.max(1, ...skills.map((skill) => skill.timesPracticed));
  const idle = skills.filter((skill) => skill.timesPracticed === 0);

  return (
    <div className="stack">
      <p className="lede">How often skills are being practiced, by skill and over time.</p>

      <section className="card stack">
        <h2>Practices per {insights.activityUnit === "week" ? "week" : "day"}</h2>
        {insights.activity.length === 0 ? (
          <p>No practices yet.</p>
        ) : (
          <>
            <ColumnChart buckets={insights.activity} ariaLabel={`Practices saved per ${insights.activityUnit}`} />
            <p className="fine">
              {insights.activityUnit === "week" ? "Each column is a week, labeled with the Monday." : "Each column is a day."} Each practice is one student
              scored on one or more skills.
            </p>
          </>
        )}
      </section>

      <section className="card stack">
        <h2>Times each skill was practiced</h2>
        {skills.length === 0 ? <p>No skills yet.</p> : null}
        <BarList
          max={most}
          rows={skills.map((skill) => ({
            key: skill.skillId,
            title: skill.label,
            sub: `${skill.studentCount} of ${classSize} students have tried it`,
            value: skill.timesPracticed,
            valueText: `${skill.timesPracticed}`,
            tone: skill.timesPracticed === 0 ? "gold" : "teal",
          }))}
        />
        {idle.length > 0 ? (
          <p className="fine">
            Nobody has practiced: {idle.map((skill) => skill.label).join(", ")}.
          </p>
        ) : null}
      </section>
    </div>
  );
}
