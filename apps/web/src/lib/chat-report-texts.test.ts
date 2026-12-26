// Тексты отчётов в Telegram-группу (supabase/functions/_shared/chat-report-texts.ts, фича chat-report).
// Deno в CI нет — чистый модуль проверяется здесь: шаблоны Т1–Т4, экранирование, упоминания, разбиение (CR-10…CR-20).
import {
  KY_DAYS,
  caughtEntry,
  MAX_PARTS,
  TG_LIMIT,
  ddmm,
  escapeHtml,
  linkReplies,
  mention,
  renderChatReport,
  type DailyPayload,
  type LessonPayload,
  type PlanPayload,
} from '../../../../supabase/functions/_shared/chat-report-texts.ts';

const P = (name: string, tg = 0) => ({ user_id: name, name, tg_id: tg || null, read: 1, target: 6 });
const done5 = ['Эмир', 'Адилет', 'Нурлан', 'Айбек', 'Бекзат'].map((n) => P(n));
const missed2 = [P('Улан', 222), P('Азамат', 111)];
const daily = (o: Partial<DailyPayload> = {}): DailyPayload => ({
  kind: 'daily',
  date: '2026-12-22',
  dow: 2,
  total: 7,
  done: done5,
  missed: missed2,
  ...o,
});
const lesson = (o: Partial<LessonPayload> = {}): LessonPayload => ({
  kind: 'lesson',
  week: '2026-12-20',
  part: 'A',
  dow: 4,
  time: '21:00',
  reps: 30,
  total: 7,
  done: done5,
  missed: missed2,
  ...o,
});
const a = (id: number, name: string) => `<a href="tg://user?id=${id}">${name}</a>`;
const mentions = (s: string) => (s.match(/<a href="tg:\/\/user\?id=\d+">/g) ?? []).length;

