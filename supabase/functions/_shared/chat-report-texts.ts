// Тексты бота в Telegram-группе шакиртов (фича chat-report): отчёт 23:59 (Т1, Т2), урочное сообщение (Т3, Т4),
// ответы на команду привязки (П1, CR-4). Язык — только кыргызский (решение 5 спеки), формулировки утвердил человек.
// Чистый модуль без импортов Deno: его проверяет vitest (apps/web/src/lib/chat-report-texts.test.ts).
//
// Отчёты уходят с parse_mode: HTML — только так упоминание <a href="tg://user?id=…"> присылает ученику уведомление
// (CR-13). Поэтому каждое имя экранируется: имя «<b>Ali</b>» выводится как текст и не ломает разметку.
// Ответы на команды привязки — простым текстом (без parse_mode), экранировать там нечего.
// Отчёт 23:59: у каждого ученика «x/норма» — сколько прочитал сегодня (решение человека 2026-12-21, заменяет решение 1:
// «отправлять в группу, кто сколько прочитал, всех»). Урочное сообщение и отчёт плана — по-прежнему только имена.

export type ChatPerson = { user_id?: string; name: string; tg_id?: number | string | null; read?: number; target?: number };
export type DailyPayload = { kind: 'daily'; date: string; dow: number; total: number; done: ChatPerson[]; missed: ChatPerson[] };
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
  dailyDone: (n: number) => `✅ Нормасын аткаргандар (${n}):`,
  dailyDonePraise: 'Баракелде! Машаллах, Аллах кабыл кылсын 🤲',
  dailyMissed: (n: number) => `⏳ Бүгүн нормага жете электер (${n}):`,
  dailyMissedAdvice:
    'Куранга көбүрөөк убакыт бөлүп коюңуздар — ошондо сабакка чейин максатка жетесиздер, ин шаа Аллах. Эртең нормасын толук окуйлу!',
  dailyAll: (n: number) => `🌟 Машаллах! Бүгүн баары бүгүнкү планды аткарды (${n}/${n}).\nБаракелде, Аллах кабыл кылсын 🤲 Эртең да ушундай улантабыз!`,
  lessonHead: (p: LessonPayload) => `🕘 Сабак убактысы · ${KY_DAYS[p.dow] ?? ''}, ${p.time}`,
  lessonGoal: (reps: number) => `Бул бөлүктүн максаты — ${reps} жолу.`,
  lessonDone: (n: number) => `✅ Максатка жеткендер (${n}):`,
  lessonDonePraise: 'Машаллах, баракелде!',
  lessonMissed: (n: number) => `⏳ Максатка жете албагандар (${n}):`,
  lessonMissedAdvice: 'Кийинки бөлүккө Куранга көбүрөөк убакыт бөлүп окуйлу — ошондо максатка жетебиз, ин шаа Аллах!',
  lessonAll: (n: number) => `🕘 Сабак убактысы\n🌟 Машаллах! Баары максатка жетти (${n}/${n}). Баракелде!`,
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

type Mode = { collapseDone: boolean; shortNames: boolean };

/** «Имя — x/норма» для отчёта 23:59; без чисел в payload — только имя. */
const withCount = (x: ChatPerson, label: string) =>
  x.read == null || x.target == null ? label : `${label} — ${x.read}/${x.target}`;

/** Отчёт 23:59: каждый ученик отдельной строкой со своим «x/норма» (так легче найти себя в длинном списке). */
const dailyItems = (xs: ChatPerson[], label: (x: ChatPerson) => string): Seg => ({ items: xs.map((x) => withCount(x, label(x))), lines: true });

function segments(p: DailyPayload | LessonPayload, m: Mode): Seg[] {
  const daily = p.kind === 'daily';
  const done = sorted(p.done);
  const missed = sorted(p.missed);
  const segs: Seg[] = daily ? [{ line: T.dailyHead(p) }] : [{ line: T.lessonHead(p) }, { line: T.lessonGoal(p.reps) }];
  // Если не выполнил никто, блок «аткаргандар» не выводится (CR-10)
  if (done.length) {
    segs.push({ line: '' }, { line: daily ? T.dailyDone(done.length) : T.lessonDone(done.length) });
    // Выполнивших хвалим именами без упоминания (решение 4 по открытым вопросам)
    if (!m.collapseDone)
      segs.push(daily ? dailyItems(done, (x) => escapeHtml(x.name)) : { items: done.map((x) => escapeHtml(x.name)) });
    segs.push({ line: daily ? T.dailyDonePraise : T.lessonDonePraise });
  }
  segs.push(
    { line: '' },
    { line: daily ? T.dailyMissed(missed.length) : T.lessonMissed(missed.length) },
    daily
      ? dailyItems(missed, (x) => mention(x, m.shortNames ? SHORT_NAME : undefined))
      : { items: missed.map((x) => mention(x, m.shortNames ? SHORT_NAME : undefined)) },
    { line: daily ? T.dailyMissedAdvice : T.lessonMissedAdvice },
  );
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
 * Снимок отчёта → 1–3 сообщения HTML (CR-10, CR-11, CR-14, CR-20).
 * Все выполнили — одно короткое сообщение без списков и упоминаний (Т2 / Т4).
 * Не помещается в 3 сообщения по 4096 — сначала список выполнивших сворачивается до числа, затем имена в упоминаниях
 * сокращаются до 32 символов. Упоминания не выбрасываются никогда.
 */
export function renderChatReport(p: ChatPayload): string[] {
  if (p.kind === 'plan') return renderPlanReport(p);
  if (!p.missed.length) {
    const n = p.total || p.done.length;
    if (p.kind === 'lesson') return [T.lessonAll(n)];
    // Выполнили все — та же похвала, а под ней все со своими числами; не влезает — короткая версия без списка
    const full = pack([{ line: T.dailyAll(n) }, { line: '' }, dailyItems(sorted(p.done), (x) => escapeHtml(x.name))]);
    return full.length <= MAX_PARTS ? full : [T.dailyAll(n)];
  }
  const modes: Mode[] = [
    { collapseDone: false, shortNames: false },
    { collapseDone: true, shortNames: false },
    { collapseDone: true, shortNames: true },
  ];
  let parts: string[] = [];
  for (const m of modes) {
    parts = pack(segments(p, m));
    if (parts.length <= MAX_PARTS && parts.every((x) => x.length <= TG_LIMIT)) return parts;
  }
  return parts;
}
