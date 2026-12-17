import { fmt, type Dict } from '../../lib/i18n';
import { wrapPage } from '../../lib/mushaf';
import { toast } from '../../lib/toast';

/** Тост после назначения (AC-13): «Назначено: A — a · B — b». */
export function assignedToast(t: Dict, a: number) {
  toast(fmt(t.card.assigned, { a, b: wrapPage(a + 1) }));
}
