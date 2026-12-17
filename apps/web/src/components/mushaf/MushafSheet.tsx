// Лист мусхафа — перенос buildPage / fitFramed / fitPage / mountPage из reference/hifz/app.js.
// Лист строится напрямую в DOM (как в оригинале): 15 строк по ~10 слов, после построения строки подгоняются
// по ширине (scaleX), а страницы 1–2 вписываются в круглый медальон. Цвета — из темы (.mp в index.css).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { juzOf, pageTitle, type Mushaf, type Word } from '../../lib/mushaf';
import { usePrefs } from '../../lib/prefs';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Отметки слов (этап 3): ok — «Исправлено». */
export type WordMarks = Record<string, { ok: boolean }>;

/** Фрагмент заучивания (этап 4, AC-53): аяты from…to суры s подсвечены, остальное приглушено. */
export interface SheetRange {
  s: number;
  from: number;
  to: number;
}

const inRange = (key: string, r: SheetRange | undefined) => {
  if (!r) return false;
  const [s, a] = key.split(':').map(Number);
  return s === r.s && a >= r.from && a <= r.to;
};

function wordHtml(w: Word, hl: string | undefined, marks: WordMarks | undefined, range?: SheetRange) {
  const fg = inRange(w[1], range);
  if (w[1].endsWith(':0')) return `<span class="ae${fg ? ' fa' : ''}">${w[0]}</span>`;
  const m = marks?.[w[1]];
  const cl = 'wd' + (fg ? ' fg' : '') + (m ? (m.ok ? ' mk ok' : ' mk') : '') + (hl === w[1] ? ' hl' : '');
  return `<span class="${cl}" data-k="${w[1]}">${w[0]}</span>`;
}

function buildPage(M: Mushaf, p: number, o: { flow: boolean; flowFs: number; hl?: string; marks?: WordMarks; juzLabel: string; range?: SheetRange }) {
  const pg = M.pages[p];
  const d = document.createElement('div');
  const fat = p <= 2 && !o.flow;
  d.className = 'mp' + (fat ? ' fat' : '') + (o.flow ? ' flow' : '') + (o.range ? ' frag' : '');
  d.dir = 'rtl';
  d.dataset.p = String(p);
  if (o.flow) d.style.setProperty('--ffs', o.flowFs + 'px');
  let h = '';
  let hd = '';
  let para: string[] = [];
  const flush = () => {
    if (para.length) {
      h += `<p class="fl">${para.join(' ')}</p>`;
      para = [];
    }
  };
  for (const l of pg?.l ?? []) {
    if (l[0] === 'h') {
      flush();
      const x = `<div class="ln h"><div class="hd">سُورَةُ ${esc(M.surahs[l[1] - 1][0])}</div></div>`;
      if (fat) hd += x;
      else h += x;
    } else if (l[0] === 'b') {
      flush();
      h += `<div class="ln b"><span class="bsmg" role="img" aria-label="${esc(M.bsm)}">﷽</span></div>`;
    } else if (o.flow) l[1].forEach((w) => para.push(wordHtml(w, o.hl, o.marks, o.range)));
    else h += '<div class="ln w">' + l[1].map((w) => wordHtml(w, o.hl, o.marks, o.range)).join('') + '</div>';
  }
  flush();
  if (fat) h = `<div class="orn">${hd}<div class="med"><div class="medin">${h}</div></div></div>`;
  d.innerHTML =
    `<div class="rh"><span>${esc(o.juzLabel)} ${juzOf(p)}</span><span>${esc(pageTitle(M, p))}</span></div>` +
    h +
    `<div class="pn">${p.toLocaleString('ar-EG')}</div>`;
  return d;
}

