import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { Spinner } from '../../components/ui/Spinner';
import { pendingInvite } from '../../lib/auth';
import { fmt, useT } from '../../lib/i18n';
import { homePath, ME_KEY, useMe } from '../../lib/me';
import { errorText, supabase } from '../../lib/supabase';
import { toast } from '../../lib/toast';
import { LanguagePicker } from '../more/LanguagePicker';

/**
 * Онбординг (AC-2, AC-3): язык → код группы и «Вступить».
 * «Создать группу» — только у владельца платформы без группы (решение 2); пола и уровня больше нет.
 */
export function OnboardingPage() {
  const me = useMe();
  const t = useT();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const refresh = () => qc.invalidateQueries({ queryKey: ME_KEY });

  // Автовступление по коду из ссылки-приглашения (/join/КОД или startapp=КОД в Telegram)
  const autoJoined = useRef(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(() => Boolean(pendingInvite.get()));
  useEffect(() => {
    const code = pendingInvite.get();
    if (!me.data || autoJoined.current) return;
    if (!code) {
      setJoining(false);
      return;
    }
    autoJoined.current = true;
    if (me.data.group) {
      // Уже в группе: одна группа на человека (AC-5). Сервер отвечает already_in_group с названием текущей группы —
      // показываем это тостом (он переживает переход) и ведём на главный экран роли. Код своей же группы — без сообщения.
      supabase.rpc('join_group', { p_code: code }).then(({ error }) => {
        pendingInvite.clear();
        if (error) toast(errorText(error, t), 6000);
        setJoining(false);
      });
      return;
    }
    supabase.rpc('join_group', { p_code: code }).then(async ({ error }) => {
      pendingInvite.clear();
      if (error) setJoinError(errorText(error, t));
      else await refresh();
      setJoining(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.data]);

  if (me.isLoading || !me.data || joining) return <Spinner label={t.common.loading} />;
  const { group, role, profile, isAppOwner } = me.data;
  if (group && role) return <Navigate to={homePath(role)} replace />;

  return (
    <div className="pt-safe-5 mx-auto min-h-full max-w-md px-4 pb-10 md:pt-16">
      <div className="mb-1 text-sm font-bold text-muted">{fmt(t.onboarding.hello, { name: profile.display_name })}</div>
      <h1 className="mb-5 text-[28px] font-black leading-tight tracking-tight">{t.app.name}</h1>

      <section className="mb-6">
        <div className="mb-2 font-extrabold">{t.onboarding.language}</div>
        <LanguagePicker profile={profile} />
      </section>

      <JoinForm onDone={refresh} initialError={joinError} />

      {isAppOwner && (
        <CreateForm
          onDone={async () => {
            await refresh();
            navigate('/students', { replace: true }); // AC-3: после создания — «Ученики»
          }}
        />
      )}
    </div>
  );
}

function JoinForm({ onDone, initialError }: { onDone: () => void; initialError: string | null }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  useEffect(() => setError(initialError), [initialError]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc('join_group', { p_code: code });
    setBusy(false);
    if (e) setError(errorText(e, t));
    else onDone();
  };

  return (
    <section className="card grid gap-3">
      <div className="text-lg font-extrabold">{t.onboarding.joinTitle}</div>
      <label className="grid gap-1.5">
        <span className="text-sm font-bold">{t.onboarding.code}</span>
        <input
          className="field num text-center text-2xl uppercase tracking-[0.3em]"
          placeholder="ABC234"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          autoCapitalize="characters"
          autoComplete="off"
          inputMode="text"
        />
      </label>
      <p className="text-sm text-muted">{t.onboarding.codeHint}</p>
      <Button onClick={submit} disabled={busy || code.length !== 6}>
        {busy ? t.onboarding.joining : t.onboarding.join}
      </Button>
      {error && (
        <p role="alert" className="text-center text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </section>
  );
}

function CreateForm({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = name.trim().length >= 2 && name.trim().length <= 80;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.rpc('create_group', { p_name: name });
    setBusy(false);
    if (e) setError(errorText(e, t));
    else onDone();
  };

  return (
    <section className="card mt-4 grid gap-3">
      <div className="text-lg font-extrabold">{t.onboarding.createTitle}</div>
      <p className="text-sm text-muted">{t.onboarding.createHint}</p>
      <label className="grid gap-1.5">
        <span className="text-sm font-bold">{t.onboarding.groupName}</span>
        <input className="field" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <Button onClick={submit} disabled={busy || !valid}>
        {busy ? t.onboarding.creating : t.onboarding.create}
      </Button>
      {error && (
        <p role="alert" className="text-center text-sm font-semibold text-err">
          {error}
        </p>
      )}
    </section>
  );
}
