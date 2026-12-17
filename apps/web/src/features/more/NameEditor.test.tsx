// «Имя» в «Ещё» (edit-name): шторка пишет profiles.display_name своей строки; кеш useMe обновляется сразу,
// при ошибке откатывается и показывается тост; пустое (после trim) и длиннее 64 символов не сохраняется.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Me, Profile } from '../../lib/me';

const select = vi.fn();
const eq = vi.fn(() => ({ select }));
const update = vi.fn((v: unknown) => (void v, { eq }));
vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => ({ update }) },
  errorText: () => 'Не удалось сохранить',
}));
const toast = vi.fn();
vi.mock('../../lib/toast', () => ({ toast: (s: string) => toast(s) }));

import { NameEditor } from './NameEditor';

const profile: Profile = {
  id: 'u1', tg_id: 1, tg_username: null, display_name: 'Ученик', avatar_url: null, notify: true, lang: 'ru',
};

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const me: Me = { profile, group: null, role: 'student', isAppOwner: false };
  qc.setQueryData(['me', 'u1'], me);
  const inv = vi.spyOn(qc, 'invalidateQueries');
  const name = () => qc.getQueryData<Me>(['me', 'u1'])?.profile.display_name;
  render(
    <QueryClientProvider client={qc}>
      <NameEditor profile={profile} groupName="Группа 1" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Изменить имя' }));
  const input = screen.getByRole('textbox', { name: 'Имя' });
  const saveBtn = screen.getByRole('button', { name: 'Сохранить' });
  return { name, input, saveBtn, inv };
}

describe('NameEditor', () => {
  beforeEach(() => {
    select.mockReset();
    eq.mockClear();
    update.mockClear();
    toast.mockClear();
  });

  it('показывает имя и группу; сохраняет обрезанное имя своей строки и сразу обновляет кеш', async () => {
    select.mockResolvedValue({ data: [{ id: 'u1' }], error: null });
    const { name, input, saveBtn, inv } = setup();
    expect(screen.getByTestId('my-name')).toHaveTextContent('Ученик');
    expect(screen.getByText('Группа 1')).toBeInTheDocument();
    expect(input).toHaveValue('Ученик');
    fireEvent.change(input, { target: { value: '  Айбек  ' } });
    fireEvent.click(saveBtn);
    expect(update).toHaveBeenCalledWith({ display_name: 'Айбек' });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
    expect(name()).toBe('Айбек');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Имя сохранено'));
    const keys = inv.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0]);
    expect(keys).toEqual(expect.arrayContaining(['me', 'group_students', 'group_page', 'group-members']));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ошибка сохранения — имя откатывается, тост с ошибкой', async () => {
    select.mockResolvedValue({ data: null, error: { message: 'x' } });
    const { name, input, saveBtn } = setup();
    fireEvent.change(input, { target: { value: 'Айбек' } });
    fireEvent.click(saveBtn);
    expect(name()).toBe('Айбек');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Не удалось сохранить'));
    expect(name()).toBe('Ученик');
  });

  it('0 строк (RLS не дала) — тоже откат', async () => {
    select.mockResolvedValue({ data: [], error: null });
    const { name, input, saveBtn } = setup();
    fireEvent.change(input, { target: { value: 'Айбек' } });
    fireEvent.click(saveBtn);
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Не удалось сохранить'));
    expect(name()).toBe('Ученик');
  });

  it('пустое после trim и длиннее 64 символов — «Сохранить» недоступна; 64 символа и эмодзи — можно', async () => {
    select.mockResolvedValue({ data: [{ id: 'u1' }], error: null });
    const { input, saveBtn } = setup();
    fireEvent.change(input, { target: { value: '   ' } });
    expect(saveBtn).toBeDisabled();
    fireEvent.change(input, { target: { value: 'а'.repeat(65) } });
    expect(saveBtn).toBeDisabled();
    fireEvent.change(input, { target: { value: 'а'.repeat(64) } });
    expect(saveBtn).toBeEnabled();
    fireEvent.change(input, { target: { value: '😀'.repeat(64) } });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);
    expect(update).toHaveBeenCalledWith({ display_name: '😀'.repeat(64) });
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Имя сохранено'));
  });

  it('пустое имя не отправляется', () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: '  ' } });
    fireEvent.submit(input.closest('form')!);
    expect(update).not.toHaveBeenCalled();
  });
});
