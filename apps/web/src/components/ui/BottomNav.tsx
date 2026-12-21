import { NavLink } from 'react-router-dom';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { navItems } from './nav';
import { Badge } from './Badge';
import { useOpenMarksCount } from '../../lib/api/marks';

const tab = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-[10.5px] font-semibold ${
    isActive ? 'text-gold' : 'text-dim'
  }`;

/** Нижняя навигация телефона: вкладки по роли (AC-6). */
export function BottomNav() {
  const me = useMe();
  const t = useT();
  const openErrors = useOpenMarksCount();
  return (
    <nav className="bottom-nav pb-safe fixed inset-x-0 bottom-0 z-10 transition-transform duration-200 border-t border-line bg-bg/90 backdrop-blur-md md:hidden">
      <div className="mx-auto flex h-[62px] max-w-md items-stretch px-1">
        {navItems(me.data?.role, t, openErrors).map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={tab}>
            <span className="relative">
              {i.icon}
              {Boolean(i.badge) && <Badge n={i.badge!} className="absolute -right-3 -top-1.5" />}
            </span>
            <span className="w-full truncate text-center">{i.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
