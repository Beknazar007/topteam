// «Напоминания» в «Ещё» (AC-36, AC-41): переключатель пишет profiles.notify; при ошибке возвращается к прежнему.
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

import { RemindersSwitch } from './RemindersSwitch';

const profile: Profile = {
  id: 'u1', tg_id: 1, tg_username: null, display_name: 'Ученик', avatar_url: null, notify: true, lang: 'ru',
};

function setup(p: Profile) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const me: Me = { profile: p, group: null, role: 'student', isAppOwner: false };
  qc.setQueryData(['me', 'u1'], me);
  const notify = () => qc.getQueryData<Me>(['me', 'u1'])?.profile.notify;
  render(
    <QueryClientProvider client={qc}>
      <RemindersSwitch profile={p} />
    </QueryClientProvider>,
  );
  return { notify };
}

describe('RemindersSwitch', () => {
  beforeEach(() => {
    eq.mockReset();
    update.mockClear();
  });

  it('по умолчанию включён; выключение сохраняет notify = false', async () => {
    eq.mockResolvedValue({ error: null });
    const { notify } = setup(profile);
    const sw = screen.getByRole('switch', { name: 'Напоминания' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(sw);
    expect(update).toHaveBeenCalledWith({ notify: false });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
    expect(notify()).toBe(false);
  });

  it('ошибка сохранения — флаг возвращается и видна ошибка', async () => {
    eq.mockResolvedValue({ error: { message: 'x' } });
    const { notify } = setup({ ...profile, notify: false });
    fireEvent.click(screen.getByRole('switch', { name: 'Напоминания' }));
    expect(update).toHaveBeenCalledWith({ notify: true });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Не удалось сохранить'));
    expect(notify()).toBe(false);
  });
});
