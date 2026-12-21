import { useT } from '../../lib/i18n';
import { savePrefs, usePrefs } from '../../lib/prefs';

/**
 * Кнопка порядка «Прогресса группы» (progress-catchup AC-2): одна подписанная кнопка вместо ряда «Больше / Меньше
 * всех» — показывает текущий порядок, нажатие переключает на другой. Хранение и порядок по умолчанию («Меньше всех») —
 * prefs.progressOrder, как раньше (student-progress AC-2a…AC-2c).
 */
export function OrderButton() {
  const t = useT();
  const { progressOrder } = usePrefs();
  const least = progressOrder === 'least';
  return (
    <button
      type="button"
      onClick={() => savePrefs({ progressOrder: least ? 'most' : 'least' })}
      aria-label={least ? t.progress.orderAriaLeast : t.progress.orderAriaMost}
      className="h-11 flex-none whitespace-nowrap rounded-2xl border border-line bg-surface px-3 text-[14px] font-extrabold text-text active:scale-[0.98]"
      data-testid="progress-order"
      data-order={progressOrder}
    >
      {least ? t.progress.orderLeast : t.progress.orderMost}
    </button>
  );
}
