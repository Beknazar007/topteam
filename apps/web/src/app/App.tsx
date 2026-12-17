import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';
import { RequireAuth, RequireMember, RequireStaff, RequireStudent } from './guards';
import { LoginPage } from '../features/auth/LoginPage';
import { JoinPage } from '../features/onboarding/JoinPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';
import { GroupPage } from '../features/group/GroupPage';
import { MorePage } from '../features/more/MorePage';
import { ComingSoon } from '../components/ui/ComingSoon';
import { ReadingPage } from '../features/reading/ReadingPage';
import { WeekPage } from '../features/reading/WeekPage';
import { MushafPage } from '../features/mushaf/MushafPage';
import { ErrorsPage } from '../features/errors/ErrorsPage';
import { StudentsPage } from '../features/students/StudentsPage';
import { StudentCard } from '../features/students/StudentCard';
import { StudentMushafPage } from '../features/students/StudentMushafPage';
import { isStaff, useMe } from '../lib/me';
import { useT } from '../lib/i18n';

/** «/»: ученику — «Чтение», устазу и владельцу — «Ученики» (AC-6). «Неделя» открывается кнопкой с «Чтения». */
function RoleHome() {
  const me = useMe();
  if (isStaff(me.data?.role)) return <Navigate to="/students" replace />;
  return <ReadingPage />;
}

function Soon({ title, emoji }: { title: (t: ReturnType<typeof useT>) => string; emoji?: string }) {
  const t = useT();
  return <ComingSoon title={title(t)} emoji={emoji} />;
}

// Старые экраны TopTeam — на главный экран роли (AC-47)
const LEGACY = ['feed', 'leaderboard', 'profile', 'athlete/:id', 'stats', 'wod/new'];

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/join/:code" element={<JoinPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route element={<RequireMember />}>
          <Route element={<AppLayout />}>
            <Route index element={<RoleHome />} />
            <Route path="mushaf" element={<MushafPage />} />
            <Route path="hifz/:id" element={<Soon title={(t) => t.tabs.hifz} emoji="🌱" />} />
            <Route path="more" element={<MorePage />} />
            <Route element={<RequireStudent />}>
              <Route path="week" element={<WeekPage />} />
              <Route path="hifz" element={<Soon title={(t) => t.tabs.hifz} emoji="🌱" />} />
              <Route path="errors" element={<ErrorsPage />} />
            </Route>
            <Route element={<RequireStaff />}>
              <Route path="students" element={<StudentsPage />} />
              <Route path="students/:id" element={<StudentCard />} />
              <Route path="students/:id/page/:p" element={<StudentMushafPage />} />
              <Route path="group" element={<GroupPage />} />
            </Route>
          </Route>
        </Route>
      </Route>
      {LEGACY.map((p) => (
        <Route key={p} path={`/${p}`} element={<Navigate to="/" replace />} />
      ))}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
