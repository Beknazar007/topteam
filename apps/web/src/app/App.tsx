import { lazy, type ComponentType } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './AppLayout';
import { RequireAuth, RequireMember, RequireStaff, RequireStudent } from './guards';
import { LoginPage } from '../features/auth/LoginPage';
import { JoinPage } from '../features/onboarding/JoinPage';
import { OnboardingPage } from '../features/onboarding/OnboardingPage';
import { MorePage } from '../features/more/MorePage';
import { ReadingPage } from '../features/reading/ReadingPage';
import { ErrorsPage } from '../features/errors/ErrorsPage';
import { isStaff, useMe } from '../lib/me';

// Экраны устаза, заучивания, мусхафа и недели — отдельными чанками (ревью: бандл был ~590 КБ).
// «Чтение», «Ошибки», «Ещё», вход и онбординг остаются в основном чанке: с них начинается работа ученика.
const named = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));
const WeekPage = named(() => import('../features/reading/WeekPage'), 'WeekPage');
const MushafPage = named(() => import('../features/mushaf/MushafPage'), 'MushafPage');
const StudentsPage = named(() => import('../features/students/StudentsPage'), 'StudentsPage');
const StudentCard = named(() => import('../features/students/StudentCard'), 'StudentCard');
const StudentMushafPage = named(() => import('../features/students/StudentMushafPage'), 'StudentMushafPage');
const GoalsPage = named(() => import('../features/hifz/GoalsPage'), 'GoalsPage');
const GoalPage = named(() => import('../features/hifz/GoalPage'), 'GoalPage');
const GroupPage = named(() => import('../features/group/GroupPage'), 'GroupPage'); // QR-код — только здесь
const ProgressPage = named(() => import('../features/progress/ProgressPage'), 'ProgressPage');
const PlanPage = named(() => import('../features/plan/PlanPage'), 'PlanPage');
const StudentProgressPage = named(() => import('../features/progress/StudentProgressPage'), 'StudentProgressPage');

/** «/»: ученику — «Чтение», устазу и владельцу — «Ученики» (AC-6). «Неделя» открывается кнопкой с «Чтения». */
function RoleHome() {
  const me = useMe();
  if (isStaff(me.data?.role)) return <Navigate to="/students" replace />;
  return <ReadingPage />;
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
            <Route path="hifz/:id" element={<GoalPage />} />
            <Route path="more" element={<MorePage />} />
            {/* «Прогресс группы» — всем участникам группы (ученик, устаз, владелец); права — в RPC group_progress */}
            <Route path="progress" element={<ProgressPage />} />
            {/* Прогресс ученика за период — тоже всем участникам (student-progress AC-2); одногруппнику RPC отдаёт только цифры */}
            <Route path="progress/:id" element={<StudentProgressPage />} />
            {/* План группы — всем участникам (AC-24); правка — устаз и владелец, права в RPC */}
            <Route path="plan" element={<PlanPage />} />
            <Route element={<RequireStudent />}>
              <Route path="week" element={<WeekPage />} />
              <Route path="hifz" element={<GoalsPage />} />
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
