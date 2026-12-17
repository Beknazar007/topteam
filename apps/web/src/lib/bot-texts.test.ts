// Тексты и разбор команд бота (supabase/functions/_shared/bot-texts.ts) — чистые функции Edge Functions.
// Deno в CI нет, поэтому модуль без импортов проверяется здесь (AC-37, AC-41, мелочь м5 ревью этапа 3).
import {
  botCommands,
  botTexts,
  notificationPayload,
  parseJoin,
  parseLogin,
  pickLang,
} from '../../../../supabase/functions/_shared/bot-texts.ts';

const AC41 =
  'Ассаламу алейкум! Я бот Kazyk · Хифз — трекер чтения и заучивания Корана. Каждое утро я буду присылать норму на день, а также замечания устаза. /stop — выключить, /notify — включить.';

describe('bot-texts', () => {
  it('приветствие /start — дословно по AC-41', () => {
    expect(botTexts('ru').start).toBe(AC41);
  });

  it('язык: профиль, иначе язык Telegram, иначе ru', () => {
    expect(pickLang('ky')).toBe('ky');
    expect(pickLang('ru', 'ky')).toBe('ru');
    expect(pickLang(null, 'ky')).toBe('ky');
    expect(pickLang(undefined, 'en')).toBe('ru');
    expect(pickLang('xx')).toBe('ru');
  });

  it('нет TopTeam, WOD и «зала» ни в одном тексте и команде (AC-41)', () => {
    for (const lang of ['ru', 'ky'] as const) {
      const all = [...Object.values(botTexts(lang)), ...botCommands(lang).map((c) => c.description)].join('\n');
      expect(all).not.toMatch(/topteam|wod|зал/i);
      expect(all).toContain('Kazyk · Хифз');
    }
  });

  it('ky — свои тексты для каждого ключа', () => {
    const ru = botTexts('ru');
    const ky = botTexts('ky');
    expect(Object.keys(ky)).toEqual(Object.keys(ru));
    for (const k of Object.keys(ru) as (keyof typeof ru)[]) expect(ky[k]).not.toBe(ru[k]);
  });

  it('команды /start, /stop, /notify', () => {
    expect(botCommands('ky').map((c) => c.command)).toEqual(['start', 'stop', 'notify']);
  });

  it('уведомление: простой текст без parse_mode, заметка устаза не экранируется и не теряется', () => {
    const text = '✍️ Устаз оставил замечание: Аль-Мульк 67:3 — «<b>мадд</b> & вакф»';
    const p = notificationPayload({ tg_id: 42, text, lang: 'ky' }, 'https://app.example');
    expect(p).not.toHaveProperty('parse_mode');
    expect(p.text).toBe(text);
    expect(p.chat_id).toBe(42);
    expect(p.reply_markup.inline_keyboard[0][0]).toEqual({ text: botTexts('ky').open, web_app: { url: 'https://app.example' } });
    expect(notificationPayload({ tg_id: 1, text: 'x', lang: null }, 's').reply_markup.inline_keyboard[0][0].text).toBe(
      botTexts('ru').open,
    );
  });

  it('разбор /start join_<КОД> и login_<nonce> — как раньше', () => {
    expect(parseJoin('/start join_ab12cd')).toBe('AB12CD');
    expect(parseJoin('/start join_AB12C')).toBeNull();
    expect(parseJoin('/start')).toBeNull();
    expect(parseLogin('/start login_abcdefghijklmnop')).toBe('abcdefghijklmnop');
    expect(parseLogin('/start login_short')).toBeNull();
    expect(parseLogin('/start join_AB12CD')).toBeNull();
  });
});
