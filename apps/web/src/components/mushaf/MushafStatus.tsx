import { useT } from '../../lib/i18n';

/** Пока мусхаф грузится или если не загрузился (нет сети при первом открытии). */
export function MushafStatus({ error, retry }: { error: boolean; retry: () => void }) {
  const t = useT();
  return (
    <div className="card mt-2 flex min-h-[240px] flex-col items-center justify-center gap-3 text-center text-muted">
      <div className="font-hafs text-4xl text-gold" aria-hidden>
        ﷽
      </div>
      <div>{error ? t.mushaf.fail : t.mushaf.loading}</div>
      {error && (
        <button type="button" onClick={retry} className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold text-text">
          {t.common.retry}
        </button>
      )}
    </div>
  );
}
