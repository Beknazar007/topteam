// Карточка «Telegram-группа» (lib/group-chat.ts): ссылка startgroup, команда, состояния, время по Бишкеку (CR-1, CR-2, CR-19).
import { activeCode, chatCardState, fmtDayTime, fmtHm, linkCommand, startGroupUrl, type ChatStatus } from './group-chat';

const base: ChatStatus = { linked: false, title: null, enabled: false, blocked: false, last_report_at: null, pending_code: null };
const NOW = Date.UTC(2026, 11, 17, 6, 0); // 17.12.2026 12:00 по Бишкеку

describe('group-chat', () => {
  it('CR-2: ссылка startgroup=link_<КОД> и команда /link@бот КОД', () => {
    expect(startGroupUrl('AB2CD3EF', 'TopTeam07Bot')).toBe('https://t.me/TopTeam07Bot?startgroup=link_AB2CD3EF');
    expect(linkCommand('AB2CD3EF', 'TopTeam07Bot')).toBe('/link@TopTeam07Bot AB2CD3EF');
  });

  it('состояния карточки', () => {
    expect(chatCardState(undefined, NOW)).toBe('unlinked');
    expect(chatCardState(base, NOW)).toBe('unlinked');
    const withCode = { ...base, pending_code: { code: 'AB2CD3EF', expires_at: NOW + 60_000 } };
    expect(chatCardState(withCode, NOW)).toBe('code');
    expect(activeCode(withCode, NOW)?.code).toBe('AB2CD3EF');
    // код истёк, пока экран был открыт — снова «Привязать»
    expect(chatCardState(withCode, NOW + 60_000)).toBe('unlinked');
    expect(activeCode(withCode, NOW + 60_000)).toBeNull();
    const linked = { ...base, linked: true, title: 'Шакирттер', enabled: true };
    expect(chatCardState(linked, NOW)).toBe('linked');
    expect(chatCardState({ ...linked, pending_code: withCode.pending_code }, NOW)).toBe('linked');
    expect(chatCardState({ ...linked, blocked: true }, NOW)).toBe('blocked');
  });

  it('CR-2, CR-19: время по Бишкеку, не по часовому поясу телефона', () => {
    expect(fmtHm(NOW)).toBe('12:00');
    expect(fmtHm(Date.UTC(2026, 11, 17, 18, 5))).toBe('00:05');
    // 17.12 23:59 по Бишкеку = 17:59 UTC; 18.12 00:05 по Бишкеку — ещё 17.12 по UTC
    expect(fmtDayTime(Date.UTC(2026, 11, 17, 17, 59))).toEqual({ date: '17.12', time: '23:59' });
    expect(fmtDayTime(Date.UTC(2026, 11, 17, 18, 5))).toEqual({ date: '18.12', time: '00:05' });
  });
});
