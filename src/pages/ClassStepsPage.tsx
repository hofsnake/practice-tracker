import { useMemo, useState } from "react";
import { BarList, type BarRow } from "../charts";
import { THRESHOLDS } from "../domain/thresholds";
import { useClassContext } from "./ClassLayout";

export function ClassStepsPage() {
  const { insights } = useClassContext();
  const [skillId, setSkillId] = useState<number | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const { report } = insights;

  const skillsWithSteps = useMemo(() => {
    const seen = new Set(report.missed.map((step) => step.skillId));
    return report.skills.filter((skill) => seen.has(skill.skillId));
  }, [report]);

  const scoped = report.missed.filter((step) => skillId === "all" || step.skillId === skillId);
  const enough = scoped.filter((step) => step.timesScored >= THRESHOLDS.classStepMinScored);
  const tooFew = scoped.length - enough.length;
  const ranked = enough
    .filter((step) => step.timesMissed > 0)
    .slice()
    .sort((a, b) => b.missPercent - a.missPercent || b.timesMissed - a.timesMissed || a.body.localeCompare(b.body));
  const shown = showAll ? ranked : ranked.slice(0, THRESHOLDS.classStepShow);

  const rows: BarRow[] = shown.map((step) => ({
    key: step.checklistItemId,
    title: step.body,
    sub: (
      <>
        {skillId === "all" ? `${step.label} · ` : ""}Missed {step.timesMissed} of {step.timesScored} times
      </>
    ),
    value: step.missPercent,
    valueText: `${step.missPercent}%`,
    tone: step.missPercent >= 50 ? "clay" : step.missPercent >= 25 ? "gold" : "teal",
  }));

  return (
    <div className="stack">
      <p className="lede">
        Steps students miss most, as a share of the times each step was scored. Steps scored fewer than{" "}
        {THRESHOLDS.classStepMinScored} times are left out until there is more to go on.
      </p>
      <label className="field">
        <span>Skill</span>
        <select
          className="picker"
          value={skillId}
          onChange={(event) => {
            setSkillId(event.target.value === "all" ? "all" : Number(event.target.value));
            setShowAll(false);
          }}
        >
          <option value="all">All skills</option>
          {skillsWithSteps.map((skill) => (
            <option key={skill.skillId} value={skill.skillId}>
              {skill.label}
            </option>
          ))}
        </select>
      </label>

      <section className="card stack">
        <h2>Most-missed steps</h2>
        {rows.length === 0 ? <p>No step has been missed often enough to show yet.</p> : <BarList rows={rows} max={100} />}
        {ranked.length > shown.length ? (
          <button className="btn secondary" type="button" onClick={() => setShowAll(true)}>
            Show all {ranked.length}
          </button>
        ) : null}
        {tooFew > 0 ? (
          <p className="fine">
            {tooFew} {tooFew === 1 ? "step" : "steps"} left out for being scored fewer than {THRESHOLDS.classStepMinScored} times.
          </p>
        ) : null}
      </section>
    </div>
  );
}
