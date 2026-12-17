import { lazy, Suspense, useEffect } from 'react';
import { loadPrefs, savePrefs } from '../../lib/prefs';
import { openGuide, useGuideOpen } from './guide-store';

// Сторис нужны редко — отдельный чанк, грузится только при открытии
const Stories = lazy(() => import('./Stories'));

/**
 * Точка монтирования «Как пользоваться». Ученику при первом входе оглавление открывается само, один раз
 * на устройстве (prefs.guideAuto), как openGuide() после онбординга в reference.
 */
export function GuideHost({ autoForStudent }: { autoForStudent: boolean }) {
  const open = useGuideOpen();
  useEffect(() => {
    if (!autoForStudent || loadPrefs().guideAuto) return;
    savePrefs({ guideAuto: true });
    openGuide();
  }, [autoForStudent]);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <Stories />
    </Suspense>
  );
}
