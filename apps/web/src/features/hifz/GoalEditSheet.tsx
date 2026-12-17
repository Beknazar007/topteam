import { useMemo, useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { MushafStatus } from '../../components/mushaf/MushafStatus';
import { useDeleteGoal, useSaveGoal } from '../../lib/api/goals';
import { fmt, useT, type Dict } from '../../lib/i18n';
import { addDays, dateKey, type Lessons } from '../../lib/hifz-week';
import { defaultDue, goalLabel, plural, validateGoal, type Goal, type GoalError } from '../../lib/goals';
import { useMushaf, type Mushaf } from '../../lib/mushaf';
import { errorText } from '../../lib/supabase';
import { toast } from '../../lib/toast';

/** Текст ошибки проверки AC-51: «В суре Аль-Мульк 30 аятов», «Начальный аят больше конечного» … */
function goalErrorText(e: GoalError, t: Dict, M: Mushaf, surah: number | null): string {
  if (e.code === 'invalid_ayah') {
    const name = surah ? (M.surahs[surah - 1]?.[1] ?? '') : '';
    return fmt(t.hifz.ayahErr, { name, n: e.n, w: plural(e.n, t.hifz.ayahWords) });
  }
  return t.err[e.code];
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));
const norm = (s: string) => s.toLowerCase().replace(/[-‐\s'ʼ`]/g, '');

/**
 * Шторка «Новая цель» / «Изменить цель» (AC-50, AC-51, AC-56, AC-58): сура (114, поиск по названию и номеру),
 * «Аят с», «Аят по», «Срок» (сегодня…+60 дней, по умолчанию ближайший урок), «Повторений» (необязательно, 1–200).
 * userId — ученик, которому устаз задаёт фрагмент (null — себе). Удаление — с подтверждением «Удалить цель …?».
 */
export function GoalEditSheet({
  onClose,
  userId,
  goal,
  lessons,
  onDeleted,
}: {
  onClose: () => void;
  userId: string | null;
  goal?: Goal;
  lessons: Lessons;
  onDeleted?: () => void;
}) {
  const t = useT();
  const { mushaf, error: mErr, retry } = useMushaf();
  const save = useSaveGoal();
  const del = useDeleteGoal();
  const today = dateKey(Date.now());
  const [surah, setSurah] = useState<number | null>(goal?.surah ?? null);
  const [picking, setPicking] = useState(!goal);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState(goal ? String(goal.ayah_from) : '');
  const [to, setTo] = useState(goal ? String(goal.ayah_to) : '');
  const [due, setDue] = useState(goal?.due_date ?? defaultDue(lessons, Date.now()));
  const [reps, setReps] = useState(goal?.reps_target ? String(goal.reps_target) : '');
  const [err, setErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const busy = save.isPending || del.isPending;

  const list = useMemo(() => {
    if (!mushaf) return [];
    const k = norm(q);
    return mushaf.surahs
      .map((s, i) => ({ n: i + 1, name: s[1], ar: s[0], ayahs: s[3] }))
      .filter((s) => !k || String(s.n) === k || norm(s.name).includes(k) || s.ar.includes(q.trim()));
  }, [mushaf, q]);

  const submit = () => {
    if (!mushaf) return;
    const v = { surah, from: num(from), to: num(to), due, reps: num(reps) };
    const e = validateGoal(v, (s) => mushaf.surahs[s - 1]?.[3], today, goal?.due_date);
    if (e) {
      setErr(goalErrorText(e, t, mushaf, surah));
      return;
    }
    setErr(null);
    save.mutate(
      { id: goal?.id ?? null, userId, surah: v.surah!, from: v.from!, to: v.to!, due: v.due, reps: v.reps },
      {
        onSuccess: () => {
          toast(t.hifz.saved);
          onClose();
        },
        onError: (x) => {
          const d = (x as { details?: string }).details;
          setErr((x as Error).message?.includes('invalid_ayah') && d ? goalErrorText({ code: 'invalid_ayah', n: Number(d) }, t, mushaf, surah) : errorText(x, t));
        },
      },
    );
  };

  const field = 'h-12 w-full min-w-0 rounded-2xl border border-line bg-surface2 px-3 text-base text-text placeholder:text-dim';
  const lbl = 'mb-1 block text-sm font-semibold text-muted';
  const cur = surah && mushaf ? mushaf.surahs[surah - 1] : null;

  return (
    <Sheet open onClose={onClose}>
      <div className="grid gap-3.5" data-testid="goal-edit">
        <div className="text-lg font-black">{goal ? t.hifz.editGoal : userId ? t.hifz.setGoal : t.hifz.newGoal}</div>
        {!mushaf ? (
          <MushafStatus error={mErr} retry={retry} />
        ) : (
          <>
            <div>
              <span className={lbl}>{t.hifz.surah}</span>
              {cur && !picking ? (
                <button type="button" onClick={() => setPicking(true)} className={`${field} flex items-center justify-between text-left font-bold`} data-testid="surah-current">
                  <span className="num truncate">
                    {surah}. {cur[1]}
                  </span>
                  <span className="num flex-none text-sm font-semibold text-muted">
                    {cur[3]} {plural(cur[3], t.hifz.ayahWords)}
                  </span>
                </button>
              ) : (
                <>
                  <input
                    className={field}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t.hifz.surahSearch}
                    aria-label={t.hifz.surahSearch}
                    data-testid="surah-search"
                  />
                  <ul className="mt-2 max-h-[34dvh] overflow-y-auto overscroll-contain rounded-2xl border border-line" data-testid="surah-list">
                    {list.map((s) => (
                      <li key={s.n}>
                        <button
                          type="button"
                          onClick={() => {
                            setSurah(s.n);
                            setPicking(false);
                            setQ('');
                            setErr(null);
                          }}
                          className={`flex min-h-12 w-full items-center gap-3 border-b border-line px-3 text-left last:border-0 ${s.n === surah ? 'bg-gold/10' : ''}`}
                        >
                          <span className="num w-8 flex-none text-sm text-muted">{s.n}</span>
                          <span className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                          <span className="font-hafs flex-none text-lg text-dim" dir="rtl">
                            {s.ar}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label>
                <span className={lbl}>{t.hifz.from}</span>
                <input className={`${field} num`} type="number" inputMode="numeric" min={1} value={from} onChange={(e) => setFrom(e.target.value)} data-testid="goal-from" />
              </label>
              <label>
                <span className={lbl}>{t.hifz.to}</span>
                <input className={`${field} num`} type="number" inputMode="numeric" min={1} value={to} onChange={(e) => setTo(e.target.value)} data-testid="goal-to" />
              </label>
            </div>
            <label>
              <span className={lbl}>{t.hifz.dueLabel}</span>
              <input className={`${field} num`} type="date" min={today} max={addDays(today, 60)} value={due} onChange={(e) => setDue(e.target.value)} data-testid="goal-due" />
              <span className="mt-1 block text-xs text-dim">{t.hifz.dueHint}</span>
            </label>
            <label>
              <span className={lbl}>{t.hifz.repsLabel}</span>
              <input className={`${field} num`} type="number" inputMode="numeric" min={1} max={200} value={reps} placeholder={t.hifz.repsHint} onChange={(e) => setReps(e.target.value)} data-testid="goal-reps" />
            </label>
            {err && (
              <p role="alert" className="rounded-2xl border border-err/30 bg-err/10 px-3 py-2.5 text-sm font-semibold text-err" data-testid="goal-error">
                {err}
              </p>
            )}
            <Button disabled={busy} onClick={submit} data-testid="goal-save">
              {t.hifz.save}
            </Button>
            {goal &&
              (confirm ? (
                <div className="rounded-2xl border border-err/30 bg-err/10 p-3" data-testid="goal-del-confirm">
                  <b className="block">{fmt(t.hifz.delQ, { name: goalLabel(goal) })}</b>
                  <p className="mt-1 text-sm text-muted">{t.hifz.delHint}</p>
                  <div className="mt-3 flex gap-2">
                    <button type="button" className="min-h-12 flex-1 rounded-2xl border border-line bg-surface px-3 font-bold" onClick={() => setConfirm(false)}>
                      {t.common.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="min-h-12 flex-1 rounded-2xl bg-err/15 px-3 font-extrabold text-err disabled:opacity-50"
                      onClick={() => del.mutate(goal.id, { onSuccess: () => (onClose(), onDeleted?.()), onError: (x) => toast(errorText(x, t)) })}
                      data-testid="goal-del-yes"
                    >
                      {t.hifz.delYes}
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="min-h-12 rounded-2xl border border-err/40 bg-err/10 px-3 font-extrabold text-err" onClick={() => setConfirm(true)} data-testid="goal-del">
                  {t.hifz.del}
                </button>
              ))}
          </>
        )}
      </div>
    </Sheet>
  );
}
