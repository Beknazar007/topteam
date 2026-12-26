// Тексты бота в Telegram-группе шакиртов (фича chat-report): отчёт 23:59 (Т1, Т2), урочное сообщение (Т3, Т4),
// ответы на команду привязки (П1, CR-4). Язык — только кыргызский (решение 5 спеки), формулировки утвердил человек.
// Чистый модуль без импортов Deno: его проверяет vitest (apps/web/src/lib/chat-report-texts.test.ts).
//
// Отчёты уходят с parse_mode: HTML — только так упоминание <a href="tg://user?id=…"> присылает ученику уведомление
// (CR-13). Поэтому каждое имя экранируется: имя «<b>Ali</b>» выводится как текст и не ломает разметку.
// Ответы на команды привязки — простым текстом (без parse_mode), экранировать там нечего.
// Отчёт 23:59 и урочное сообщение — один список «Имя — x/цель» (в 23:59 ещё «· жалпы n/цель части», 2026-12-24), сверху прочитавшие меньше всех, внизу больше всех,
// без деления на «выполнили / не выполнили», без похвалы и совета (решение человека 2026-12-21: на уроке видно,
// кто сколько прочитал до урока). Не дошедшие до цели — с упоминанием. Отчёт плана — по-прежнему только имена.
// После списка отчёта 23:59 — блок дочитавших прошлые недели (progress-catchup AC-22…AC-24): похвала одной строкой и
// «⏱ Өткөн апталарды бүтүргөндөр: Имя (63, 65-бет), …» — без упоминаний, чисел и дат. Нет дочитавших — блока нет.

export type ChatPerson = {
  user_id?: string;
  name: string;
  tg_id?: number | string | null;
  read?: number;
  target?: number;
  /** Отчёт 23:59: прочтений за всю текущую часть и цель части (миграция 032). Нет — строка как раньше. */
  part_read?: number;
  part_target?: number;
};
/** Дочитал прошлые недели с прошлого отчёта 23:59 (AC-22): страницы — по возрастанию недели, как пришли из БД. */
export type CaughtUp = { user_id?: string; name: string; pages: number[] };
export type DailyPayload = {
  kind: 'daily';
  date: string;
  dow: number;
  total: number;
  done: ChatPerson[];
  missed: ChatPerson[];
  /** Нет поля (старые строки журнала) или пусто — блока нет. */
  caught_up?: CaughtUp[];
};
export type LessonPayload = {
  kind: 'lesson';
  week: string;
  part: 'A' | 'B';
  dow: number;
  time: string;
  reps: number;
  total: number;
  done: ChatPerson[];
  missed: ChatPerson[];
};
/**
 * Недельный отчёт по плану группы (student-progress AC-37): только «прочитали все страницы плана» и «не прочитали».
 * Чисел, страниц и отметок «Сдал» у учеников нет. first / last — первая страница плана и последняя пройденная.
 */
export type PlanPayload = { kind: 'plan'; title: string; first: number | null; last: number | null; done: ChatPerson[]; missed: ChatPerson[] };
export type ChatPayload = DailyPayload | LessonPayload | PlanPayload;

/** Лимит Telegram — 4096 символов после разбора разметки; считаем по исходному HTML, это строже. */
export const TG_LIMIT = 4096;
/** Отчёт одного дня — не больше 3 сообщений (CR-20). */
export const MAX_PARTS = 3;
/** До скольких символов сокращается имя в упоминании, если иначе не уложиться в 3 сообщения. */
export const SHORT_NAME = 32;

/** Дни недели по dow Postgres (0 — воскресенье). */
export const KY_DAYS = ['жекшемби', 'дүйшөмбү', 'шейшемби', 'шаршемби', 'бейшемби', 'жума', 'ишемби'];

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const cut = (s: string, n: number) => {
  const chars = Array.from(s); // по символам, а не UTF-16: не режем эмодзи и суррогатные пары пополам
  return chars.length > n ? chars.slice(0, n).join('') + '…' : s;
};

/** Упоминание с уведомлением: ссылка tg://user?id не зависит от смены @username (CR-13). Без tg_id — просто имя. */
export function mention(p: ChatPerson, maxName?: number): string {
  const name = escapeHtml(maxName ? cut(p.name, maxName) : p.name);
  const id = p.tg_id == null ? '' : String(p.tg_id);
  return /^-?\d+$/.test(id) ? `<a href="tg://user?id=${id}">${name}</a>` : name;
}

/** dd.mm из 'YYYY-MM-DD'. */
export function ddmm(date: string): string {
  const [, m, d] = date.split('-');
  return `${d}.${m}`;
}

const collator = new Intl.Collator('ky');
const sorted = (xs: ChatPerson[]) => [...xs].sort((a, b) => collator.compare(a.name, b.name));

