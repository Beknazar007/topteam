const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className: 'h-6 w-6',
  'aria-hidden': true,
};

/** «Чтение»: раскрытая книга с закладкой */
export const ReadIcon = () => (
  <svg {...base}>
    <path d="M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1z" />
    <path d="M12 6.5v13" />
  </svg>
);
/** «Заучивание»: росток */
export const HifzIcon = () => (
  <svg {...base}>
    <path d="M12 21v-9" />
    <path d="M12 12c0-4 3-7 8-7 0 5-3 7-8 7z" />
    <path d="M12 14c0-3-2-5-7-5 0 4 2 5 7 5z" />
  </svg>
);
/** «Мусхаф»: книга в переплёте */
export const MushafIcon = () => (
  <svg {...base}>
    <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" />
    <path d="M5 17a3 3 0 0 1 3-3h11" />
    <path d="M10 8h5" />
  </svg>
);
/** «Прогресс»: столбики — кто сколько прочитал */
export const ProgressIcon = () => (
  <svg {...base}>
    <path d="M4 20h16" />
    <path d="M6.5 20v-6h3v6M10.5 20V8h3v12M14.5 20v-9h3v9" />
  </svg>
);
/** «Ошибки»: карандаш */
export const ErrorsIcon = () => (
  <svg {...base}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);
/** «Ещё» */
export const MoreIcon = () => (
  <svg {...base}>
    <circle cx="5" cy="12" r="1.4" />
    <circle cx="12" cy="12" r="1.4" />
    <circle cx="19" cy="12" r="1.4" />
  </svg>
);
/** «Я» (профиль, решение 2026-12-22: вкладка «Ещё» стала «Я») */
export const MeIcon = () => (
  <svg {...base}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
  </svg>
);
/** «Ученики» */
export const StudentsIcon = () => (
  <svg {...base}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5" />
    <path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .7 3.5 2.4 3.5 5.2" />
  </svg>
);
/** «Группа»: дом-медресе */
export const GroupIcon = () => (
  <svg {...base}>
    <path d="M3 10.5 12 4l9 6.5" />
    <path d="M5 9.5V20h14V9.5" />
    <path d="M10 20v-5h4v5" />
  </svg>
);

// ===== Иконки действий (решение 2026-12-22: действия экрана — иконки 44px вместо больших кнопок) =====
const sm = { ...base, className: 'h-5 w-5', strokeWidth: 2 };
/** Изменить */
export const EditIcon = () => (
  <svg {...sm}>
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);
/** План (календарь) */
export const CalendarIcon = () => (
  <svg {...sm}>
    <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
/** Добавить */
export const PlusIcon = () => (
  <svg {...sm} strokeWidth={2.4}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
/** Ещё действия */
export const DotsIcon = () => (
  <svg {...sm} fill="currentColor" stroke="none">
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" />
  </svg>
);
/** Скопировать */
export const CopyIcon = () => (
  <svg {...sm}>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" />
  </svg>
);
/** Поделиться */
export const ShareIcon = () => (
  <svg {...sm}>
    <path d="M12 15V3M7.5 7.5L12 3l4.5 4.5" />
    <path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
  </svg>
);
/** QR-код */
export const QrIcon = () => (
  <svg {...sm}>
    <rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1" />
    <rect x="14" y="3.5" width="6.5" height="6.5" rx="1" />
    <rect x="3.5" y="14" width="6.5" height="6.5" rx="1" />
    <path d="M14 14h3v3M20.5 14v.01M14 20.5h.01M17 20.5h3.5V17" />
  </svg>
);
/** Мой прогресс (линия вверх) */
export const TrendIcon = () => (
  <svg {...sm}>
    <path d="M3.5 17l5.5-5.5 4 4 7.5-8" />
    <path d="M15 7.5h5.5V13" />
  </svg>
);
/** Прогресс группы (столбики) — как вкладка «Прогресс», но меньше */
export const BarsIcon = () => (
  <svg {...sm}>
    <path d="M4 20h16M7 16v-5M12 16V7M17 16v-8" />
  </svg>
);
/** Порядок списка */
export const SortIcon = () => (
  <svg {...sm}>
    <path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5" />
  </svg>
);
/** Ошибки (флажок) */
export const FlagIcon = () => (
  <svg {...sm}>
    <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
  </svg>
);
/** Цель (мишень) */
export const TargetIcon = () => (
  <svg {...sm}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3.5" />
  </svg>
);
/** Удалить */
export const TrashIcon = () => (
  <svg {...sm}>
    <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" />
  </svg>
);
/** Карточка человека */
export const PersonIcon = () => (
  <svg {...sm}>
    <circle cx="12" cy="8" r="3.8" />
    <path d="M4.5 20.5c0-4 3.4-6.3 7.5-6.3s7.5 2.3 7.5 6.3" />
  </svg>
);
