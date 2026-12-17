import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from '../../components/ui/Avatar';
import { Chip } from '../../components/ui/Chip';
import { EmptyState } from '../../components/ui/EmptyState';
import { Segmented } from '../../components/ui/Segmented';
import { Spinner } from '../../components/ui/Spinner';
import { useGroupStudents, type StudentRow } from '../../lib/api/group';
import { fmt, useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { savePrefs, usePrefs } from '../../lib/prefs';
import { rowChip, sortStudents, studentView, type StudentsSort, type StudentView } from '../../lib/students-sort';
import { useNow } from '../../lib/use-now';
import { AssignSheet } from './AssignSheet';

/** Строка ученика (AC-10): аватар и имя, «Стр. A · B», «A n/цель» с полосой, «Сегодня x/норма», чип, ошибки, «К сдаче». */
function Row({ v, onOpen, onAssign }: { v: StudentView; onOpen: () => void; onAssign: () => void }) {
  const t = useT();
  const { row, part, pace: p } = v;
  const chip = rowChip(v, t.time);
  const tone = part === 'A' ? 'gold' : 'teal';
  const done = p ? p.rem === 0 : false;
  return (
    <li className="card relative flex min-h-[64px] items-center gap-3 p-3" data-testid="student-row">
      <button type="button" onClick={onOpen} className="absolute inset-0 rounded-[inherit]" aria-label={row.name} />
      <Avatar name={row.name} url={row.avatar} size={44} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <b className="min-w-0 flex-1 truncate">{row.name}</b>
          {row.assigned && (
            <span className="num flex-none text-[13px] text-muted">{fmt(t.students.pages, { a: row.page_a!, b: row.page_b! })}</span>
          )}
        </div>
        {!row.assigned || !p ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Chip kind="warn">{t.students.noPage}</Chip>
            {/* Кнопка над общей кнопкой строки: назначить, не открывая карточку (AC-11) */}
            <button type="button" onClick={onAssign} className="relative z-[1] h-11 rounded-full bg-accent px-4 text-sm font-extrabold text-onaccent">
              {t.students.assign}
            </button>
          </div>
        ) : (
          <>
            <div className="mt-1 flex items-center gap-2">
              <span className={`num flex-none text-[13px] font-bold ${done ? 'text-ok' : tone === 'gold' ? 'text-gold' : 'text-teal'}`}>
                {part} {p.count}/{row.reps}
              </span>
              <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-line/60">
                <i
                  className={`block h-full rounded-full ${done ? 'bg-ok' : tone === 'gold' ? 'bg-gold' : 'bg-teal'}`}
                  style={{ width: `${Math.min(100, (p.count / row.reps) * 100)}%` }}
                />
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px]">
              {!done && p.daysLeft > 0 && (
                <span className={`num font-semibold ${p.doneToday >= p.target ? 'text-ok' : 'text-muted'}`}>
                  {fmt(t.students.today, { x: p.doneToday, n: p.target })}
                </span>
              )}
              {chip && <Chip kind={chip.kind}>{chip.text}</Chip>}
              {(row.open_marks ?? 0) > 0 && <Chip kind="bad">{fmt(t.students.errors, { n: row.open_marks! })}</Chip>}
              {(row.ready_goals ?? 0) > 0 && <Chip kind="ok">{fmt(t.students.toPass, { k: row.ready_goals! })}</Chip>}
            </div>
          </>
        )}
      </div>
    </li>
  );
}

/** «Ученики» (/students) — главный экран устаза и владельца (AC-6, AC-10, AC-11). */
export function StudentsPage() {
  const t = useT();
  const nav = useNavigate();
  const me = useMe();
  const prefs = usePrefs();
  const gid = me.data?.group?.id;
  const q = useGroupStudents(gid);
  const now = useNow();
  const [assign, setAssign] = useState<StudentRow | null>(null);
  const sort: StudentsSort = prefs.studentsSort;
  const list = useMemo(() => sortStudents((q.data ?? []).map((r) => studentView(r, now)), sort), [q.data, now, sort]);

  return (
    <>
      <h1 className="mb-3 text-[28px] font-black leading-tight tracking-tight">
        {t.students.title}
        {q.data ? <span className="num ml-2 text-lg font-bold text-muted">{q.data.length}</span> : null}
      </h1>
      <div className="mb-3">
        <Segmented<StudentsSort>
          value={sort}
          onChange={(v) => savePrefs({ studentsSort: v })}
          options={[
            { value: 'behind', label: t.students.sortBehind },
            { value: 'name', label: t.students.sortName },
          ]}
        />
      </div>
      {!q.data ? (
        q.isError ? (
          <div className="card text-center">
            <p className="mb-3">{t.students.loadFail}</p>
            <button type="button" className="h-12 rounded-2xl border border-line bg-surface2 px-5 font-bold" onClick={() => void q.refetch()}>
              {t.common.retry}
            </button>
          </div>
        ) : (
          <Spinner />
        )
      ) : list.length === 0 ? (
        <EmptyState emoji="👥" title={t.students.title}>
          {t.students.empty}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-2">
          {list.map((v) => (
            <Row key={v.row.user_id} v={v} onOpen={() => nav(`/students/${v.row.user_id}`)} onAssign={() => setAssign(v.row)} />
          ))}
        </ul>
      )}
      {assign && gid && <AssignSheet open onClose={() => setAssign(null)} gymId={gid} student={assign} current={null} />}
    </>
  );
}
