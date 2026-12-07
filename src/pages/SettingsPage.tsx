import { useEffect, useState, type FormEvent } from "react";
import { Banner, Field } from "../components";
import { parseClassCode, parseEditWindow } from "../domain/validate";
import { loadSettings, saveSettings } from "../lib/api";
import { messageFrom } from "../lib/errors";

const PRESETS = [30, 60, 120, 180, 240];

export function SettingsPage() {
  const [code, setCode] = useState("");
  const [minutes, setMinutes] = useState(120);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadSettings()
      .then((settings) => {
        setCode(settings.class_code);
        setMinutes(settings.edit_window_minutes);
      })
      .catch((err: unknown) => setError(messageFrom(err)));
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsedCode = parseClassCode(code);
    const parsedWindow = parseEditWindow(minutes);
    if (!parsedCode) {
      setError("Use 4 to 40 letters, numbers, or hyphens for the class code.");
      return;
    }
    if (parsedWindow == null) {
      setError("The fix window must be between 15 minutes and 8 hours.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await saveSettings({ class_code: parsedCode, edit_window_minutes: parsedWindow });
      setCode(parsedCode);
      setSaved("Saved. Tell the class if you changed the code. The old code stops working right away.");
    } catch (err) {
      setError(messageFrom(err));
    } finally {
      setBusy(false);
    }
  }

  const warn = code === "example-class" || code === "change-me-now";

  return (
    <div className="stack">
      <h1>Settings</h1>
      <p className="lede">Share the class code so people can score. These pages stay behind your sign-in.</p>
      {warn ? (
        <Banner kind="error">Change this class code before a real class uses the app. The current one is only an example.</Banner>
      ) : null}
      {error ? <Banner kind="error">{error}</Banner> : null}
      {saved ? <Banner kind="ok">{saved}</Banner> : null}
      <form className="stack" onSubmit={(event) => void onSubmit(event)}>
        <Field label="Class code" hint="Letters, numbers, and hyphens. Share this out loud or on the board.">
          <input data-testid="settings-class-code" value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
        <fieldset className="stack tight">
          <legend>How long a scorer can fix a score from the same phone</legend>
          <div className="row-actions">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                className="btn secondary slim"
                type="button"
                aria-pressed={minutes === preset}
                onClick={() => setMinutes(preset)}
              >
                {preset % 60 === 0 && preset >= 60 ? `${preset / 60} ${preset === 60 ? "hour" : "hours"}` : `${preset} min`}
              </button>
            ))}
          </div>
          <Field label="Minutes" hint="You can always fix or remove a practice yourself, with no time limit.">
            <input
              inputMode="numeric"
              value={String(minutes)}
              onChange={(event) => setMinutes(Number(event.target.value.replace(/\D/g, "")))}
            />
          </Field>
        </fieldset>
        <button className="btn" type="submit" disabled={busy} data-testid="save-settings">
          {busy ? "Saving…" : "Save settings"}
        </button>
      </form>
    </div>
  );
}