describe('chat-report-texts', () => {
  // Решение человека 2026-12-21: один список «Имя — x/цель», сверху меньше всех, без похвалы и совета
  const R = (name: string, read: number, tg = 0, target = 6) => ({ user_id: name, name, tg_id: tg || null, read, target });

  it('Т1: отчёт 23:59 — один список от меньшего к большему, не дошедшие с упоминанием', () => {
    const done = [R('Эмир', 9), R('Адилет', 6), R('Нурлан', 6)];
    const missed = [R('Улан', 2, 222), R('Азамат', 0, 111)];
    expect(renderChatReport(daily({ done, missed, total: 5 }))).toEqual([
      [
        '📖 Бүгүнкү окуу · 22.12, шейшемби',
        '',
        `${a(111, 'Азамат')} — 0/6`,
        `${a(222, 'Улан')} — 2/6`,
        'Адилет — 6/6',
        'Нурлан — 6/6',
        'Эмир — 9/6',
      ].join('\n'),
    ]);
  });

  it('23:59: рядом с нормой дня — сколько прочитано за всю часть от цели («· жалпы n/цель», решение 2026-12-24)', () => {
    const W = (name: string, read: number, part: number, tg = 0) => ({ ...R(name, read, tg), part_read: part, part_target: 30 });
    const m = renderChatReport(daily({ done: [W('Адилет', 6, 22)], missed: [W('Азамат', 2, 9, 111)], total: 2 }))[0];
    expect(m.split('\n').slice(2)).toEqual([`${a(111, 'Азамат')} — 2/6 · жалпы 9/30`, 'Адилет — 6/6 · жалпы 22/30']);
    // Старые строки журнала без полей части — как раньше; урочное сообщение «жалпы» не добавляет
    expect(renderChatReport(daily({ done: [R('Адилет', 6)], missed: [], total: 1 }))[0]).not.toContain('жалпы');
    expect(renderChatReport(lesson())[0]).not.toContain('жалпы');
  });

  it('нет деления на два списка, похвалы и совета — ни в 23:59, ни на уроке, ни когда выполнили все', () => {
    const all = [
      ...renderChatReport(daily()),
      ...renderChatReport(daily({ missed: [] })),
      ...renderChatReport(daily({ done: [] })),
      ...renderChatReport(lesson()),
      ...renderChatReport(lesson({ missed: [] })),
    ].join('\n');
    for (const w of ['аткаргандар', 'жете электер', 'Баракелде', 'Машаллах', 'Куранга', 'жеткендер', 'жете албагандар'])
      expect(all).not.toContain(w);
  });

  it('Т3: урочное — сколько каждый прочитал часть до урока, сверху меньше всех', () => {
    const done = [R('Эрмек', 30, 0, 30), R('Нурлан', 34, 0, 30)];
    const missed = [R('Айбек', 12, 7, 30), R('Бакыт', 4, 8, 30)];
    expect(renderChatReport(lesson({ dow: 0, time: '18:00', done, missed, total: 4 }))).toEqual([
      [
        '🕘 Сабак убактысы · жекшемби, 18:00',
        'Бул бөлүктүн максаты — 30 жолу.',
        '',
        `${a(8, 'Бакыт')} — 4/30`,
        `${a(7, 'Айбек')} — 12/30`,
        'Эрмек — 30/30',
        'Нурлан — 34/30',
      ].join('\n'),
    ]);
  });

  it('Т4: урочное — дошли все: тот же список без упоминаний', () => {
    const [m] = renderChatReport(lesson({ missed: [] }));
    expect(mentions(m)).toBe(0);
    expect(m.split('\n').slice(3)).toEqual(['Адилет — 1/6', 'Айбек — 1/6', 'Бекзат — 1/6', 'Нурлан — 1/6', 'Эмир — 1/6']);
  });

  it('CR-13: < > & в именах экранируются — и в списке, и в упоминании', () => {
    expect(escapeHtml('<b>Ali</b> & Co')).toBe('&lt;b&gt;Ali&lt;/b&gt; &amp; Co');
    const [m] = renderChatReport(daily({ done: [P('<b>Ali</b> & Co')], missed: [P('<i>x</i>', 5)], total: 2 }));
    expect(m).toContain('&lt;b&gt;Ali&lt;/b&gt; &amp; Co');
    expect(m).toContain(a(5, '&lt;i&gt;x&lt;/i&gt;'));
    expect(m).not.toMatch(/<b>|<i>/);
  });

  it('CR-13: упоминание tg://user?id только у не дошедших; без tg_id — просто имя', () => {
    const [m] = renderChatReport(daily());
    expect(mentions(m)).toBe(2);
    expect(mention({ name: 'Нет id', tg_id: null })).toBe('Нет id');
    expect(mention({ name: 'Строка', tg_id: '603' })).toBe(a(603, 'Строка'));
  });

  it('при равных числах — по кыргызскому алфавиту (Ң после Н, Ө после О, Ү после У)', () => {
    const names = ['Үмүт', 'Улан', 'Өмүр', 'Орозбек', 'Ңыр', 'Нурлан', 'Ыйман', 'Азамат'];
    const [m] = renderChatReport(daily({ done: names.map((n) => P(n)), missed: [], total: 8 }));
    expect(m.split('\n').slice(2).map((l) => l.split(' — ')[0])).toEqual(['Азамат', 'Нурлан', 'Ңыр', 'Орозбек', 'Өмүр', 'Улан', 'Үмүт', 'Ыйман']);
  });

  it('нет чисел в payload — только имя', () => {
    expect(renderChatReport(daily({ done: [{ name: 'Без чисел' }], missed: [], total: 1 })).join('\n')).toContain('\nБез чисел');
  });

  it('CR-16: нет заучивания — слов «жаттоо», «заучивание», «сүрө», «аят»', () => {
    const all = [
      ...renderChatReport(daily()),
      ...renderChatReport(daily({ missed: [] })),
      ...renderChatReport(lesson()),
      ...renderChatReport(lesson({ missed: [] })),
      ...Object.values(linkReplies).map((r) => (typeof r === 'function' ? r('Медресе') : r)),
    ].join('\n').toLowerCase();
    for (const w of ['жаттоо', 'заучивание', 'сүрө', 'аят']) expect(all).not.toContain(w);
  });

  it('CR-20: 60 учеников с длинными именами → ≤ 3 сообщения по ≤ 4096, ни одно упоминание не потеряно', () => {
    const long = (i: number) => `Абдурахмангазы${i} Мамыткожоев Нурбекович-Узакбаев ${'Ж'.repeat(20)}`;
    const missed = Array.from({ length: 60 }, (_, i) => P(long(i), 1_000_000_000 + i));
    const done = Array.from({ length: 40 }, (_, i) => R(long(100 + i), 6));
    const parts = renderChatReport(daily({ missed, done, total: 100 }));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.length).toBeLessThanOrEqual(MAX_PARTS);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TG_LIMIT);
    expect(mentions(parts.join('\n'))).toBe(60);
    for (let i = 0; i < 60; i++) expect(parts.join('\n')).toContain(`tg://user?id=${1_000_000_000 + i}"`);
  });

  it('CR-20: длинный отчёт делится по целым строкам; не влезает — сначала дошедшие сворачиваются в число', () => {
    const missed = Array.from({ length: 100 }, (_, i) => P(`Ученик ${i} ${'Ы'.repeat(50)}`, 500 + i));
    const done = Array.from({ length: 60 }, (_, i) => R(`Выполнил ${i} ${'Ө'.repeat(60)}`, 6));
    const parts = renderChatReport(daily({ missed, done, total: 160 }));
    expect(parts.length).toBeLessThanOrEqual(MAX_PARTS);
    const all = parts.join('\n');
    expect(mentions(all)).toBe(100);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(TG_LIMIT);
      expect((p.match(/<a /g) ?? []).length).toBe((p.match(/<\/a>/g) ?? []).length);
    }
    expect(all).toContain('✅ Дагы 60 шакирт максатка жетти.');
    expect(all).not.toContain('Выполнил 0 ');
    expect(all).toContain(`Ученик 0 ${'Ы'.repeat(50)}</a>`);
  });

  it('CR-20: короткий отчёт не сворачивается', () => {
    const parts = renderChatReport(daily());
    expect(parts).toHaveLength(1);
    expect(parts[0]).not.toContain('Дагы');
    expect(parts[0]).toContain('Бекзат — 1/6\nНурлан — 1/6');
  });

  it('дни недели и dd.mm', () => {
    expect(KY_DAYS).toEqual(['жекшемби', 'дүйшөмбү', 'шейшемби', 'шаршемби', 'бейшемби', 'жума', 'ишемби']);
    expect(ddmm('2026-03-05')).toBe('05.03');
    expect(renderChatReport(daily({ date: '2027-01-08', dow: 5 }))[0].split('\n')[0]).toBe('📖 Бүгүнкү окуу · 08.01, жума');
  });

  it('П1 и ответы CR-4 — по спеке', () => {
    expect(linkReplies.ok('Медресе')).toBe(
      'Ассаламу алейкум! Мен Kazyk · Хифз ботумун.\nБул топ «Медресе» менен байланышты.\n' +
        'Ар күнү саат 23:59да ким бүгүнкү окуу нормасын аткарганын жазып турам, ал эми сабак күнү — сабак башталганда ким максатка жеткенин.',
    );
    expect(linkReplies.bad_code).toBe('Код туура эмес же мөөнөтү бүттү. Тиркемеден жаңы код алыңыз.');
    expect(linkReplies.not_staff).toBe('Топту байланыштырууга устаз гана укуктуу.');
    expect(linkReplies.not_group).toBe('Бул буйрукту шакирттердин тобуна жөнөтүңүз.');
    expect(linkReplies.chat_taken).toBe('Бул чат башка топко байланган.');
  });
});

