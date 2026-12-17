import { useMemo, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { useT } from '../../lib/i18n';
import { clampPage, JUZ, juzOf, type Mushaf } from '../../lib/mushaf';

/** Переход к странице, к одному из 30 джузов или 114 сур с поиском (gotoSheet в reference, AC-34). */
export function GotoSheet({
  open,
  onClose,
  mushaf,
  page,
  onGo,
}: {
  open: boolean;
  onClose: () => void;
  mushaf: Mushaf;
  page: number;
  onGo: (p: number) => void;
}) {
  const t = useT();
  const [num, setNum] = useState('');
  const [q, setQ] = useState('');
  const go = (p: number) => {
    onClose();
    setNum('');
    setQ('');
    onGo(p);
  };
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return mushaf.surahs
      .map((x, i) => ({ x, n: i + 1 }))
      .filter(({ x, n }) => !s || x[1].toLowerCase().includes(s) || String(n) === s || x[0].includes(s));
  }, [mushaf, q]);
  const curJuz = juzOf(page);
  return (
    <Sheet open={open} onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (num !== '') go(clampPage(num));
        }}
      >
        <input
          className="field min-w-0 flex-1"
          type="number"
          inputMode="numeric"
          min={1}
          max={604}
          placeholder={t.mushaf.gotoPage}
          aria-label={t.mushaf.gotoPage}
          value={num}
          onChange={(e) => setNum(e.target.value)}
        />
        <button type="submit" className="h-12 flex-none rounded-2xl bg-accent px-5 font-extrabold text-onaccent">
          {t.mushaf.goto}
        </button>
      </form>

      <h3 className="h-section">{t.mushaf.juzs}</h3>
      <div className="grid grid-cols-6 gap-2">
        {JUZ.map((p, i) => (
          <button
            key={p}
            type="button"
            onClick={() => go(p)}
            className={`h-12 rounded-xl border text-sm font-semibold ${curJuz === i + 1 ? 'border-gold text-gold' : 'border-line bg-surface2'}`}
          >
            {i + 1}
          </button>
        ))}
      </div>

      <h3 className="h-section">{t.mushaf.surahs}</h3>
      <input className="field mb-2.5" placeholder={t.mushaf.search} aria-label={t.mushaf.search} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid grid-cols-2 gap-2">
        {list.map(({ x, n }) => (
          <button
            key={n}
            type="button"
            onClick={() => go(x[2])}
            className="flex min-h-12 min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap rounded-xl border border-line bg-surface2 px-2.5 text-left text-[13.5px]"
          >
            <i className="min-w-[18px] flex-none text-xs not-italic text-dim">{n}</i>
            <span className="min-w-0 truncate">{x[1]}</span>
            <span className="font-hafs ml-auto flex-none text-[15px] text-gold">{x[0]}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
