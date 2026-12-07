import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Banner, Field } from "../components";
import { parseStudentNumber } from "../domain/validate";
import { addStudent, renameStudent, setStudentHidden } from "../lib/api";
import { messageFrom } from "../lib/errors";
import { useClassData } from "../lib/useClassData";

export function StudentsPage() {
  const { status, data, error, reload } = useClassData();
  const [number, setNumber] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const students = (data?.students ?? []).filter((student) => showHidden || !student.archived);

  async function add(event: FormEvent) {
    event.preventDefault();
    const parsed = parseStudentNumber(number);
    if (!parsed) {
      setFormError("Use digits only, up to 6. Do not enter a name.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await addStudent(parsed);
      setNumber("");
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveNumber(id: number) {
    const parsed = parseStudentNumber(draft);
    if (!parsed) {
      setFormError("Use digits only, up to 6. Do not enter a name.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await renameStudent(id, parsed);
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function hide(id: number, hidden: boolean) {
    setBusy(true);
    setFormError("");
    try {
      await setStudentHidden(id, hidden);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h1>Student numbers</h1>
      <p className="lede">Add the numbers you assigned. Past practices stay if you hide a number later.</p>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {formError ? <Banner kind="error">{formError}</Banner> : null}
      <form className="inline" onSubmit={(event) => void add(event)}>
        <Field label="New student number" hint="Digits only. Do not type a name.">
          <input
            inputMode="numeric"
            value={number}
            data-testid="new-student-number"
            onChange={(event) => setNumber(event.target.value.replace(/\D/g, "").slice(0, 6))}
          />
        </Field>
        <button className="btn" type="submit" disabled={busy}>
          Add number
        </button>
      </form>
      <label className="check-inline">
        <input type="checkbox" checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} />
        Show hidden numbers
      </label>
      {status === "loading" ? <p>Loading…</p> : null}
      <ul className="plain">
        {students.map((student) => (
          <li key={student.id} className="card row-card">
            {editing === student.id ? (
              <form
                className="inline"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveNumber(student.id);
                }}
              >
                <input
                  inputMode="numeric"
                  value={draft}
                  aria-label={`New number for ${student.studentNumber}`}
                  onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 6))}
                />
                <button className="btn" type="submit" disabled={busy}>
                  Save number
                </button>
              </form>
            ) : (
              <Link className="num-link" to={`/instructor/students/${student.id}`}>
                {student.studentNumber}
                {student.archived ? <small>Hidden</small> : null}
              </Link>
            )}
            <div className="row-actions">
              <button
                className="btn secondary slim"
                type="button"
                onClick={() => {
                  setEditing(student.id);
                  setDraft(student.studentNumber);
                }}
              >
                Change number
              </button>
              <button className="btn secondary slim" type="button" disabled={busy} onClick={() => void hide(student.id, !student.archived)}>
                {student.archived ? "Put back" : "Hide"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