describe('chat-report-texts: дочитавшие прошлые недели (progress-catchup AC-23, AC-24)', () => {
  const PRAISE = '🌟 Баракелде! Планыңыздын өткөн апталарын жаап жатасыздар';
  const HEAD = '⏱ Өткөн апталарды бүтүргөндөр:';
  const C = (name: string, pages: number[]) => ({ user_id: name, name, pages });
  const R = (name: string, read: number, tg = 0, target = 6) => ({ user_id: name, name, tg_id: tg || null, read, target });

  it('нет дочитавших (пусто или поля нет) — ни похвалы, ни заголовка, ни пустой строки после списка', () => {
    for (const p of [daily(), daily({ caught_up: [] })]) {
      const all = renderChatReport(p).join('\n');
      expect(all).not.toContain(PRAISE);
      expect(all).not.toContain(HEAD);
      expect(all.endsWith('Эмир — 1/6')).toBe(true);
    }
  });

  it('один дочитавший — после списка, через пустую строку: похвала и «Айбек (64-бет)»', () => {
    const [m] = renderChatReport(daily({ caught_up: [C('Айбек', [64])] }));
    const lines = m.split('\n');
    expect(lines.slice(-3)).toEqual([
      '',
      '🌟 Баракелде! Планыңыздын өткөн апталарын жаап жатасыздар — абдан жакшы, ушундай уланта бериңиздер! Бирок бул аптадан жана башкалардан артта калбаңыздар.',
      `${HEAD} Айбек (64-бет)`,
    ]);
    expect(lines[lines.length - 4]).toBe('Эмир — 1/6');
  });

  it('несколько с несколькими страницами — по алфавиту, через запятую, одна похвала', () => {
    const all = renderChatReport(daily({ caught_up: [C('Бакыт', [63, 65]), C('Айбек', [64])] })).join('\n');
    expect(all).toContain(`${HEAD} Айбек (64-бет), Бакыт (63, 65-бет)`);
    expect(all.split(PRAISE)).toHaveLength(2);
  });

  it('одна и та же страница в двух частях пишется один раз', () => {
    expect(caughtEntry(C('Айбек', [64, 64, 65]))).toBe('Айбек (64, 65-бет)');
  });

  it('имена без упоминаний, экранированы; чисел x/30 и дат в блоке нет', () => {
    const parts = renderChatReport(daily({ missed: [], done: [], total: 0, caught_up: [C('<b>Ali</b> & Co', [10])] }));
    const block = parts.join('\n').split(PRAISE)[1];
    expect(block).toContain('&lt;b&gt;Ali&lt;/b&gt; &amp; Co (10-бет)');
    expect(block).not.toContain('tg://');
    expect(block).not.toMatch(/\d+\/\d+|\d\d\.\d\d/);
  });

  it('урочное сообщение блока не получает (AC-21)', () => {
    const p = { ...lesson(), caught_up: [C('Айбек', [64])] } as LessonPayload;
    expect(renderChatReport(p).join('\n')).not.toContain(HEAD);
  });

  it('похвала — в том же сообщении, что начало списка дочитавших', () => {
    const missed = Array.from({ length: 70 }, (_, i) => P(`Ученик ${i} ${'Ы'.repeat(30)}`, 700 + i));
    const parts = renderChatReport(daily({ missed, done: [], total: 70, caught_up: [C('Айбек', [64]), C('Бакыт', [65])] }));
    const withHead = parts.find((x) => x.includes(HEAD))!;
    expect(withHead).toContain(`${PRAISE}`);
    expect(withHead.indexOf(PRAISE)).toBeLessThan(withHead.indexOf(HEAD));
  });

  it('40 учеников с длинными именами: сначала сворачиваются дочитавшие, затем дошедшие; упоминания целы', () => {
    const long = (i: number) => `Абдурахмангазы${i} Мамыткожоев Нурбекович-Узакбаев ${'Ж'.repeat(30)}`;
    const missed = Array.from({ length: 40 }, (_, i) => P(long(i), 2_000_000_000 + i));
    const done = Array.from({ length: 40 }, (_, i) => R(long(100 + i), 6));
    const caught = Array.from({ length: 40 }, (_, i) => C(long(200 + i), [i + 1, i + 2, i + 3]));
    // Шаг 1: свернуть одних дочитавших хватает — дошедшие остаются списком
    const p1 = renderChatReport(daily({ missed, done, total: 80, caught_up: caught }));
    const a1 = p1.join('\n');
    expect(p1.length).toBeLessThanOrEqual(MAX_PARTS);
    for (const x of p1) expect(x.length).toBeLessThanOrEqual(TG_LIMIT);
    expect(a1).toContain(`${HEAD} 40 шакирт`);
    expect(a1).toContain(PRAISE);
    expect(a1).not.toContain('Дагы');
    expect(mentions(a1)).toBe(40);
    // Шаг 2: при ещё более длинном списке сворачиваются и дошедшие
    const more = Array.from({ length: 120 }, (_, i) => R(`${long(300 + i)} ${'Ө'.repeat(20)}`, 6));
    const p2 = renderChatReport(daily({ missed, done: more, total: 160, caught_up: caught }));
    const a2 = p2.join('\n');
    expect(p2.length).toBeLessThanOrEqual(MAX_PARTS);
    for (const x of p2) expect(x.length).toBeLessThanOrEqual(TG_LIMIT);
    expect(a2).toContain(`${HEAD} 40 шакирт`);
    expect(a2).toContain('✅ Дагы 120 шакирт максатка жетти.');
    expect(mentions(a2)).toBe(40);
  });

  it('короткий отчёт с дочитавшими не сворачивается', () => {
    const parts = renderChatReport(daily({ caught_up: [C('Айбек', [64])] }));
    expect(parts).toHaveLength(1);
    expect(parts[0]).not.toContain('шакирт');
  });
});

