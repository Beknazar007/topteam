// Часы стенда (hub #18). Части недели считаются от уроков (A — с воскресенья до четверга, B — с четверга до воскресенья),
// поэтому без общих часов тесты вели себя по-разному в зависимости от дня и часа прогона.
// Стенд живёт в одном моменте: по умолчанию — вторник 12:00 по Бишкеку текущей недели (часть A, до урока ещё 2 дня),
// или E2E_NOW=<ISO> (например, E2E_NOW=2026-12-26T20:00:00+06:00 — суббота, часть B), чтобы проверить другую часть.
// Время идёт дальше как обычно — сдвигается только «сейчас». PGlite берёт время из Date процесса, поэтому один сдвиг
// действует и на now() в БД, и на тесты; браузеру тот же сдвиг ставит fixtures/app.ts (shiftDateScript).

const BISHKEK = 6 * 3600e3;
const DAY = 86400e3;

/** Вторник 12:00 по Бишкеку той недели, в которой лежит момент t (последний вторник не позже t). */
function tuesdayNoon(t: number): number {
  const local = t + BISHKEK;
  const midnight = local - (local % DAY);
  const dow = new Date(midnight).getUTCDay(); // 0 — воскресенье
  return midnight - ((dow - 2 + 7) % 7) * DAY + 12 * 3600e3 - BISHKEK;
}

// Сдвиг считается один раз — в главном процессе Playwright — и через env достаётся воркерам, чтобы у сида
// (global-setup) и у тестов было одно и то же «сейчас».
if (!process.env.E2E_OFFSET) {
  const real = Date.now();
  const target = process.env.E2E_NOW ? Date.parse(process.env.E2E_NOW) : tuesdayNoon(real);
  if (Number.isNaN(target)) throw new Error(`E2E_NOW: не дата — ${process.env.E2E_NOW}`);
  process.env.E2E_OFFSET = String(target - real);
}
export const OFFSET = Number(process.env.E2E_OFFSET);

/** Сдвигает Date.now() и new Date() на offset мс; таймеры и длительности не трогает. Работает и в Node, и в браузере. */
export function shiftDate(offset: number) {
  const g = globalThis as unknown as { Date: DateConstructor; __kzShift?: boolean };
  if (g.__kzShift || !offset) return;
  g.__kzShift = true;
  const Real = g.Date;
  const realNow = Real.now.bind(Real);
  Real.now = () => realNow() + offset;
  // Proxy, а не подкласс: instanceof Date и Date.prototype остаются прежними для всех библиотек
  g.Date = new Proxy(Real, {
    construct: (t, a: unknown[], nt) => (a.length ? Reflect.construct(t, a, nt) : Reflect.construct(t, [realNow() + offset], nt)),
    apply: () => new Real(realNow() + offset).toString(),
  });
}

/** Тот же сдвиг для страницы: вставляется init-скриптом до кода приложения. */
export const shiftDateScript = `(${shiftDate.toString()})(${OFFSET});`;

shiftDate(OFFSET);
