import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Banner, Field, Shell } from "../components";
import { instructorClient } from "../lib/supabase";

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { error: signInError } = await instructorClient.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (signInError) {
      setError("That email or password is not right.");
      return;
    }
    navigate("/instructor");
  }

  return (
    <Shell
      title="Instructor sign in"
      lede="Students do not use this page. They score with the class code and a student number."
      back={{ to: "/", label: "Back" }}
    >
      <form className="stack" onSubmit={onSubmit}>
        {error ? <Banner kind="error">{error}</Banner> : null}
        <Field label="Instructor email">
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </Field>
        <button className="btn" type="submit" disabled={busy} data-testid="instructor-sign-in">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="fine">
        <Link to="/score">Score a practice instead</Link>
      </p>
    </Shell>
  );
}
