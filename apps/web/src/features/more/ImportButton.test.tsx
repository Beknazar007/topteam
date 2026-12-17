// «Загрузить данные из старого приложения» (AC-38): неверный файл не уходит на сервер; успех — тост с числами.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.fn();
vi.mock('../../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) }, errorText: () => 'Ошибка' }));
const toast = vi.fn();
vi.mock('../../lib/toast', () => ({ toast: (...a: unknown[]) => toast(...a) }));
vi.mock('../../lib/me', () => ({ useMe: () => ({ data: { profile: { lang: 'ru' } } }) }));

import { ImportButton } from './ImportButton';
import { loadPrefs } from '../../lib/prefs';

function pick(text: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ImportButton />
    </QueryClientProvider>,
  );
  const input = screen.getByTestId('import-file') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File([text], 'hifz-backup-2026-03-01.json', { type: 'application/json' })] } });
}

describe('ImportButton', () => {
  beforeEach(() => {
    rpc.mockReset();
    toast.mockReset();
    localStorage.clear();
  });

  it('неверный файл — «Неверный файл», на сервер ничего не уходит', async () => {
    pick('{"events": 1}');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Неверный файл'));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('успех — import_legacy с events/marks/pw, тост «Данные загружены: n прочтений, m ошибок», настройки устройства', async () => {
    rpc.mockResolvedValue({ data: { readings: 12, marks: 3, weeks: 2 }, error: null });
    pick(JSON.stringify({ events: [{ t: 1, g: 'A', w: '2026-03-01' }], marks: {}, pw: {}, reps: 30, sound: true }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Данные загружены: 12 прочтений, 3 ошибок', 4000));
    expect(rpc).toHaveBeenCalledWith('import_legacy', { p_data: { events: [{ t: 1, g: 'A', w: '2026-03-01' }], marks: {}, pw: {} } });
    expect(loadPrefs().sound).toBe(true);
  });

  it('ошибка сервера — текст ошибки', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'invalid_file' } });
    pick('{"events": [], "marks": {}}');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Ошибка'));
  });
});
