import { Suspense, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { BottomNav } from '../components/ui/BottomNav';
import { SideNav } from '../components/ui/SideNav';
import { Toaster } from '../components/ui/Toast';
import { Spinner } from '../components/ui/Spinner';
import { useAuth } from '../lib/auth';
import { homePath, useMe } from '../lib/me';
import { useNavGestures } from '../lib/nav-gestures';
import { useT } from '../lib/i18n';
import { FONT_URL, loadMushaf } from '../lib/mushaf';
import { useQueueRunner } from '../lib/api/reading';
import { GuideHost } from '../features/guide/GuideHost';

/**
 * После входа, в простое браузера, — загрузка мусхафа и шрифта листа: они попадают в кеш Workbox и потом
 * открываются без сети (AC-35). На /login не грузятся: AppLayout есть только у вошедших участников.
 */
function usePreloadMushaf() {
  useEffect(() => {
    const run = () => {
      void loadMushaf().catch(() => {});
      void fetch(FONT_URL).catch(() => {});
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run);
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, 1500);
    return () => clearTimeout(t);
  }, []);
}

export function AppLayout() {
  const { session } = useAuth();
  const me = useMe();
  const t = useT();
  usePreloadMushaf();
  // Свайп «назад» и меню, которое прячется при прокрутке (lib/nav-gestures.ts)
  useNavGestures(me.data?.role === 'student', homePath(me.data?.role));
  // Очередь нажатий +1 есть только у ученика (решение 8: у устаза счётчиков нет)
  useQueueRunner(session?.user.id, me.data?.role === 'student');
  return (
    <>
      <SideNav />
      <main className="pt-safe-5 pb-nav mx-auto max-w-md px-4 md:ml-60 md:mr-0 md:max-w-none md:px-10 md:pb-12 md:pt-8">
        <div className="md:mx-auto md:max-w-2xl">
          {/* Ленивые экраны (App.tsx): пока чанк грузится, меню остаётся на месте */}
          <Suspense fallback={<Spinner label={t.common.loading} />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <BottomNav />
      <Toaster />
      <GuideHost autoForStudent={me.data?.role === 'student'} />
    </>
  );
}
