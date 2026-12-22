import { useState } from 'react';
import { DotsIcon } from './icons';
import { IconButton } from './IconButton';
import { Sheet } from './Sheet';
import { useT } from '../../lib/i18n';

export type MenuAction = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean };

/**
 * «⋯» со шторкой действий (решение 2026-12-22): редкие и опасные действия строки (роль участника, отвязать
 * Telegram-группу) — не большими кнопками в каждой строке, а в шторке. Опасное — красным, подтверждение делает экран.
 */
export function ActionMenu({ label, title, actions, testid }: { label: string; title?: string; actions: MenuAction[]; testid?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (actions.length === 0) return null;
  return (
    <>
      <IconButton label={label} onClick={() => setOpen(true)} testid={testid}>
        <DotsIcon />
      </IconButton>
      <Sheet open={open} onClose={() => setOpen(false)}>
        {title && <div className="mb-3 truncate text-lg font-black">{title}</div>}
        <div className="grid gap-2">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onSelect();
              }}
              className={`min-h-12 rounded-2xl border border-line px-4 text-left text-[16px] font-extrabold disabled:opacity-50 ${a.danger ? 'bg-err/10 text-err' : 'bg-surface2 text-text'}`}
            >
              {a.label}
            </button>
          ))}
          <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-2xl px-4 font-bold text-muted">
            {t.common.cancel}
          </button>
        </div>
      </Sheet>
    </>
  );
}