/** Страницы 1–2: строки вписываются в круг медальона. */
function fitFramed(d: HTMLElement) {
  const med = d.querySelector<HTMLElement>('.med');
  if (!med) return;
  const D = med.clientWidth;
  if (D <= 0) return;
  const lines = [...d.querySelectorAll<HTMLElement>('.med .ln')];
  const n = lines.length;
  const R = D / 2 - 9;
  const K = 1.7;
  d.style.setProperty('--fs', '20px');
  const nat = lines.map((l) => {
    l.style.transform = 'none';
    l.style.width = 'max-content';
    const w = l.offsetWidth;
    l.style.width = '';
    return w;
  });
  const room = (i: number, f: number) => {
    const lh = f * K;
    const y = Math.abs(i - (n - 1) / 2) * lh + lh * 0.28;
    return y >= R ? 0 : 2 * Math.sqrt(R * R - y * y) - 10;
  };
  let fs = Math.min((0.86 * D) / (n * K), (D / 337) * 27);
  for (let t = 0; t < 60 && lines.some((_, i) => ((nat[i] * fs) / 20) * 0.88 > room(i, fs)); t++) fs *= 0.98;
  d.style.setProperty('--fs', fs + 'px');
  d.style.setProperty('--lh', fs * K + 'px');
  lines.forEach((l, i) => {
    const w = (nat[i] * fs) / 20;
    const r = room(i, fs);
    l.style.transform = w > r ? `scaleX(${r / w})` : 'none';
  });
}

/** Обычная страница: размер шрифта по ширине, длинные строки растягиваются/сжимаются scaleX (0.86…1.14). */
function fitPage(d: HTMLElement) {
  if (d.classList.contains('flow')) return;
  if (d.classList.contains('fat')) return fitFramed(d);
  const cs = getComputedStyle(d);
  const W = d.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (!(W > 0)) return;
  const lines = [...d.querySelectorAll<HTMLElement>('.ln.w')];
  if (!lines.length) return;
  d.style.setProperty('--fs', '20px');
  const nat = lines.map((l) => {
    l.style.transform = 'none';
    l.style.width = 'max-content';
    const w = l.offsetWidth;
    l.style.width = '';
    return w;
  });
  const srt = [...nat].sort((x, y) => x - y);
  const p50 = srt[Math.floor(srt.length * 0.5)];
  if (!(p50 > 0)) return;
  const base = Math.min((W / 364) * 25, (20 * W) / p50, (20 * W) / srt[srt.length - 1] / 0.86);
  d.style.setProperty('--fs', base + 'px');
  d.style.setProperty('--lh', base * 1.86 + 'px');
  lines.forEach((l, i) => {
    const w0 = (nat[i] * base) / 20;
    const short = w0 < 0.6 * W;
    l.classList.toggle('c', short);
    if (short) {
      l.style.transform = 'none';
      l.style.width = '';
      return;
    }
    const sc = Math.max(0.86, Math.min(1.14, W / w0));
    l.style.width = W / sc + 'px';
    l.style.transform = `scaleX(${sc})`;
  });
}

export function MushafSheet({
  mushaf,
  page,
  hl,
  marks,
  turn = 0,
  juzLabel,
  onWordTap,
  range,
}: {
  mushaf: Mushaf;
  page: number;
  /** Подсвеченное слово «сура:аят:слово» (переход из «Ошибок», этап 3). */
  hl?: string;
  marks?: WordMarks;
  /** Анимация перелистывания: 1 — вперёд, −1 — назад. */
  turn?: number;
  juzLabel: string;
  onWordTap?: (key: string, page: number) => void;
  range?: SheetRange;
}) {
  const host = useRef<HTMLDivElement>(null);
  const prefs = usePrefs();
  const tapRef = useRef(onWordTap);
  // Диапазон — числами в зависимостях: новый объект при каждой отрисовке не перестраивает лист
  const rs = range?.s;
  const rf = range?.from;
  const rt = range?.to;
  tapRef.current = onWordTap;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const d = buildPage(mushaf, page, { flow: prefs.view === 'flow', flowFs: prefs.flowFs, hl, marks, juzLabel, range: rs ? { s: rs, from: rf!, to: rt! } : undefined });
    if (turn) d.classList.add(turn > 0 ? 'tn' : 'tp');
    el.replaceChildren(d);
    const run = () => fitPage(d);
    run();
    // Шрифт Hafs мог ещё не загрузиться — подогнать ещё раз, когда загрузится
    let alive = true;
    void document.fonts?.ready.then(() => alive && run());
    const onResize = () => run();
    window.addEventListener('resize', onResize);
    return () => {
      alive = false;
      window.removeEventListener('resize', onResize);
    };
  }, [mushaf, page, hl, marks, turn, juzLabel, prefs.view, prefs.flowFs, rs, rf, rt]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>('.wd');
      if (w?.dataset.k) tapRef.current?.(w.dataset.k, page);
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [page]);

  return <div ref={host} data-testid="mushaf-sheet" />;
}