// ===== Шаблоны =====
const T = {
  dailyHead: (p: DailyPayload) => `📖 Бүгүнкү окуу · ${ddmm(p.date)}, ${KY_DAYS[p.dow] ?? ''}`,
  lessonHead: (p: LessonPayload) => `🕘 Сабак убактысы · ${KY_DAYS[p.dow] ?? ''}, ${p.time}`,
  lessonGoal: (reps: number) => `Бул бөлүктүн максаты — ${reps} жолу.`,
  // Хвост списка (дошедшие до цели) свёрнут в число, когда иначе не уложиться в 3 сообщения (CR-20)
  reachedMore: (n: number) => `✅ Дагы ${n} шакирт максатка жетти.`,
  // ✓ Проверено устазом 2026-12-22: ky-похвала дочитавшим и заголовок блока (progress-catchup AC-23, решение человека 7) —
  // перевод слов человека. ru для справки, в группу не уходит:
  //   «🌟 Молодцы! Вы закрываете прошлые недели своего плана — отлично, так держать! Но не отставайте от этой недели и от других.»
  //   «⏱ Дочитали прошлые недели: Айбек (стр. 64), Бакыт (стр. 63, 65)» / свёрнуто — «⏱ Дочитали прошлые недели: <n>»
  caughtPraise:
    '🌟 Баракелде! Планыңыздын өткөн апталарын жаап жатасыздар — абдан жакшы, ушундай уланта бериңиздер! ' +
    'Бирок бул аптадан жана башкалардан артта калбаңыздар.',
  caughtHead: '⏱ Өткөн апталарды бүтүргөндөр:',
  caughtCollapsed: (n: number) => `⏱ Өткөн апталарды бүтүргөндөр: ${n} шакирт`,
  // ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ: формулировки отчёта по плану (student-progress AC-37) написал developer
  planHead: (p: PlanPayload) => `📅 ${escapeHtml(p.title)} · ${p.first ?? '?'} → ${p.last ?? '?'}-бет`,
  planDone: 'Пландын бардык беттерин окугандар:',
  planMissed: 'Окуп бүтө электер:',
};

/** Ответы бота на команду привязки в группе (П1 и CR-4). Простой текст. */
export const linkReplies = {
  ok: (gymName: string) =>
    'Ассаламу алейкум! Мен Kazyk · Хифз ботумун.\n' +
    `Бул топ «${gymName}» менен байланышты.\n` +
    'Ар күнү саат 23:59да ким бүгүнкү окуу нормасын аткарганын жазып турам, ал эми сабак күнү — сабак башталганда ким максатка жеткенин.',
  bad_code: 'Код туура эмес же мөөнөтү бүттү. Тиркемеден жаңы код алыңыз.',
  not_staff: 'Топту байланыштырууга устаз гана укуктуу.',
  not_group: 'Бул буйрукту шакирттердин тобуна жөнөтүңүз.',
  chat_taken: 'Бул чат башка топко байланган.',
} as const;
export type LinkError = Exclude<keyof typeof linkReplies, 'ok'>;

// ===== Сборка и разбиение (CR-20) =====
// Сообщение — последовательность строк и списков имён. Делим только по целым строкам и целым именам:
// упоминание никогда не рвётся пополам и не теряется.
type Seg = { line: string } | { items: string[]; lines?: boolean };

