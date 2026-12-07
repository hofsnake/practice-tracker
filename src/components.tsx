import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function Shell({
  kicker = "ABSC 370",
  title,
  lede,
  wide = false,
  back,
  children,
}: {
  kicker?: string;
  title: string;
  lede?: string;
  wide?: boolean;
  back?: { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <main className={wide ? "page page-wide" : "page"}>
      {back ? (
        <Link className="back" to={back.to}>
          {back.label}
        </Link>
      ) : null}
      <p className="kicker">{kicker}</p>
      <h1>{title}</h1>
      {lede ? <p className="lede">{lede}</p> : null}
      {children}
    </main>
  );
}

export function Banner({ kind, children }: { kind: "error" | "ok"; children: ReactNode }) {
  return (
    <div className={`banner banner-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}
