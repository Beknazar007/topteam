import { useToast } from '../../lib/toast';

/** Всплывающее сообщение сверху экрана (#toast в reference). Монтируется один раз в AppLayout. */
export function Toaster() {
  const m = useToast();
  if (!m) return null;
  return (
    <div
      key={m.id}
      role="status"
      aria-live="polite"
      className="toast-in fixed left-1/2 top-[calc(env(safe-area-inset-top)+14px)] z-50 max-w-[90%] -translate-x-1/2 rounded-full border border-line bg-surface2 px-4 py-2.5 text-center text-sm font-semibold shadow-lg"
    >
      {m.text}
    </div>
  );
}
