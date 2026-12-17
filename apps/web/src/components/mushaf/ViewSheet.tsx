import { Sheet } from '../ui/Sheet';
import { Segmented } from '../ui/Segmented';
import { useT } from '../../lib/i18n';
import { FLOW_FS_MAX, FLOW_FS_MIN, savePrefs, usePrefs } from '../../lib/prefs';

/** «Вид и размер шрифта» (viewSheet в reference): «Как в мусхафе» / «Крупный текст», A− / A+ для крупного текста. */
export function ViewSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT();
  const p = usePrefs();
  const flow = p.view === 'flow';
  const step = (d: number) => flow && savePrefs({ flowFs: Math.max(FLOW_FS_MIN, Math.min(FLOW_FS_MAX, p.flowFs + d)) });
  return (
    <Sheet open={open} onClose={onClose}>
      <h2 className="mb-4 text-[22px] font-black">{t.view.title}</h2>
      <Segmented
        value={p.view}
        onChange={(v) => savePrefs({ view: v })}
        options={[
          { value: 'frame', label: t.view.lines },
          { value: 'flow', label: t.view.flow },
        ]}
      />
      <div className={`mt-5 flex items-center gap-3 ${flow ? '' : 'opacity-40'}`}>
        <span className="flex-1 font-semibold">{t.view.fsize}</span>
        <button type="button" disabled={!flow} onClick={() => step(-2)} className="h-12 w-12 rounded-2xl border border-line bg-surface2 text-lg font-bold">
          A−
        </button>
        <b className="num w-11 text-center text-lg">{p.flowFs}</b>
        <button type="button" disabled={!flow} onClick={() => step(2)} className="h-12 w-12 rounded-2xl border border-line bg-surface2 text-lg font-bold">
          A+
        </button>
      </div>
    </Sheet>
  );
}
