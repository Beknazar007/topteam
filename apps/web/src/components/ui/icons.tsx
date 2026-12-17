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