function pack(segs: Seg[], limit = TG_LIMIT): string[] {
  const parts: string[] = [];
  let cur = '';
  const add = (piece: string, sep: string) => {
    if (!cur) {
      cur = piece;
    } else if (cur.length + sep.length + piece.length <= limit) {
      cur += sep + piece;
    } else {
      parts.push(cur.trim());
      cur = piece;
    }
  };
  for (const s of segs) {
    if ('line' in s) add(s.line, '\n');
    else s.items.forEach((it, i) => add(it, i === 0 || s.lines ? '\n' : ', '));
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

type Mode = { collapseCaught: boolean; collapseReached: boolean; shortNames: boolean };

/** «Имя (63, 65-бет)»: страницы без повторов (одна страница в двух частях — один раз), в порядке недель. */
export function caughtEntry(c: CaughtUp): string {
  const pages = [...new Set(c.pages)];
  return `${escapeHtml(c.name)} (${pages.join(', ')}-бет)`;
}

// ⚠ ТРЕБУЕТ ПРОВЕРКИ УСТАЗОМ: слово «жалпы» (всего за часть) в отчёте 23:59 — решение человека 2026-12-24, перевод developer
const partTotal = (x: ChatPerson) => (x.part_read == null || x.part_target == null ? '' : ` · жалпы ${x.part_read}/${x.part_target}`);

/** «Имя — x/цель» (в 23:59 — «Имя — сегодня/норма · жалпы за часть/цель»); без чисел в payload — только имя. */
const withCount = (x: ChatPerson, label: string) =>
  x.read == null || x.target == null ? label : `${label} — ${x.read}/${x.target}${partTotal(x)}`;

type Row = { p: ChatPerson; missed: boolean };

/** Один список: меньше всех прочитавшие сверху, больше всех — внизу; при равенстве — по алфавиту. */
function rows(p: DailyPayload | LessonPayload): Row[] {
  const all: Row[] = [...p.missed.map((x) => ({ p: x, missed: true })), ...p.done.map((x) => ({ p: x, missed: false }))];
  return all.sort((a, b) => (a.p.read ?? -1) - (b.p.read ?? -1) || collator.compare(a.p.name, b.p.name));
}

function segments(p: DailyPayload | LessonPayload, m: Mode): Seg[] {
  const segs: Seg[] = p.kind === 'daily' ? [{ line: T.dailyHead(p) }] : [{ line: T.lessonHead(p) }, { line: T.lessonGoal(p.reps) }];
  segs.push({ line: '' });
  const list = rows(p);
  // Не дошедшие идут первыми (у них меньше), поэтому свёртка хвоста не задевает упоминания
  const shown = m.collapseReached ? list.filter((r) => r.missed) : list;
  const label = (r: Row) => (r.missed ? mention(r.p, m.shortNames ? SHORT_NAME : undefined) : escapeHtml(r.p.name));
  if (shown.length) segs.push({ items: shown.map((r) => withCount(r.p, label(r))), lines: true });
  const hidden = list.length - shown.length;
  if (hidden) segs.push({ line: T.reachedMore(hidden) });
  // Блок дочитавших — только в 23:59 (урочное — снимок на начало урока, AC-21). Имена без упоминаний, по алфавиту.
  // Похвала склеена с началом списка в один элемент: pack не оторвёт её в другое сообщение (AC-24).
  const caught = p.kind === 'daily' ? [...(p.caught_up ?? [])].filter((c) => c.pages?.length) : [];
  if (caught.length) {
    segs.push({ line: '' });
    if (m.collapseCaught) {
      segs.push({ line: T.caughtPraise }, { line: T.caughtCollapsed(caught.length) });
    } else {
      const items = caught.sort((a, b) => collator.compare(a.name, b.name)).map(caughtEntry);
      items[0] = `${T.caughtPraise}\n${T.caughtHead} ${items[0]}`;
      segs.push({ items });
    }
  }
  return segs;
}

/**
 * Отчёт плана (AC-37): заголовок, «✅ …» и «⬜ …». Пустой список не выводится. Имена отмечаются упоминанием
 * (решение человека 13, 2026-12-19) — как невыполнившие в отчёте 23:59; без tg_id — просто имя.
 * Не помещается в 3 сообщения — имена в упоминаниях сокращаются до 32 символов; упоминания не выбрасываются.
 */
export function renderPlanReport(p: PlanPayload): string[] {
  const build = (short: boolean): Seg[] => {
    const segs: Seg[] = [{ line: T.planHead(p) }];
    for (const [list, title] of [[p.done, `✅ ${T.planDone}`], [p.missed, `⬜ ${T.planMissed}`]] as const) {
      if (!list.length) continue;
      segs.push({ line: '' }, { line: title }, { items: sorted(list).map((x) => mention(x, short ? SHORT_NAME : undefined)) });
    }
    return segs;
  };
  let parts = pack(build(false));
  if (parts.length > MAX_PARTS || parts.some((x) => x.length > TG_LIMIT)) parts = pack(build(true));
  return parts;
}

/**
 * Снимок отчёта → 1–3 сообщения HTML (CR-14, CR-20).
 * Не помещается в 3 сообщения по 4096 — по порядку: список дочитавших прошлые недели сворачивается в число (похвала
 * остаётся, AC-24), затем дошедшие до цели — в «✅ Дагы N…», затем имена в упоминаниях сокращаются до 32 символов.
 * Упоминания не выбрасываются никогда.
 */
export function renderChatReport(p: ChatPayload): string[] {
  if (p.kind === 'plan') return renderPlanReport(p);
  const modes: Mode[] = [
    { collapseCaught: false, collapseReached: false, shortNames: false },
    { collapseCaught: true, collapseReached: false, shortNames: false },
    { collapseCaught: true, collapseReached: true, shortNames: false },
    { collapseCaught: true, collapseReached: true, shortNames: true },
  ];
  let parts: string[] = [];
  for (const m of modes) {
    parts = pack(segments(p, m));
    if (parts.length <= MAX_PARTS && parts.every((x) => x.length <= TG_LIMIT)) return parts;
  }
  return parts;
}
