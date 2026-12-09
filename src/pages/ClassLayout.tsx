import { useMemo } from "react";
import { NavLink, Outlet, useOutletContext } from "react-router-dom";
import { Banner } from "../components";
import { buildClassInsights, type ClassInsights } from "../domain/insights";
import { localTimeZone } from "../lib/format";
import { useClassData } from "../lib/useClassData";

export type ClassContext = {
  insights: ClassInsights;
  classSize: number;
  catalogOrder: Map<number, number>;
};

export function useClassContext(): ClassContext {
  return useOutletContext<ClassContext>();
}

/** Holds the page title and tab bar for the class pages, and loads the data once for all of them. */
export function ClassLayout() {
  const { status, data, error } = useClassData();
  const insights = useMemo(() => {
    if (!data) return null;
    return buildClassInsights(
      data.students.map((student) => ({ id: student.id, studentNumber: student.studentNumber, archived: student.archived })),
      data.practices,
      data.catalog,
      localTimeZone(),
    );
  }, [data]);

  const context = useMemo<ClassContext | null>(() => {
    if (!insights) return null;
    return {
      insights,
      classSize: insights.report.classSize,
      catalogOrder: new Map(insights.report.skills.map((skill, index) => [skill.skillId, index])),
    };
  }, [insights]);

  return (
    <div className="stack">
      <h1>How the class is doing</h1>
      <nav className="tabs" aria-label="Class pages">
        <NavLink to="/instructor/class" end>
          Overview
        </NavLink>
        <NavLink to="/instructor/class/steps">Steps missed</NavLink>
        <NavLink to="/instructor/class/progress">Progress</NavLink>
        <NavLink to="/instructor/class/frequency">How often</NavLink>
      </nav>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {!context ? (
        status === "loading" ? <p>Loading…</p> : null
      ) : (
        <Outlet context={context} />
      )}
    </div>
  );
}
