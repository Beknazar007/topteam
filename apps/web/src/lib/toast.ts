// Всплывающее сообщение сверху (#toast в reference): «Мааша Аллах! Страница готова…», ошибки очереди.
import { useSyncExternalStore } from 'react';

let msg: { text: string; id: number } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(text: string, ms = 2600) {
  msg = { text, id: (msg?.id ?? 0) + 1 };
  emit();
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    msg = null;
    emit();
  }, ms);
}

export function useToast() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => msg,
  );
}
