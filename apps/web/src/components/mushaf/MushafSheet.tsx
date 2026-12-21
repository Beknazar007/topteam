// Лист мусхафа — перенос buildPage / fitFramed / fitPage / mountPage из reference/hifz/app.js.
// Лист строится напрямую в DOM (как в оригинале): 15 строк по ~10 слов, после построения строки подгоняются
// по ширине (scaleX), а страницы 1–2 вписываются в круглый медальон. Цвета — из темы (.mp в index.css).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { type Mushaf, type Word } from '../../lib/mushaf';
import { usePrefs } from '../../lib/prefs';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Отметки слов (этап 3): ok — «Исправлено». */
export type WordMarks = Record<string, { ok: boolean }>;

// Фрагмент заучивания на листе не выделяется (AC-53, изменено 2026-12-17 по решению человека): лист — как обычный
// мусхаф, диапазон аятов показан строкой вне листа (GoalPage).
function wordHtml(w: Word, hl: string | undefined, marks: WordMarks | undefined) {
  if (w[1].endsWith(':0')) return `<span class="ae">${w[0]}</span>`;
  const m = marks?.[w[1]];
  const cl = 'wd' + (m ? (m.ok ? ' mk ok' : ' mk') : '') + (hl === w[1] ? ' hl' : '');
  return `<span class="${cl}" data-k="${w[1]}">${w[0]}</span>`;
}

function buildPage(M: Mushaf, p: number, o: { flow: boolean; flowFs: number; hl?: string; marks?: WordMarks }) {
  const pg = M.pages[p];
  const d = document.createElement('div');
  const fat = p <= 2 && !o.flow;
  d.className = 'mp' + (fat ? ' fat' : '') + (o.flow ? ' flow' : '');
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
    } else if (o.flow) l[1].forEach((w) => para.push(wordHtml(w, o.hl, o.marks)));
    else h += '<div class="ln w">' + l[1].map((w) => wordHtml(w, o.hl, o.marks)).join('') + '</div>';
  }
  flush();
  if (fat) h = `<div class="orn">${hd}<div class="med"><div class="medin">${h}</div></div></div>`;
  // Строка «джуз · сура» над текстом убрана: её заменил компактный PageChip над листом (или в полосе кнопок Telegram)
  d.innerHTML = h + `<div class="pn">${p.toLocaleString('ar-EG')}</div>`;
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
  onWordTap,
  holdToMark = false,
  onSheetTap,
}: {
  mushaf: Mushaf;
  page: number;
  /** Подсвеченное слово «сура:аят:слово» (переход из «Ошибок», этап 3). */
  hl?: string;
  marks?: WordMarks;
  /** Анимация перелистывания: 1 — вперёд, −1 — назад. */
  turn?: number;
  onWordTap?: (key: string, page: number) => void;
  /**
   * «Чтение» (решение 2026-12-22): короткое нажатие на лист — onSheetTap (показать / скрыть меню), шторка слова —
   * по удержанию слова 0,45 с. На остальных экранах — как раньше: нажатие на слово открывает шторку.
   */
  holdToMark?: boolean;
  onSheetTap?: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const prefs = usePrefs();
  const tapRef = useRef(onWordTap);
  tapRef.current = onWordTap;
  const sheetTapRef = useRef(onSheetTap);
  sheetTapRef.current = onSheetTap;

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const d = buildPage(mushaf, page, { flow: prefs.view === 'flow', flowFs: prefs.flowFs, hl, marks });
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
  }, [mushaf, page, hl, marks, turn, prefs.view, prefs.flowFs]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!holdToMark) {
      const onClick = (e: MouseEvent) => {
        const w = (e.target as HTMLElement).closest<HTMLElement>('.wd');
        if (w?.dataset.k) tapRef.current?.(w.dataset.k, page);
      };
      el.addEventListener('click', onClick);
      return () => el.removeEventListener('click', onClick);
    }
    // Удержание слова: таймер с pointerdown; сдвиг пальца (прокрутка, свайп) или отпускание раньше — отмена.
    // Сработавшее удержание гасит следующий click, чтобы меню не мигнуло.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    let fired = false;
    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      start = null;
    };
    const onDown = (e: PointerEvent) => {
      clear();
      fired = false;
      const w = (e.target as HTMLElement).closest<HTMLElement>('.wd');
      if (!w?.dataset.k || !tapRef.current) return;
      const key = w.dataset.k;
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        fired = true;
        clear();
        tapRef.current?.(key, page);
      }, 450);
    };
    const onMove = (e: PointerEvent) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) clear();
    };
    const onClick = () => {
      if (fired) {
        fired = false;
        return;
      }
      sheetTapRef.current?.();
    };
    const noMenu = (e: Event) => e.preventDefault(); // Android: долгое нажатие не открывает системное меню
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('click', onClick);
    el.addEventListener('contextmenu', noMenu);
    return () => {
      clear();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', clear);
      el.removeEventListener('pointercancel', clear);
      el.removeEventListener('click', onClick);
      el.removeEventListener('contextmenu', noMenu);
    };
  }, [page, holdToMark]);

  // iOS: при удержании не выделять текст и не показывать лупу
  return <div ref={host} data-testid="mushaf-sheet" className={holdToMark ? 'select-none [-webkit-touch-callout:none]' : undefined} />;
}
