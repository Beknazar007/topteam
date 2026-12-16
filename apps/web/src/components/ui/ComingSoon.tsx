import { useT } from '../../lib/i18n';

/** Заглушка экрана следующих этапов плана (specs/hifz.plan.md): маршрут и навигация уже есть, содержимое — позже. */
export function ComingSoon({ title, emoji = '📖' }: { title: string; emoji?: string }) {
  const t = useT();
  return (
    <>
      <h1 className="mb-4 text-[28px] font-black leading-tight tracking-tight">{title}</h1>
      <div className="card flex flex-col items-center gap-2 py-10 text-center">
        <div className="text-4xl" aria-hidden>
          {emoji}
        </div>
        <div className="font-extrabold">{t.common.soon}</div>
        <div className="max-w-[260px] text-sm text-muted">{t.common.soonHint}</div>
      </div>
    </>
  );
}
