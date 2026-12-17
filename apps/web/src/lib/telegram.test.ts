// Полноэкранный запуск Mini App (setupMiniApp): поддельный WebApp разных версий и платформ, события окна.
import { openTgLink, setupMiniApp, type WebApp } from './telegram';

type Fake = WebApp & { emit(e: string): void; calls: string[] };
const cmp = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 2; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

function fake(version: string, platform: string, over: Partial<WebApp> = {}): Fake {
  const handlers: Record<string, (() => void)[]> = {};
  const calls: string[] = [];
  const wa: Fake = {
    initData: 'x',
    initDataUnsafe: {},
    platform,
    version,
    calls,
    ready: () => calls.push('ready'),
    expand: () => calls.push('expand'),
    isVersionAtLeast: (v) => cmp(version, v) >= 0,
    disableVerticalSwipes: () => calls.push('disableVerticalSwipes'),
    requestFullscreen: () => {
      calls.push('requestFullscreen');
      wa.isFullscreen = true;
      wa.safeAreaInset = { top: 47, bottom: 34, left: 0, right: 0 };
      wa.contentSafeAreaInset = { top: 46, bottom: 0, left: 0, right: 0 };
      wa.emit('fullscreenChanged');
    },
    onEvent: (e, cb) => {
      (handlers[e] ??= []).push(cb as () => void);
    },
    emit: (e) => (handlers[e] ?? []).forEach((f) => f()),
    viewportHeight: 700,
    viewportStableHeight: 690,
    ...over,
  };
  return wa;
}

const css = (root: HTMLElement, v: string) => root.style.getPropertyValue(v);
let root: HTMLElement;
beforeEach(() => {
  root = document.createElement('html');
});

describe('setupMiniApp: на весь экран в Telegram', () => {
  it('8.0 на iOS: ready, expand, без свайпа вниз, полноэкранный режим и безопасные зоны', () => {
    const wa = fake('8.0', 'ios');
    setupMiniApp(wa, root);
    expect(wa.calls).toEqual(['ready', 'expand', 'disableVerticalSwipes', 'requestFullscreen']);
    expect(root.classList.contains('tg-app')).toBe(true);
    expect(root.classList.contains('tg-fullscreen')).toBe(true);
    expect(css(root, '--tg-safe-area-inset-top')).toBe('47px');
    expect(css(root, '--tg-content-safe-area-inset-top')).toBe('46px');
    expect(css(root, '--tg-safe-area-inset-bottom')).toBe('34px');
    expect(css(root, '--tg-viewport-stable-height')).toBe('690px');
  });

  it('8.0 на Android — тоже полноэкранный', () => {
    const wa = fake('8.0', 'android');
    setupMiniApp(wa, root);
    expect(wa.calls).toContain('requestFullscreen');
  });

  it('8.0 на tdesktop — без полноэкранного режима, но с отступами и ready/expand', () => {
    const wa = fake('8.0', 'tdesktop', { safeAreaInset: { top: 0, bottom: 0, left: 0, right: 0 } });
    setupMiniApp(wa, root);
    expect(wa.calls).toEqual(['ready', 'expand', 'disableVerticalSwipes']);
    expect(root.classList.contains('tg-fullscreen')).toBe(false);
    expect(css(root, '--tg-safe-area-inset-top')).toBe('0px');
  });

  it('7.0 на iOS: только ready и expand — нет fullscreen и disableVerticalSwipes', () => {
    const wa = fake('7.0', 'ios');
    setupMiniApp(wa, root);
    expect(wa.calls).toEqual(['ready', 'expand']);
    expect(root.classList.contains('tg-app')).toBe(true);
    expect(css(root, '--tg-safe-area-inset-top')).toBe('');
  });

  it('7.7: disableVerticalSwipes есть, fullscreen — нет', () => {
    const wa = fake('7.7', 'android');
    setupMiniApp(wa, root);
    expect(wa.calls).toEqual(['ready', 'expand', 'disableVerticalSwipes']);
  });

  it('выход из fullscreen и смена окна — отступы и высота пересчитываются', () => {
    const wa = fake('8.0', 'ios');
    setupMiniApp(wa, root);
    wa.isFullscreen = false;
    wa.safeAreaInset = { top: 0, bottom: 34, left: 0, right: 0 };
    wa.contentSafeAreaInset = { top: 0, bottom: 0, left: 0, right: 0 };
    wa.emit('fullscreenChanged');
    expect(root.classList.contains('tg-fullscreen')).toBe(false);
    expect(css(root, '--tg-content-safe-area-inset-top')).toBe('0px');
    wa.viewportStableHeight = 512;
    wa.emit('viewportChanged');
    expect(css(root, '--tg-viewport-stable-height')).toBe('512px');
  });

  it('fullscreenFailed или исключение клиента — тихо остаёмся развёрнутыми', () => {
    const wa = fake('8.0', 'ios', {
      requestFullscreen: () => {
        throw new Error('UNSUPPORTED');
      },
    });
    expect(() => setupMiniApp(wa, root)).not.toThrow();
    wa.emit('fullscreenFailed');
    expect(wa.calls).toEqual(['ready', 'expand', 'disableVerticalSwipes']);
    expect(root.classList.contains('tg-fullscreen')).toBe(false);
  });

  it('очень старый клиент без isVersionAtLeast и onEvent — не падает', () => {
    const wa = fake('6.0', 'ios', { isVersionAtLeast: undefined, onEvent: undefined });
    expect(() => setupMiniApp(wa, root)).not.toThrow();
    expect(wa.calls).toEqual(['ready', 'expand']);
  });
});

describe('openTgLink (chat-report: «Привязать Telegram-группу»)', () => {
  const url = 'https://t.me/TopTeam07Bot?startgroup=link_AB2CD3EF';
  afterEach(() => vi.restoreAllMocks());

  it('внутри Mini App — openTelegramLink', () => {
    const open = vi.spyOn(window, 'open');
    const wa = { openTelegramLink: vi.fn() } as unknown as WebApp;
    openTgLink(url, wa);
    expect(wa.openTelegramLink).toHaveBeenCalledWith(url);
    expect(open).not.toHaveBeenCalled();
  });

  it('в браузере — новая вкладка', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    openTgLink(url, null);
    expect(open).toHaveBeenCalledWith(url, '_blank');
  });

  it('старый клиент без openTelegramLink — как в браузере', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    openTgLink(url, {} as WebApp);
    expect(open).toHaveBeenCalledWith(url, '_blank');
  });
});
