import type { ReactNode } from 'react';
import type { ChipKind } from '../../lib/hifz-week';

const KIND: Record<ChipKind, string> = {
  ok: 'border-ok/30 bg-ok/10 text-ok',
  warn: 'border-gold/30 bg-gold/10 text-gold',
  bad: 'border-err/30 bg-err/10 text-err',
  neutral: 'border-line bg-surface2 text-muted',
};

/** Чип статуса (.chip в reference): «по плану», «последний день», «срок прошёл», «✓ Готово». */
export function Chip({ kind = 'neutral', children }: { kind?: ChipKind; children: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[13px] font-semibold ${KIND[kind]}`}>{children}</span>;
}
