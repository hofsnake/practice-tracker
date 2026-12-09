import { Navigate, Route, Routes } from "react-router-dom";
import { Shell } from "./components";
import { configured } from "./lib/supabase";
import { ClassFrequencyPage } from "./pages/ClassFrequencyPage";
import { ClassLayout } from "./pages/ClassLayout";
import { ClassOverviewPage } from "./pages/ClassOverviewPage";
import { ClassProgressPage } from "./pages/ClassProgressPage";
import { ClassStepsPage } from "./pages/ClassStepsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { HomePage } from "./pages/HomePage";
import { InstructorLayout } from "./pages/InstructorLayout";
import { LoginPage } from "./pages/LoginPage";
import { ScorePage } from "./pages/ScorePage";
import { SettingsPage } from "./pages/SettingsPage";
import { SkillPage } from "./pages/SkillPage";
import { SkillsPage } from "./pages/SkillsPage";
import { StudentPage } from "./pages/StudentPage";
import { StudentsPage } from "./pages/StudentsPage";

export default function App() {
  if (!configured) {
    return (
      <Shell title="Setup still needed" lede="This copy of the app is not connected to its database yet.">
        <p>Add the Supabase URL and anon key, then start the app again. The README lists the exact variable names.</p>
      </Shell>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/score" element={<ScorePage />} />
      <Route path="/instructor/login" element={<LoginPage />} />
      <Route path="/instructor" element={<InstructorLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="students" element={<StudentsPage />} />
        <Route path="students/:studentId" element={<StudentPage />} />
        <Route path="skills" element={<SkillsPage />} />
        <Route path="skills/:skillId" element={<SkillPage />} />
        <Route path="class" element={<ClassLayout />}>
          <Route index element={<ClassOverviewPage />} />
          <Route path="steps" element={<ClassStepsPage />} />
          <Route path="progress" element={<ClassProgressPage />} />
          <Route path="frequency" element={<ClassFrequencyPage />} />
        </Route>
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
