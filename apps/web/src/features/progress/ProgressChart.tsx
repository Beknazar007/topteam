import { useMemo, useState } from 'react';
import { barRange, bucketChart, type ChartDay } from '../../lib/period';
import { fmt, useT } from '../../lib/i18n';

/**
 * График прочтений за период (AC-10): страница — золото, заучивание — бирюза, столбики делят ширину поровну
 * (flex-1), поэтому даже 53 недельных столбика помещаются в 390px без горизонтального скролла.
 * Нажатие на столбик — подпись «<дата или диапазон>: страница n, заучивание m».
 */
export function ProgressChart({ chart }: { chart: readonly ChartDay[] }) {
  const t = useT();
  const bars = useMemo(() => bucketChart(chart, t.time.days), [chart, t.time.days]);
  const [sel, setSel] = useState<number | null>(null);
  const max = Math.max(1, ...bars.map((b) => b.page + b.goal));
  const empty = bars.every((b) => b.page + b.goal === 0);
  // Подписи под столбиками: если их много, показываем каждую k-ю, чтобы цифры не наезжали
  const every = bars.length <= 8 ? 1 : bars.length <= 16 ? 2 : Math.ceil(bars.length / 7);
  const cur = sel !== null ? bars[sel] : null;

  return (
    <div className="card mb-3" data-testid="sprog-chart">
      {empty ? (
        <p className="py-6 text-center font-bold text-muted" data-testid="sprog-noreads">
          {t.sprog.noReads}
        </p>
      ) : (
        <>
          <div className="flex h-32 items-end gap-[2px]">
            {bars.map((b, i) => (
              <button
                key={b.from}
                type="button"
                onClick={() => setSel(i === sel ? null : i)}
                aria-label={fmt(t.sprog.barTip, { when: barRange(b), p: b.page, g: b.goal })}
                aria-pressed={sel === i}
                className={`flex h-full min-w-0 flex-1 flex-col justify-end rounded-sm ${sel === i ? 'bg-accent/10' : ''}`}
                data-testid="sprog-bar"
              >
                <span className="block w-full rounded-t-sm bg-teal" style={{ height: `${(b.goal / max) * 100}%` }} />
                <span className="block w-full bg-gold" style={{ height: `${(b.page / max) * 100}%` }} />
              </button>
            ))}
          </div>
          <div className="mt-1 flex gap-[2px]">
            {bars.map((b, i) => (
              <span key={b.from} className="num min-w-0 flex-1 overflow-hidden whitespace-nowrap text-center text-[11px] text-muted">
                {i % every === 0 ? b.label : ''}
              </span>
            ))}
          </div>
          <p className="num mt-2 min-h-5 text-[13px] font-bold" data-testid="sprog-tip" aria-live="polite">
            {cur ? fmt(t.sprog.barTip, { when: barRange(cur), p: cur.page, g: cur.goal }) : ''}
          </p>
        </>
      )}
      <div className="mt-1 flex flex-wrap gap-3 text-[13px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-3 w-3 rounded-sm bg-gold" /> {t.sprog.chartPage}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block h-3 w-3 rounded-sm bg-teal" /> {t.sprog.chartGoal}
        </span>
      </div>
    </div>
  );
}