describe('chat-report-texts: отчёт плана (student-progress AC-37)', () => {
  const plan = (o: Partial<PlanPayload> = {}): PlanPayload => ({
    kind: 'plan',
    title: 'До Орозо',
    first: 64,
    last: 71,
    done: [{ name: 'Эмир', tg_id: 333 }, { name: 'Айбек', tg_id: 444 }],
    missed: [{ name: 'Улан', tg_id: 222 }, { name: 'Азамат', tg_id: null }],
    ...o,
  });
  it('обе строки: заголовок, «✅» и «⬜», имена по алфавиту с упоминанием; без tg_id — просто имя', () => {
    expect(renderChatReport(plan())).toEqual([
      [
        '📅 До Орозо · 64 → 71-бет',
        '',
        '✅ Пландын бардык беттерин окугандар:',
        `${a(444, 'Айбек')}, ${a(333, 'Эмир')}`,
        '',
        '⬜ Окуп бүтө электер:',
        `Азамат, ${a(222, 'Улан')}`,
      ].join('\n'),
    ]);
  });
  it('только «✅» или только «⬜» — пустой блок не выводится', () => {
    const onlyDone = renderChatReport(plan({ missed: [] })).join('\n');
    expect(onlyDone).toContain('✅');
    expect(onlyDone).not.toContain('⬜');
    const onlyMissed = renderChatReport(plan({ done: [] })).join('\n');
    expect(onlyMissed).toContain('⬜');
    expect(onlyMissed).not.toContain('✅');
  });
  it('имена и название экранированы, чисел r/P и «Сдал» нет', () => {
    const s = renderChatReport(plan({ title: 'План <b>', done: [{ name: '<b>Ali</b> & Co', tg_id: 5 }], missed: [] })).join('\n');
    expect(s).toContain('План &lt;b&gt;');
    expect(s).toContain(a(5, '&lt;b&gt;Ali&lt;/b&gt; &amp; Co'));
    expect(s).not.toMatch(/\d+\/\d+/);
    expect(s).not.toMatch(/Сдал|Тапшырды/);
  });
  it('длинный список — не больше 3 сообщений, упоминания не теряются', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ name: 'Ш'.repeat(60) + i, tg_id: 1000 + i }));
    const parts = renderChatReport(plan({ done: [], missed: many }));
    expect(parts.length).toBeLessThanOrEqual(MAX_PARTS);
    expect(parts.every((x) => x.length <= TG_LIMIT)).toBe(true);
    expect(parts.reduce((n, x) => n + mentions(x), 0)).toBe(150);
  });
});
