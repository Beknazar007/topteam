import type { ReactNode } from 'react';
import type { Dict } from '../../lib/i18n';
import { isStaff, type Role } from '../../lib/me';
import { ErrorsIcon, GroupIcon, HifzIcon, MoreIcon, MushafIcon, ReadIcon, StudentsIcon } from './icons';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  /** Число на значке вкладки (открытые ошибки, AC-33); 0 — значка нет. */
  badge?: number;
}

/**
 * Вкладки по роли (AC-6): у устаза и владельца — «Ученики, Мусхаф, Группа, Ещё»;
 * у ученика — «Чтение, Заучивание, Мусхаф, Ошибки, Ещё» («Неделя» — кнопкой с «Чтения»).
 */
export function navItems(role: Role | null | undefined, t: Dict, openErrors = 0): NavItem[] {
  if (isStaff(role)) {
    return [
      { to: '/students', label: t.tabs.students, icon: <StudentsIcon /> },
      { to: '/mushaf', label: t.tabs.mushaf, icon: <MushafIcon /> },
      { to: '/group', label: t.tabs.group, icon: <GroupIcon /> },
      { to: '/more', label: t.tabs.more, icon: <MoreIcon /> },
    ];
  }
  return [
    { to: '/', label: t.tabs.reading, icon: <ReadIcon />, end: true },
    { to: '/hifz', label: t.tabs.hifz, icon: <HifzIcon /> },
    { to: '/mushaf', label: t.tabs.mushaf, icon: <MushafIcon /> },
    { to: '/errors', label: t.tabs.errors, icon: <ErrorsIcon />, badge: openErrors },
    { to: '/more', label: t.tabs.more, icon: <MoreIcon /> },
  ];
}
