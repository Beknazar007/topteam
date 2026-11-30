import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar } from '../../components/ui/Avatar';
import { EmptyState } from '../../components/ui/EmptyState';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { formatScore } from '../../lib/format';
import { useMe, type Scale } from '../../lib/me';
import { filterBoard, pairLabel, type CategoryFilter } from '../../lib/pair';
import { rankRows } from '../../lib/rank';
import { useLeaderboard, type BoardRow } from '../../lib/social';
import { errorText, supabase } from '../../lib/supabase';
import { Nominations } from './Nominations';
import { bishkekToday, formatDay, isRanked, KIND_LABEL, useRecentWods } from '../../lib/wod';

const MEDAL = ['', '🥇', '🥈', '🥉'];

export function LeaderboardPage() {
  const [tab, setTab] = useState<'noms' | 'blocks'>('noms');
  return (
    <>
      <h1 className="mb-4 text-[26px] font-black tracking-tight">Рейтинг</h1>
      <div className="mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'noms', label: '🏆 Номинации' },
            { value: 'blocks', label: '⏱️ Блоки' },
          ]}
        />
      </div>
      {tab === 'noms' ? <Nominations /> : <BlocksBoard />}
    </>
  );
}

function BlocksBoard() {
  const me = useMe();
  const qc = useQueryClient();
  const today = bishkekToday();
  const wods = useRecentWods(me.data?.gym?.id);
  const past = (wods.data ?? []).filter((w) => w.wod_date <= today && isRanked(w));
  const [wodId, setWodId] = useState<string | null>(null);
  const wod = past.find((w) => w.id === wodId) ?? past[0];
  const [scale, setScale] = useState<Scale>(me.data?.profile.default_scale ?? 'RX');
  const [sex, setSex] = useState<CategoryFilter>('all');
  const board = useLeaderboard(wod?.id);
  const coach = me.data?.role === 'coach' || me.data?.role === 'owner';
  const myId = me.data?.profile.id;
  // «Смешанные» есть только у парных блоков (AC-19); при переходе к обычному блоку — «Все»
  const cat: CategoryFilter = !wod?.paired && sex === 'x' ? 'all' : sex;

  const rows = useMemo(() => {
    if (!wod || !board.data) return [];
    // В обычном блоке category = пол, в парном — пол пары (m / f / x)
    return rankRows(filterBoard(board.data, scale, cat), wod.score_type);
  }, [board.data, wod, scale, cat]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of board.data ?? []) c[r.scale] = (c[r.scale] ?? 0) + 1;
    return c;
  }, [board.data]);

  const refresh = () => {
    for (const k of ['leaderboard', 'wod-results', 'me', 'prs', 'feed', 'athlete', 'mylog', 'pair-candidates'])
      void qc.invalidateQueries({ queryKey: [k] });
  };
  const remove = async (r: BoardRow) => {
    const own = r.user_id === myId;
    const msg = r.partner_id
      ? 'Удалить общий результат? У обоих снимется XP.'
      : own
        ? 'Удалить свой результат? XP за него снимется, и ты сможешь записать заново.'
        : `Удалить результат ${r.display_name}? XP за него снимется.`;
    if (!confirm(msg)) return;
    const { error } = await supabase.rpc('delete_result', { p_result: r.result_id });
    if (error) return alert(errorText(error));
    refresh();
  };
  // Напарник убирает общий результат у себя; у записавшего он остаётся (AC-15, AC-16)
  const unlink = async (r: BoardRow) => {
    if (!r.partner_result_id || !confirm('Убрать этот результат у себя?')) return;
    const { error } = await supabase.rpc('unlink_pair_result', { p_result: r.partner_result_id });
    if (error) return alert(errorText(error));
    refresh();
  };

  return (
    <>
      {wods.isLoading ? (
        <Spinner />
      ) : !wod ? (
        <EmptyState emoji="🏆" title="Пока нечего сравнивать">
          Рейтинг появится, когда тренер опубликует WOD и атлеты запишут результаты.
        </EmptyState>
      ) : (
        <>
          {past.length > 1 && (
            <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
              {past.map((w) => (
                <button
                  key={w.id}
                  onClick={() => setWodId(w.id)}
                  className={`shrink-0 rounded-xl px-3 py-2 text-left ${w.id === wod.id ? 'bg-accent text-white' : 'bg-surface2'}`}
                >
                  <div className="text-[11px] font-bold uppercase opacity-80">
                    {w.wod_date === today ? 'Сегодня' : formatDay(w.wod_date)} · {KIND_LABEL[w.kind]}
                  </div>
                  <div className="max-w-[140px] truncate text-sm font-black">{w.title}</div>
                </button>
              ))}
            </div>
          )}
          <div className="mb-1 text-[22px] font-black uppercase leading-tight">{wod.title}</div>
          <div className="mb-3 text-[13px] text-muted">{formatDay(wod.wod_date)}</div>

          <Segmented
            value={scale}
            onChange={setScale}
            options={(['RX', 'Scaled', 'Beginner'] as const).map((s) => ({
              value: s,
              label: counts[s] ? `${s} · ${counts[s]}` : s,
            }))}
          />
          <div className="mt-2">
            <Segmented
              value={cat}
              onChange={setSex}
              options={[
                { value: 'all', label: 'Все' },
                { value: 'm', label: 'Мужчины' },
                { value: 'f', label: 'Женщины' },
                ...(wod.paired ? [{ value: 'x' as const, label: 'Смешанные' }] : []),
              ]}
            />
          </div>

          <div className="mt-4">
            {board.isLoading ? (
              <Spinner />
            ) : rows.length === 0 ? (
              <EmptyState emoji="⏱️" title={`В ${scale} пока пусто`}>
                Запиши результат первым — и займи 1-е место.
              </EmptyState>
            ) : (
              rows.map((r) => {
                const mineRow = r.user_id === myId || (r.partner_id !== null && r.partner_id === myId);
                const iAmPartner = r.partner_id !== null && r.partner_id === myId && Boolean(r.partner_result_id);
                return (
                  <div
                    key={r.result_id}
                    className={`mb-2 flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${
                      mineRow ? 'border-accent/60 bg-accent/10' : 'border-line bg-surface'
                    }`}
                  >
                    <div className="num w-7 shrink-0 text-center text-lg font-black">{MEDAL[r.place] || r.place}</div>
                    <Link
                      to={r.user_id === myId ? '/profile' : `/athlete/${r.user_id}`}
                      className="flex min-w-0 flex-1 items-center gap-2.5"
                    >
                      {r.partner_name ? (
                        // Две аватарки пары внахлёст
                        <span className="flex shrink-0">
                          <Avatar name={r.display_name} url={r.avatar_url} size={30} />
                          <span className="-ml-2.5 rounded-full ring-2 ring-surface">
                            <Avatar name={r.partner_name} url={r.partner_avatar_url} size={30} />
                          </span>
                        </span>
                      ) : (
                        <Avatar name={r.display_name} url={r.avatar_url} size={36} />
                      )}
                      <div className="min-w-0">
                        {r.partner_name ? (
                          // Пара — в две строки, чтобы на телефоне были видны оба имени
                          <div className="font-bold leading-tight" aria-label={pairLabel(r)}>
                            <span className="block break-words">{r.display_name} +</span>
                            <span className="block break-words">{r.partner_name}</span>
                          </div>
                        ) : (
                          <div className="break-words font-bold leading-tight">{pairLabel(r)}</div>
                        )}
                        {r.is_pr && !wod.paired && <div className="text-[12px] font-bold text-gold">🏆 Личный рекорд</div>}
                      </div>
                    </Link>
                    {/* Результат не шире 40% строки и переносится («CAP · 123 / повт.»), чтобы имя читалось целиком */}
                    <div className="max-w-[40%] shrink-0 text-right">
                      <div className="num break-words text-lg font-black leading-tight">
                        {formatScore(wod.score_type, r.score, r.capped)}
                      </div>
                      {iAmPartner && (
                        <button
                          onClick={() => unlink(r)}
                          className="mt-1 min-h-[48px] rounded-xl border border-line px-3 text-[13px] font-bold text-muted"
                        >
                          Отвязаться
                        </button>
                      )}
                    </div>
                    {(coach || r.user_id === myId) && (
                      <button onClick={() => remove(r)} aria-label="Удалить результат" className="shrink-0 pl-1 text-muted">
                        ⋯
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </>
  );
}
