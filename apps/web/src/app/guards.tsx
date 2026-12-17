import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { homePath, isStaff, useMe } from '../lib/me';
import { supabase } from '../lib/supabase';
import { useT } from '../lib/i18n';
import { Spinner } from '../components/ui/Spinner';
import { Button } from '../components/ui/Button';

/** Только для вошедших: без входа ни один экран (включая мусхаф) не открывается (AC-35, решение 9). */
export function RequireAuth() {
  const { session, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner />;
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}

function ProfileError({ retry }: { retry: () => void }) {
  const t = useT();
  return (
    <div className="mx-auto max-w-md px-4 pt-20 text-center">
      <p className="mb-4 font-bold">{t.common.profileFail}</p>
      <Button variant="ghost" onClick={retry}>
        {t.common.retry}
      </Button>
      <button className="mt-4 h-12 w-full text-sm text-muted" onClick={() => supabase.auth.signOut()}>
        {t.common.logout}
      </button>
    </div>
  );
}

/** Вошёл и состоит в группе, иначе — онбординг (код группы или «Создать группу» у владельца). */
export function RequireMember() {
  const me = useMe();
  if (me.isLoading) return <Spinner />;
  // Ошибка загрузки без сохранённого профиля — экран «Повторить» (не онбординг: группа могла быть).
  // С сохранённым профилем (нет сети) приложение работает дальше, запрос повторится сам.
  if (!me.data) return <ProfileError retry={() => me.refetch()} />;
  if (!me.data.group || !me.data.role) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Экраны устаза и владельца. Ученика уводит на его главный экран (AC-42). */
export function RequireStaff() {
  const me = useMe();
  if (!isStaff(me.data?.role)) return <Navigate to={homePath(me.data?.role)} replace />;
  return <Outlet />;
}

/** Экраны ученика (счётчики есть только у учеников, решение 8). Staff уводит на «Ученики». */
export function RequireStudent() {
  const me = useMe();
  if (me.data?.role !== 'student') return <Navigate to={homePath(me.data?.role)} replace />;
  return <Outlet />;
}
