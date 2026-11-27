import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Segmented } from '../../components/ui/Segmented';
import { encodeRoundsReps, formatTime } from '../../lib/format';
import { useMe, type Scale } from '../../lib/me';
import { filterCandidates, pairErrorText, usePairCandidates, type PairCandidate } from '../../lib/pair';
import { errorText, supabase } from '../../lib/supabase';
import { FORMAT_LABEL, type LogResponse, type Wod } from '../../lib/wod';

const box =
  'num h-16 w-full rounded-2xl border border-line bg-surface2 text-center text-[30px] font-black outline-none focus:border-accent';

const int = (s: string) => (s.trim() === '' ? NaN : Number(s));

export function ResultForm({ wod, onDone }: { wod: Wod; onDone: (r: LogResponse) => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const [scale, setScale] = useState<Scale>(me.data?.profile.default_scale ?? 'Scaled');
  const [a, setA] = useState(''); // минуты / раунды / повторы / кг
  const [b, setB] = useState(''); // секунды / повторы
  const [capped, setCapped] = useState(false);
  const [capReps, setCapReps] = useState('');
  const [rpe, setRpe] = useState(7);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Парный блок: напарник (null — «Без напарника», нечётное число людей в группе) и экран выбора
  const [partner, setPartner] = useState<PairCandidate | null>(null);
  const [picking, setPicking] = useState(false);
  const candidates = usePairCandidates(wod.id, wod.paired);

  const score = (() => {
    switch (wod.score_type) {
      case 'time': {
        if (capped) return int(capReps);
        const m = int(a || '0');
        const s = int(b || '0');
        return s >= 60 ? NaN : m * 60 + s;
      }
      case 'rounds_reps':
        return encodeRoundsReps(int(a || '0'), int(b || '0'));
      case 'reps':
        return int(a);
      case 'weight':
        return Number(a.replace(',', '.'));
      default:
        return 1;
    }
  })();
  const valid = Number.isFinite(score) && score > 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('log_result', {
      p_wod: wod.id,
      p_scale: scale,
      p_score: score,
      p_capped: capped,
      p_rpe: rpe,
      p_note: note.trim() || null,
      p_partner: wod.paired ? (partner?.user_id ?? null) : null,
    });
    setBusy(false);
    if (e) {
      // Напарника успел записать кто-то другой: показать имя и обновить список (AC-11)
      const pairErr = pairErrorText(e.message, partner?.display_name);
      if (pairErr) void candidates.refetch();
      return setError(pairErr ?? errorText(e));
    }
    // Обновить всё, что зависит от результата
    void qc.invalidateQueries({ queryKey: ['me'] });
    void qc.invalidateQueries({ queryKey: ['wod-results'] });
    void qc.invalidateQueries({ queryKey: ['prs'] });
    void qc.invalidateQueries({ queryKey: ['leaderboard'] });
    void qc.invalidateQueries({ queryKey: ['feed'] });
    void qc.invalidateQueries({ queryKey: ['pair-candidates'] });
    void qc.invalidateQueries({ queryKey: ['athlete'] });
    void qc.invalidateQueries({ queryKey: ['mylog'] });
    if ('vibrate' in navigator) navigator.vibrate?.(30);
    onDone(data as LogResponse);
  };

  const field = (label: string, value: string, set: (v: string) => void, placeholder = '0', decimal = false) => (
    <label className="flex-1">
      <input
        className={box}
        inputMode={decimal ? 'decimal' : 'numeric'}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(decimal ? e.target.value.replace(/[^\d.,]/g, '') : e.target.value.replace(/\D/g, ''))}
      />
      <span className="mt-1 block text-center text-[12px] font-semibold text-muted">{label}</span>
    </label>
  );

  if (picking)
    return (
      <PartnerPicker
        list={candidates.data}
        loading={candidates.isLoading}
        selected={partner?.user_id ?? null}
        onPick={(c) => {
          setPartner(c);
          setError(null);
          setPicking(false);
        }}
        onBack={() => setPicking(false)}
      />
    );

  return (
    <>
      <div className="mb-3">
        <div className="text-[20px] font-black">{wod.title}</div>
        <div className="text-sm text-muted">
          {FORMAT_LABEL[wod.format]}
          {wod.time_cap_sec ? ` · кап ${formatTime(wod.time_cap_sec)}` : ''}
          {wod.paired ? ' · 🤝 В парах' : ''}
        </div>
      </div>

      {wod.paired && (
        <div className="mb-3">
          <div className="mb-1.5 text-sm font-bold">Напарник</div>
          <button
            type="button"
            onClick={() => setPicking(true)}
            className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-line bg-surface2 px-4 py-2 text-left"
          >
            {partner ? (
              <Avatar name={partner.display_name} url={partner.avatar_url} size={32} />
            ) : (
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface text-lg">🤝</span>
            )}
            <span className="min-w-0 flex-1 truncate font-extrabold">{partner ? partner.display_name : 'Без напарника'}</span>
            <span className="shrink-0 text-sm font-bold text-accent">Выбрать</span>
          </button>
          <p className="mt-1 text-[12px] text-muted">Один общий результат на двоих — напарнику вводить ничего не нужно.</p>
        </div>
      )}

      <Segmented
        value={scale}
        onChange={setScale}
        options={[
          { value: 'RX', label: 'RX' },
          { value: 'Scaled', label: 'Scaled' },
          { value: 'Beginner', label: 'Beginner' },
        ]}
      />

      <div className="my-4">
        {wod.score_type === 'time' && !capped && (
          <div className="flex items-start gap-2">
            {field('мин', a, setA)}
            <span className="pt-3 text-3xl font-black text-muted">:</span>
            {field('сек', b, setB, '00')}
          </div>
        )}
        {wod.score_type === 'time' && capped && field('повторов успел сделать', capReps, setCapReps)}
        {wod.score_type === 'rounds_reps' && (
          <div className="flex items-start gap-2">
            {field('раундов', a, setA)}
            <span className="pt-3 text-3xl font-black text-muted">+</span>
            {field('повторов', b, setB)}
          </div>
        )}
        {wod.score_type === 'reps' && field('повторов', a, setA)}
        {wod.score_type === 'weight' && field('кг', a, setA, '0', true)}
        {wod.score_type === 'none' && (
          <div className="card text-center font-bold">✓ Отметь, что выполнил тренировку</div>
        )}
        {wod.score_type === 'time' && wod.time_cap_sec && (
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={capped} onChange={(e) => setCapped(e.target.checked)} className="h-5 w-5 accent-[#ff6b2c]" />
            Не уложился в тайм-кап
          </label>
        )}
      </div>

      <div className="mb-1 flex justify-between text-sm font-bold">
        <span>RPE — насколько тяжело</span>
        <span className="num text-accent">{rpe}</span>
      </div>
      <input
        type="range"
        min={1}
        max={10}
        value={rpe}
        onChange={(e) => setRpe(Number(e.target.value))}
        className="mb-4 w-full accent-[#ff6b2c]"
      />
      <textarea
        className="mb-4 min-h-[60px] w-full rounded-2xl border border-line bg-surface2 px-4 py-3 text-base outline-none focus:border-accent"
        placeholder="Заметка: веса, масштабирование, ощущения…"
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button onClick={save} disabled={!valid || busy}>
        {busy ? 'Сохраняем…' : 'Сохранить'}
      </Button>
      {error && <p className="mt-3 text-center text-sm font-semibold text-accent">{error}</p>}
    </>
  );
}

