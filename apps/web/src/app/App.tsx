import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';
import { RequireAuth, RequireMember, RequireStaff, RequireStudent } from './guards';
import { LoginPage } from '../features/auth/LoginPage';
import { JoinPage } from '../features/onboarding/JoinPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';
import { GroupPage } from '../features/group/GroupPage';
import { MorePage } from '../features/more/MorePage';
import { ComingSoon } from '../components/ui/ComingSoon';
import { isStaff, useMe } from '../lib/me';
import { useT } from '../lib/i18n';

/** «/»: ученику — «Чтение», устазу и владельцу — «Ученики» (AC-6). */
function RoleHome() {
  const me = useMe();
  const t = useT();
  if (isStaff(me.data?.role)) return <Navigate to="/students" replace />;
  // Экран «Чтение» — этап 1; «Неделя» открывается кнопкой отсюда (AC-6)
  return (
    <>
      <ComingSoon title={t.tabs.reading} />
      <Link to="/week" className="mt-3 flex min-h-12 items-center justify-center rounded-2xl border border-line bg-surface font-extrabold">
        {t.common.week}
      </Link>
    </>
  );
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
            <Route path="mushaf" element={<Soon title={(t) => t.tabs.mushaf} emoji="📗" />} />
            <Route path="hifz/:id" element={<Soon title={(t) => t.tabs.hifz} emoji="🌱" />} />
            <Route path="more" element={<MorePage />} />
            <Route element={<RequireStudent />}>
              <Route path="week" element={<Soon title={(t) => t.common.week} emoji="🗓️" />} />
              <Route path="hifz" element={<Soon title={(t) => t.tabs.hifz} emoji="🌱" />} />
              <Route path="errors" element={<Soon title={(t) => t.tabs.errors} emoji="✍️" />} />
            </Route>
            <Route element={<RequireStaff />}>
              <Route path="students" element={<Soon title={(t) => t.tabs.students} emoji="👥" />} />
              <Route path="students/:id" element={<Soon title={(t) => t.tabs.students} emoji="👤" />} />
              <Route path="students/:id/page/:p" element={<Soon title={(t) => t.tabs.mushaf} emoji="📗" />} />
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
