// «План группы» в «Ещё» (student-progress AC-36): по умолчанию включён, пишет profiles.notify_plan,
// неактивен при выключенных «Напоминаниях».
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Me, Profile } from '../../lib/me';

const eq = vi.fn();
const update = vi.fn(() => ({ eq }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => ({ update }) },
  errorText: () => 'Не удалось сохранить',
}));

import { PlanRemindersSwitch } from './PlanRemindersSwitch';

const profile: Profile = {
  id: 'u1', tg_id: 1, tg_username: null, display_name: 'Ученик', avatar_url: null, notify: true, notify_plan: true, lang: 'ru',
};

function setup(p: Profile) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const me: Me = { profile: p, group: null, role: 'student', isAppOwner: false };
  qc.setQueryData(['me', 'u1'], me);
  const flag = () => qc.getQueryData<Me>(['me', 'u1'])?.profile.notify_plan;
  render(
    <QueryClientProvider client={qc}>
      <PlanRemindersSwitch profile={p} />
    </QueryClientProvider>,
  );
  return { flag };
}

describe('PlanRemindersSwitch', () => {
  beforeEach(() => {
    eq.mockReset();
    update.mockClear();
  });

  it('по умолчанию включён (и без поля в профиле); выключение пишет notify_plan = false', () => {
    eq.mockResolvedValue({ error: null });
    const { flag } = setup({ ...profile, notify_plan: undefined });
    const sw = screen.getByRole('switch', { name: 'План группы' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw);
    expect(update).toHaveBeenCalledWith({ notify_plan: false });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
    expect(flag()).toBe(false);
  });

  it('при выключенных «Напоминаниях» — неактивен и ничего не пишет', () => {
    setup({ ...profile, notify: false });
    const sw = screen.getByRole('switch', { name: 'План группы' });
    expect(sw).toBeDisabled();
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(update).not.toHaveBeenCalled();
  });

  it('ошибка сохранения — флаг возвращается и видна ошибка', async () => {
    eq.mockResolvedValue({ error: { message: 'x' } });
    const { flag } = setup({ ...profile, notify_plan: false });
    fireEvent.click(screen.getByRole('switch', { name: 'План группы' }));
    expect(update).toHaveBeenCalledWith({ notify_plan: true });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Не удалось сохранить'));
    expect(flag()).toBe(false);
  });
});