/** Выбор напарника: участники зала (кроме меня); уже записанные — неактивны (AC-5, AC-6). */
function PartnerPicker({
  list,
  loading,
  selected,
  onPick,
  onBack,
}: {
  list: PairCandidate[] | undefined;
  loading: boolean;
  selected: string | null;
  onPick: (c: PairCandidate | null) => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState('');
  const shown = filterCandidates(list ?? [], query);
  const row = 'flex min-h-[52px] w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2 text-left';

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <button type="button" onClick={onBack} className="text-sm font-bold text-muted">
          ← Назад
        </button>
        <div className="text-[18px] font-black">Напарник</div>
        <span className="w-12" />
      </div>
      <input
        className="mb-3 w-full rounded-2xl border border-line bg-surface2 px-4 py-3 text-base font-semibold outline-none focus:border-accent"
        placeholder="Поиск по имени"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {/* grid-cols-1 = minmax(0, 1fr): длинное имя обрезается, а не растягивает шторку вбок */}
      <div className="grid grid-cols-1 gap-1.5">
        <button type="button" onClick={() => onPick(null)} className={`${row} ${selected === null ? 'bg-accent/15' : 'bg-surface2'}`}>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-lg">🤝</span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Без напарника</span>
            <span className="block text-[12px] text-muted">если в группе нечётное число людей</span>
          </span>
        </button>
        {loading && <div className="py-4 text-center text-sm text-muted">Загружаем участников…</div>}
        {shown.map((c) => (
          <button
            key={c.user_id}
            type="button"
            disabled={c.logged}
            onClick={() => onPick(c)}
            className={`${row} ${selected === c.user_id ? 'bg-accent/15' : 'bg-surface2'} disabled:opacity-50`}
          >
            <Avatar name={c.display_name} url={c.avatar_url} size={36} />
            <span className="min-w-0 flex-1 truncate font-bold">{c.display_name}</span>
            {c.logged && <span className="shrink-0 text-[12px] font-semibold text-muted">уже записан</span>}
          </button>
        ))}
        {!loading && list && shown.length === 0 && (
          <div className="py-4 text-center text-sm text-muted">{query ? 'Никого не нашли' : 'В зале пока нет других участников'}</div>
        )}
      </div>
    </>
  );
}
