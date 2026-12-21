// Тексты отчётов в Telegram-группу (supabase/functions/_shared/chat-report-texts.ts, фича chat-report).
// Deno в CI нет — чистый модуль проверяется здесь: шаблоны Т1–Т4, экранирование, упоминания, разбиение (CR-10…CR-20).
import {
  KY_DAYS,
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
  it('Т1: отчёт 23:59 — есть невыполнившие (дословно по шаблону спеки)', () => {
    expect(renderChatReport(daily())).toEqual([
      [
        '📖 Бүгүнкү окуу · 22.12, шейшемби',
        '',
        '✅ Нормасын аткаргандар (5):',
        'Адилет — 1/6',
        'Айбек — 1/6',
        'Бекзат — 1/6',
        'Нурлан — 1/6',
        'Эмир — 1/6',
        'Баракелде! Машаллах, Аллах кабыл кылсын 🤲',
        '',
        '⏳ Бүгүн нормага жете электер (2):',
        `${a(111, 'Азамат')} — 1/6`,
        `${a(222, 'Улан')} — 1/6`,
        'Куранга көбүрөөк убакыт бөлүп коюңуздар — ошондо сабакка чейин максатка жетесиздер, ин шаа Аллах. Эртең нормасын толук окуйлу!',
      ].join('\n'),
    ]);
  });

  it('Т1: если не выполнил никто — блока «аткаргандар» нет', () => {
    const [m] = renderChatReport(daily({ done: [], total: 2 }));
    expect(m).not.toContain('аткаргандар');
    expect(m).not.toContain('Баракелде');
    expect(m.split('\n').slice(0, 3)).toEqual(['📖 Бүгүнкү окуу · 22.12, шейшемби', '', '⏳ Бүгүн нормага жете электер (2):']);
  });

  it('Т2: выполнили все — похвала и все со своими «x/норма», без упоминаний', () => {
    const ok = [P('Эмир'), { ...P('Адилет'), read: 9 }];
    expect(renderChatReport(daily({ missed: [], done: ok, total: 2 }))).toEqual([
      [
        '🌟 Машаллах! Бүгүн баары бүгүнкү планды аткарды (2/2).',
        'Баракелде, Аллах кабыл кылсын 🤲 Эртең да ушундай улантабыз!',
        '',
        'Адилет — 9/6',
        'Эмир — 1/6',
      ].join('\n'),
    ]);
  });

  it('Т2: список не влезает в 3 сообщения — короткая похвала без списка', () => {
    const many = Array.from({ length: 400 }, (_, i) => P(`Абдурахмангазы${i} ${'Ж'.repeat(40)}`));
    expect(renderChatReport(daily({ missed: [], done: many, total: 400 }))).toEqual([
      '🌟 Машаллах! Бүгүн баары бүгүнкү планды аткарды (400/400).\nБаракелде, Аллах кабыл кылсын 🤲 Эртең да ушундай улантабыз!',
    ]);
  });

  it('Т3: урочное — дошли не все', () => {
    expect(renderChatReport(lesson())).toEqual([
      [
        '🕘 Сабак убактысы · бейшемби, 21:00',
        'Бул бөлүктүн максаты — 30 жолу.',
        '',
        '✅ Максатка жеткендер (5):',
        'Адилет, Айбек, Бекзат, Нурлан, Эмир',
        'Машаллах, баракелде!',
        '',
        '⏳ Максатка жете албагандар (2):',
        `${a(111, 'Азамат')}, ${a(222, 'Улан')}`,
        'Кийинки бөлүккө Куранга көбүрөөк убакыт бөлүп окуйлу — ошондо максатка жетебиз, ин шаа Аллах!',
      ].join('\n'),
    ]);
    expect(renderChatReport(lesson({ dow: 0, time: '18:00' }))[0].split('\n')[0]).toBe('🕘 Сабак убактысы · жекшемби, 18:00');
  });

  it('Т4: урочное — дошли все', () => {
    expect(renderChatReport(lesson({ missed: [] }))).toEqual(['🕘 Сабак убактысы\n🌟 Машаллах! Баары максатка жетти (7/7). Баракелде!']);
  });

  it('CR-13: < > & в именах экранируются — и в списке, и в упоминании', () => {
    expect(escapeHtml('<b>Ali</b> & Co')).toBe('&lt;b&gt;Ali&lt;/b&gt; &amp; Co');
    const [m] = renderChatReport(daily({ done: [P('<b>Ali</b> & Co')], missed: [P('<i>x</i>', 5)], total: 2 }));
    expect(m).toContain('&lt;b&gt;Ali&lt;/b&gt; &amp; Co');
    expect(m).toContain(a(5, '&lt;i&gt;x&lt;/i&gt;'));
    expect(m).not.toMatch(/<b>|<i>/);
  });

  it('CR-13: упоминание tg://user?id только у невыполнивших; без tg_id — просто имя', () => {
    const [m] = renderChatReport(daily());
    expect(mentions(m)).toBe(2);
    expect(m.split('\n')[3]).not.toContain('<a ');
    expect(mention({ name: 'Нет id', tg_id: null })).toBe('Нет id');
    expect(mention({ name: 'Строка', tg_id: '603' })).toBe(a(603, 'Строка'));
  });

  it('сортировка по кыргызскому алфавиту (Ң после Н, Ө после О, Ү после У)', () => {
    const names = ['Үмүт', 'Улан', 'Өмүр', 'Орозбек', 'Ңыр', 'Нурлан', 'Ыйман', 'Азамат'];
    const [m] = renderChatReport(daily({ done: names.map((n) => P(n)), missed: [P('Эмир', 1)], total: 9 }));
    expect(m.split('\n').slice(3, 11).map((l) => l.split(' — ')[0])).toEqual(['Азамат', 'Нурлан', 'Ңыр', 'Орозбек', 'Өмүр', 'Улан', 'Үмүт', 'Ыйман']);
  });

  it('отчёт 23:59 — у каждого «x/норма» (решение 2026-12-21); урочное — без чисел у учеников', () => {
    const body = renderChatReport(daily()).join('\n');
    for (const n of ['Адилет', 'Айбек', 'Бекзат', 'Нурлан', 'Эмир']) expect(body).toContain(`${n} — 1/6`);
    expect(body).toContain(`${a(111, 'Азамат')} — 1/6`);
    const les = renderChatReport(lesson()).join('\n').replace(/tg:\/\/user\?id=\d+/g, '');
    expect(les).not.toMatch(/\d+\/\d+/);
    // Нет чисел в payload — только имя
    expect(renderChatReport(daily({ done: [{ name: 'Без чисел' }], total: 3 })).join('\n')).toContain('\nБез чисел\n');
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
    const done = Array.from({ length: 40 }, (_, i) => P(long(100 + i)));
    const parts = renderChatReport(daily({ missed, done, total: 100 }));
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.length).toBeLessThanOrEqual(MAX_PARTS);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(TG_LIMIT);
    expect(mentions(parts.join('\n'))).toBe(60);
    for (let i = 0; i < 60; i++) expect(parts.join('\n')).toContain(`tg://user?id=${1_000_000_000 + i}"`);
  });

  it('CR-20: длинный отчёт делится по целым именам; не влезает — сначала сворачивается список выполнивших', () => {
    const missed = Array.from({ length: 100 }, (_, i) => P(`Ученик ${i} ${'Ы'.repeat(50)}`, 500 + i));
    const done = Array.from({ length: 60 }, (_, i) => P(`Выполнил ${i} ${'Ө'.repeat(60)}`));
    const parts = renderChatReport(daily({ missed, done, total: 160 }));
    expect(parts.length).toBe(MAX_PARTS);
    const all = parts.join('\n');
    expect(mentions(all)).toBe(100);
    // Каждое упоминание целое: открывающих и закрывающих тегов поровну в каждой части
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(TG_LIMIT);
      expect((p.match(/<a /g) ?? []).length).toBe((p.match(/<\/a>/g) ?? []).length);
    }
    // Выполнившие — только числом, имена в упоминаниях не сокращены (хватило первого шага)
    expect(all).toContain('✅ Нормасын аткаргандар (60):');
    expect(all).not.toContain('Выполнил 0 ');
    expect(all).toContain(`Ученик 0 ${'Ы'.repeat(50)}</a>`);
  });

  it('CR-20: короткий отчёт не сворачивается', () => {
    const parts = renderChatReport(daily());
    expect(parts).toHaveLength(1);
    expect(parts[0]).toContain('Адилет — 1/6\nАйбек — 1/6');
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
