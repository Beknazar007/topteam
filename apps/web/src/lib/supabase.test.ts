import { errorText } from './supabase';
import { DICTS } from './i18n';

describe('errorText', () => {
  it('неверный код группы (AC-4)', () => {
    expect(errorText({ message: 'invalid_invite_code' })).toBe('Код не найден. Проверьте код у устаза.');
  });
  it('уже в группе — с названием из detail (AC-5)', () => {
    expect(errorText({ message: 'already_in_group', details: 'Медресе' })).toBe('Вы уже состоите в группе «Медресе»');
    expect(errorText({ message: 'already_in_group' })).toBe('Вы уже состоите в группе');
  });
  it('на кыргызском и неизвестная ошибка', () => {
    expect(errorText({ message: 'forbidden' }, DICTS.ky)).toBe(DICTS.ky.err.forbidden);
    expect(errorText(new Error('boom'))).toBe(DICTS.ru.err.generic);
  });
});
