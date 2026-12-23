import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Banner, Field } from "../components";
import { canDeleteSkill } from "../domain/unusedSkills";
import { parseSkillName } from "../domain/validate";
import { addSkill, deleteUnusedSkill, renameSkill, reorderSkills, setSkillHidden, type SkillRecord } from "../lib/api";
import { messageFrom } from "../lib/errors";
import { useClassData } from "../lib/useClassData";

function siblings(skills: SkillRecord[], parentId: number | null, includeHidden: boolean) {
  return skills
    .filter((skill) => skill.parentId === parentId && (includeHidden || !skill.archived))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

export function SkillsPage() {
  const { data, error, reload } = useClassData();
  const [showHidden, setShowHidden] = useState(false);
  const [name, setName] = useState("");
  const [subName, setSubName] = useState<Record<number, string>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const skills = data?.skills ?? [];
  const practices = data?.practices ?? [];
  const tops = siblings(skills, null, showHidden);

  async function create(parentId: number | null, raw: string) {
    const parsed = parseSkillName(raw);
    if (!parsed) {
      setFormError("Give the skill a name up to 80 characters.");
      return;
    }
    const family = siblings(skills, parentId, true);
    setBusy(true);
    setFormError("");
    try {
      await addSkill(parsed, parentId, family.length + 1);
      if (parentId == null) setName("");
      else setSubName((current) => ({ ...current, [parentId]: "" }));
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveName(id: number) {
    const parsed = parseSkillName(draft);
    if (!parsed) {
      setFormError("Give the skill a name up to 80 characters.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await renameSkill(id, parsed);
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function move(skill: SkillRecord, direction: -1 | 1) {
    const family = siblings(skills, skill.parentId, true).map((item) => item.id);
    const index = family.indexOf(skill.id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= family.length) return;
    const copy = family.slice();
    const [id] = copy.splice(index, 1);
    if (id == null) return;
    copy.splice(next, 0, id);
    setBusy(true);
    setFormError("");
    try {
      await reorderSkills(copy);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function hide(skill: SkillRecord) {
    setBusy(true);
    setFormError("");
    try {
      await setSkillHidden(skill.id, !skill.archived);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(skill: SkillRecord) {
    setBusy(true);
    setFormError("");
    try {
      await deleteUnusedSkill(skill.id);
      setConfirmDelete(null);
      await reload();
    } catch (err) {
      setFormError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <h1>Skills and checklists</h1>
      <p className="lede">A skill can have sub-skills. Each one has its own checklist. A skill that has never been scored can be deleted. A skill with past scores can only be hidden.</p>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {formError ? <Banner kind="error">{formError}</Banner> : null}
      <label className="check-inline">
        <input type="checkbox" checked={showHidden} onChange={(event) => setShowHidden(event.target.checked)} />
        Show hidden skills
      </label>
      {tops.map((skill) => (
        <section key={skill.id} className="card stack">
          <SkillRow
            skill={skill}
            unused={canDeleteSkill(skill.id, skills, practices)}
            confirming={confirmDelete === skill.id}
            editing={editing === skill.id}
            draft={draft}
            busy={busy}
            onDraft={setDraft}
            onEdit={() => {
              setEditing(skill.id);
              setDraft(skill.name);
            }}
            onSave={() => void saveName(skill.id)}
            onMove={(direction) => void move(skill, direction)}
            onHide={() => void hide(skill)}
            onAskDelete={() => setConfirmDelete(skill.id)}
            onCancelDelete={() => setConfirmDelete(null)}
            onDelete={() => void remove(skill)}
          />
          {siblings(skills, skill.id, showHidden).map((child) => (
            <div key={child.id} className="indent">
              <SkillRow
                skill={child}
                unused={canDeleteSkill(child.id, skills, practices)}
                confirming={confirmDelete === child.id}
                editing={editing === child.id}
                draft={draft}
                busy={busy}
                onDraft={setDraft}
                onEdit={() => {
                  setEditing(child.id);
                  setDraft(child.name);
                }}
                onSave={() => void saveName(child.id)}
                onMove={(direction) => void move(child, direction)}
                onHide={() => void hide(child)}
                onAskDelete={() => setConfirmDelete(child.id)}
                onCancelDelete={() => setConfirmDelete(null)}
                onDelete={() => void remove(child)}
              />
            </div>
          ))}
          {skill.archived ? null : (
            <form
              className="inline"
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void create(skill.id, subName[skill.id] ?? "");
              }}
            >
              <Field label={`Sub-skill under ${skill.name}`}>
                <input
                  value={subName[skill.id] ?? ""}
                  onChange={(event) => setSubName((current) => ({ ...current, [skill.id]: event.target.value }))}
                />
              </Field>
              <button className="btn secondary" type="submit" disabled={busy}>
                Add sub-skill
              </button>
            </form>
          )}
        </section>
      ))}
      <form
        className="inline"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void create(null, name);
        }}
      >
        <Field label="New skill">
          <input value={name} data-testid="new-skill" onChange={(event) => setName(event.target.value)} />
        </Field>
        <button className="btn" type="submit" disabled={busy}>
          Add skill
        </button>
      </form>
    </div>
  );
}

function SkillRow({
  skill,
  unused,
  confirming,
  editing,
  draft,
  busy,
  onDraft,
  onEdit,
  onSave,
  onMove,
  onHide,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  skill: SkillRecord;
  unused: boolean;
  confirming: boolean;
  editing: boolean;
  draft: string;
  busy: boolean;
  onDraft: (value: string) => void;
  onEdit: () => void;
  onSave: () => void;
  onMove: (direction: -1 | 1) => void;
  onHide: () => void;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const childNote = skill.parentId == null ? " Any unused sub-skills under it will be deleted too." : "";
  return (
    <div className="stack tight">
      {editing ? (
        <form
          className="inline"
          onSubmit={(event) => {
            event.preventDefault();
            onSave();
          }}
        >
          <input aria-label="Skill name" value={draft} onChange={(event) => onDraft(event.target.value)} />
          <button className="btn" type="submit" disabled={busy}>
            Save name
          </button>
        </form>
      ) : (
        <h2>
          {skill.name}
          {skill.archived ? <small> Hidden</small> : null}
        </h2>
      )}
      <div className="row-actions">
        <Link className="btn slim" to={`/instructor/skills/${skill.id}`}>
          Edit checklist
        </Link>
        <button className="btn secondary slim" type="button" onClick={onEdit}>
          Rename
        </button>
        <button className="btn secondary slim" type="button" disabled={busy} onClick={() => onMove(-1)}>
          Up
        </button>
        <button className="btn secondary slim" type="button" disabled={busy} onClick={() => onMove(1)}>
          Down
        </button>
        <button className="btn secondary slim" type="button" disabled={busy} onClick={onHide}>
          {skill.archived ? "Put back" : "Hide"}
        </button>
        {unused ? (
          <button
            className="btn danger slim"
            type="button"
            disabled={busy}
            data-testid={`delete-skill-${skill.id}`}
            onClick={onAskDelete}
          >
            Delete
          </button>
        ) : null}
      </div>
      {confirming ? (
        <div className="banner banner-error stack tight" role="alert">
          <p>
            Delete {skill.name}? This cannot be undone. The checklist will be removed with it.{childNote}
          </p>
          <div className="row-actions">
            <button className="btn danger slim" type="button" disabled={busy} data-testid="confirm-delete-skill" onClick={onDelete}>
              Yes, delete
            </button>
            <button className="btn secondary slim" type="button" disabled={busy} onClick={onCancelDelete}>
              Keep it
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
