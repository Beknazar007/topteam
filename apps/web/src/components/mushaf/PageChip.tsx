import { fmt, useT } from '../../lib/i18n';
import { juzOf, pageTitle, type Mushaf } from '../../lib/mushaf';

/**
 * Компактная шапка листа: «Стр. 582 · Джуз 30 · Ан-Наба» одной тонкой строкой. Заменила строку «ДЖУЗ … СУРА» внутри
 * листа — та занимала место и в полноэкранном Telegram уезжала под кнопки «Закрыть» / «⋯».
 *
 * Вне полноэкранного Telegram — строка над листом. В html.tg-fullscreen (lib/telegram.ts) чип переезжает в верхнюю
 * полосу между кнопками Telegram (styles/index.css, .page-chip), а под ним — заливка зоны --safe-top цветом фона:
 * прокрученный лист больше не просвечивает под статус-баром и кнопками Telegram.
 *
 * inline=false — на экранах, где над листом уже есть липкая панель «Стр. p / 604» (Мусхаф): там чип только
 * в полноэкранном режиме, чтобы не дублировать строку.
 *
 * onClick — чип становится кнопкой; action — что она делает (для озвучки), по умолчанию «Выбрать страницу, джуз или суру».
 * На «Чтении» и фрагменте чип раньше был простой надписью и не реагировал на нажатие (reading-compact) — там он
 * открывает «Мусхаф» на этой странице.
 */
export function PageChip({
  mushaf,
  page,
  onClick,
  action,
  inline = true,
}: {
  mushaf: Mushaf;
  page: number;
  onClick?: () => void;
  action?: string;
  inline?: boolean;
}) {
  const t = useT();
  const text = fmt(t.mushaf.chip, { p: page, j: juzOf(page), s: pageTitle(mushaf, page) });
  const pill = 'num inline-flex h-7 max-w-full items-center rounded-full border border-line bg-surface px-2.5 text-[11.5px] font-semibold leading-none text-muted';
  return (
    <>
      <div className="page-chip-mask" aria-hidden />
      <div className={`page-chip${inline ? '' : ' page-chip-fs'}`} data-testid="page-chip">
        {onClick ? (
          <button type="button" onClick={onClick} aria-label={`${text}. ${action ?? t.mushaf.pick}`} className={`${pill} active:scale-95 active:bg-surface2`}>
            <span className="truncate">{text}</span>
          </button>
        ) : (
          <span className={pill}>
            <span className="truncate">{text}</span>
          </span>
        )}
      </div>
    </>
  );
}
