import { useState } from "react";
import { Link } from "react-router-dom";
import { Banner } from "../components";
import { buildSheets } from "../domain/exportSheets";
import { loadClassData } from "../lib/api";
import { messageFrom } from "../lib/errors";
import { localTimeZone } from "../lib/format";
import { downloadXlsx } from "../lib/xlsxWriter";
import { useClassData } from "../lib/useClassData";

export function DashboardPage() {
  const { status, data, error } = useClassData();
  const [exportError, setExportError] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    setExportError("");
    try {
      const fresh = data ?? (await loadClassData());
      const sheets = buildSheets({
        students: fresh.students.map((student) => ({
          id: student.id,
          studentNumber: student.studentNumber,
          archived: student.archived,
          createdAt: student.createdAt,
        })),
        catalog: fresh.catalog,
        practices: fresh.practices,
        timeZone: localTimeZone(),
      });
      const day = new Date().toISOString().slice(0, 10);
      downloadXlsx(sheets, `ABSC370-practice-${day}.xlsx`);
    } catch (err) {
      setExportError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  const practiceCount = data?.practices.filter((row) => !row.deletedAt).length ?? 0;
  const activeStudents = data?.students.filter((student) => !student.archived) ?? [];
  const practicedIds = new Set(data?.practices.filter((row) => !row.deletedAt).map((row) => row.studentId));
  const practicedCount = activeStudents.filter((student) => practicedIds.has(student.id)).length;

  return (
    <div className="stack">
      <h1>Class home</h1>
      <p className="lede">Set up the roster and checklists, then watch scores as they come in.</p>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {exportError ? <Banner kind="error">{exportError}</Banner> : null}
      {status === "loading" ? <p>Loading…</p> : null}
      {data ? (
        <p className="fine">
          {activeStudents.length} student numbers ({practicedCount} have practiced, {activeStudents.length - practicedCount} haven't) ·{" "}
          {data.catalog.filter((skill) => !skill.archived && !skill.parentArchived).length} skills on the list ·{" "}
          {practiceCount} practices
        </p>
      ) : null}
      <div className="stack">
        <Link className="btn" to="/instructor/students">
          Student numbers
        </Link>
        <Link className="btn" to="/instructor/skills">
          Skills and checklists
        </Link>
        <Link className="btn" to="/instructor/class">
          How the class is doing
        </Link>
        <button className="btn secondary" type="button" disabled={busy} onClick={() => void download()} data-testid="download-excel">
          {busy ? "Preparing Excel…" : "Download Excel"}
        </button>
        <Link className="btn secondary" to="/score">
          Score a practice
        </Link>
      </div>
    </div>
  );
}
