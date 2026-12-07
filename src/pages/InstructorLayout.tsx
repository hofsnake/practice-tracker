import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Banner } from "../components";
import { signOutInstructor } from "../lib/api";
import { instructorClient } from "../lib/supabase";

export function InstructorLayout() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const [isInstructor, setIsInstructor] = useState(false);

  useEffect(() => {
    let active = true;
    async function load(userId: string | null, userEmail: string | null) {
      if (!userId) {
        if (active) {
          setEmail(null);
          setIsInstructor(false);
          setReady(true);
        }
        return;
      }
      const { data } = await instructorClient.from("instructors").select("user_id").eq("user_id", userId).maybeSingle();
      if (!active) return;
      setEmail(userEmail);
      setIsInstructor(Boolean(data));
      setReady(true);
    }

    void instructorClient.auth.getSession().then(({ data }) => {
      void load(data.session?.user.id ?? null, data.session?.user.email ?? null);
    });
    const { data: subscription } = instructorClient.auth.onAuthStateChange((_event, session) => {
      void load(session?.user.id ?? null, session?.user.email ?? null);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (ready && !email) navigate("/instructor/login", { replace: true });
  }, [ready, email, navigate]);

  async function signOut() {
    await signOutInstructor();
    navigate("/");
  }

  if (!ready || !email) {
    return <p className="page">Loading…</p>;
  }

  if (!isInstructor) {
    return (
      <div className="page">
        <Banner kind="error">This account is not set up as the instructor.</Banner>
        <button className="btn secondary" type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="page page-wide">
      <div className="topbar">
        <p className="kicker">ABSC 370 · Instructor</p>
        <button className="text-button" type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
      <nav className="nav">
        <NavLink to="/instructor" end>
          Home
        </NavLink>
        <NavLink to="/instructor/students">Students</NavLink>
        <NavLink to="/instructor/skills">Skills</NavLink>
        <NavLink to="/instructor/class">Class</NavLink>
        <NavLink to="/instructor/settings">Settings</NavLink>
      </nav>
      <Outlet />
    </div>
  );
}
