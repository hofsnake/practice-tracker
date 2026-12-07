import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { Banner, Field } from "../components";
import { parseSkillName, parseStep } from "../domain/validate";
import { addStep, renameSkill, reorderSteps, saveStep, type ItemRecord } from "../lib/api";
import { messageFrom } from "../lib/errors";
import { useClassData } from "../lib/useClassData";

export function SkillPage() {
  const params = useParams();
  const skillId = Number(params.skillId);
  const { data, error, reload } = useClassData();
  const [draftName, setDraftName] = useState<string | null>(null);
  const [wording, setWording] = useState<Record<number, string>>({});
  const [newStep, setNewStep] = useState("");
  const [showRemoved, setShowRemoved] = useState(false);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const skill = data?.skills.find((item) => item.id === skillId) ?? null;
  const parent = skill?.parentId == null ? null : data?.skills.find((item) => item.id === skill.parentId) ?? null;
  const children = (data?.skills ?? []).filter((item) => item.parentId === skillId && !item.archived);
  const items = (data?.items ?? [])
    .filter((item) => item.skillId === skillId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const live = items.filter((item) => !item.archived);
  const removed = items.filter((item) => item.archived);
  const onCount = live.filter((item) => item.isActive).length;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFormError("");
    try {
      await action();
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    if (!skill) return;
    const parsed = parseSkillName(draftName ?? skill.name);
    if (!parsed) {
      setFormError("Give the skill a name up to 80 characters.");
      return;
    }
    await run(async () => {
      await renameSkill(skill.id, parsed);
      setDraftName(null);
    });
  }

  async function createStep(event: FormEvent) {
    event.preventDefault();
    const parsed = parseStep(newStep);
    if (!parsed) {
      setFormError("Write the step in 400 characters or fewer.");
      return;
    }
    await run(async () => {
      await addStep(skillId, parsed, live.length + removed.length + 1);
      setNewStep("");
    });
  }

  async function move(item: ItemRecord, direction: -1 | 1) {
    const ids = live.map((step) => step.id);
    const index = ids.indexOf(item.id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= ids.length) return;
    const copy = ids.slice();
    const [id] = copy.splice(index, 1);
    if (id == null) return;
    copy.splice(next, 0, id);
    await run(() => reorderSteps(copy));
  }

  if (!data && !error) return <p>Loading…</p>;
  if (!skill) {
    return (
      <div className="stack">
        <p>That skill is not on the list.</p>
        <Link to="/instructor/skills">Back to skills</Link>
      </div>
    );
  }

  return (
    <div className="stack">
      <Link className="back" to="/instructor/skills">
        All skills
      </Link>
      {parent ? <p className="fine">Sub-skill of {parent.name}</p> : null}
      <form className="stack tight" onSubmit={(event) => void saveName(event)}>
        <Field label="Skill name">
          <input value={draftName ?? skill.name} onChange={(event) => setDraftName(event.target.value)} />
        </Field>
        <button className="btn secondary" type="submit" disabled={busy}>
          Save name
        </button>
      </form>
      <p className="lede">
        {onCount === 0
          ? "Students cannot choose this skill until at least one step is turned on."
          : `${onCount} ${onCount === 1 ? "step is" : "steps are"} turned on. Off steps stay on the list but do not count.`}
      </p>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {formError ? <Banner kind="error">{formError}</Banner> : null}
      {children.length > 0 ? (
        <section className="stack tight">
          <h2>Sub-skills</h2>
          {children.map((child) => (
            <Link key={child.id} to={`/instructor/skills/${child.id}`}>
              {child.name}
            </Link>
          ))}
        </section>
      ) : null}
      {live.map((item) => (
        <article key={item.id} className="card stack tight">
          <Field label={item.isActive ? "Step · counts toward the score" : "Step · off for now"}>
            <textarea
              rows={2}
              value={wording[item.id] ?? item.body}
              onChange={(event) => setWording((current) => ({ ...current, [item.id]: event.target.value }))}
            />
          </Field>
          <div className="row-actions">
            <button
              className="btn slim"
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const parsed = parseStep(wording[item.id] ?? item.body);
                  if (!parsed) throw new Error("Write the step in 400 characters or fewer.");
                  await saveStep(item.id, { body: parsed });
                })
              }
            >
              Save wording
            </button>
            <button
              className="btn secondary slim"
              type="button"
              disabled={busy}
              onClick={() => void run(() => saveStep(item.id, { is_active: !item.isActive }))}
            >
              {item.isActive ? "Turn off" : "Turn on"}
            </button>
            <button className="btn secondary slim" type="button" disabled={busy} onClick={() => void move(item, -1)}>
              Up
            </button>
            <button className="btn secondary slim" type="button" disabled={busy} onClick={() => void move(item, 1)}>
              Down
            </button>
            <button
              className="btn danger slim"
              type="button"
              disabled={busy}
              onClick={() => void run(() => saveStep(item.id, { archived_at: new Date().toISOString(), is_active: false }))}
            >
              Remove
            </button>
          </div>
        </article>
      ))}
      <form className="stack tight" onSubmit={(event) => void createStep(event)}>
        <Field label="Add a step">
          <textarea rows={2} value={newStep} data-testid="new-step" onChange={(event) => setNewStep(event.target.value)} />
        </Field>
        <button className="btn" type="submit" disabled={busy}>
          Add step
        </button>
      </form>
      {removed.length > 0 ? (
        <section className="stack">
          <button className="text-button" type="button" onClick={() => setShowRemoved((value) => !value)}>
            {showRemoved ? "Hide removed steps" : `Show ${removed.length} removed steps`}
          </button>
          {showRemoved
            ? removed.map((item) => (
                <article key={item.id} className="card row-card">
                  <p>{item.body}</p>
                  <button
                    className="btn secondary slim"
                    type="button"
                    disabled={busy}
                    onClick={() => void run(() => saveStep(item.id, { archived_at: null, is_active: false }))}
                  >
                    Put back, still off
                  </button>
                </article>
              ))
            : null}
        </section>
      ) : null}
    </div>
  );
}
