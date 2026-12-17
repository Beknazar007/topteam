import { vi } from 'vitest';
import { installChunkReload, shouldReload } from './chunk-reload';

describe('перезагрузка при устаревшем чанке (ревью этапа 6, м6)', () => {
  it('перезагружает не чаще раза в минуту', () => {
    expect(shouldReload(100_000, null)).toBe(true);
    expect(shouldReload(100_000, '90000')).toBe(false);
    expect(shouldReload(200_000, '90000')).toBe(true);
  });
  it('vite:preloadError → reload один раз', () => {
    sessionStorage.clear();
    const reload = vi.fn();
    const win = Object.assign(new EventTarget(), { sessionStorage, location: { reload } }) as unknown as Window;
    installChunkReload(win);
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    win.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
