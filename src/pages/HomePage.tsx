import { Link } from "react-router-dom";
import { Shell } from "../components";

export function HomePage() {
  return (
    <Shell
      title="Practice Tracker"
      lede="Score a hands-on practice in a few taps. The instructor can set up skills and see how the class is doing."
    >
      <div className="stack">
        <Link className="btn" to="/score" data-testid="home-score">
          Score a practice
        </Link>
        <Link className="btn secondary" to="/instructor/login" data-testid="home-instructor">
          Instructor sign in
        </Link>
      </div>
      <p className="fine">Students are recorded by number only. Names stay off this app.</p>
    </Shell>
  );
}
