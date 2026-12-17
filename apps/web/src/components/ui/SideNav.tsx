import { NavLink } from 'react-router-dom';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { navItems } from './nav';
import { Badge } from './Badge';
import { useOpenMarksCount } from '../../lib/api/marks';

const item = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 rounded-2xl px-4 py-3 font-bold transition-colors ${
    isActive ? 'bg-surface2 text-gold' : 'text-muted hover:bg-surface hover:text-text'
  }`;

/** Боковое меню для планшетов и компьютеров (≥ md), те же вкладки, что внизу на телефоне. */
export function SideNav() {
  const me = useMe();
  const t = useT();
  const openErrors = useOpenMarksCount();
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-line bg-bg px-4 py-6 md:flex">
      <div className="mb-8 px-4 text-[22px] font-black tracking-tight">
        Kazyk <span className="text-gold">· Хифз</span>
      </div>
      <nav className="grid gap-1">
        {navItems(me.data?.role, t, openErrors).map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end} className={item}>
            {i.icon} <span className="flex-1">{i.label}</span>
            {Boolean(i.badge) && <Badge n={i.badge!} />}
          </NavLink>
        ))}
      </nav>
      {me.data?.group && <div className="mt-auto px-4 text-sm text-muted">{me.data.group.name}</div>}
    </aside>
  );
}
