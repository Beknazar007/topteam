// Открыть «Как пользоваться» можно из «Ещё» и автоматически при первом входе ученика.
// Сам плеер (Stories.tsx) грузится лениво — только когда его открыли, поэтому состояние вынесено сюда.
import { useSyncExternalStore } from 'react';

let open = false;
const listeners = new Set<() => void>();

export function openGuide() {
  open = true;
  listeners.forEach((l) => l());
}
export function closeGuide() {
  open = false;
  listeners.forEach((l) => l());
}
export function useGuideOpen(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => open,
  );
}
