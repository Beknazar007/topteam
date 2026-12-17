// Ленивые чанки (App.tsx) после выката: вкладка со старой сборкой просит файл, которого на Cloudflare Pages уже нет,
// и вместо экрана был бы белый лист. Vite сообщает об этом событием vite:preloadError — перезагружаем страницу,
// чтобы получить новую сборку. Один раз за минуту: если чанк битый и в новой сборке, не уходим в бесконечный цикл.
const KEY = 'kz.chunkReloadAt';

export function shouldReload(now: number, last: string | null): boolean {
  const t = Number(last);
  return !Number.isFinite(t) || now - t > 60_000;
}

export function installChunkReload(win: Window = window) {
  win.addEventListener('vite:preloadError', (e) => {
    let last: string | null = null;
    try {
      last = win.sessionStorage.getItem(KEY);
    } catch {
      /* приватный режим */
    }
    if (!shouldReload(Date.now(), last)) return;
    e.preventDefault(); // не бросать ошибку импорта — страница всё равно перезагрузится
    try {
      win.sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* приватный режим */
    }
    win.location.reload();
  });
}
