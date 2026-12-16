import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { callFunction, supabase } from '../../lib/supabase';
import { useAuth, pendingInvite } from '../../lib/auth';
import { botLink, webApp } from '../../lib/telegram';
import { useT } from '../../lib/i18n';

const FEATURE_ICONS = ['📖', '☝️', '✍️'] as const;

const PENDING_KEY = 'topteam.pendingLogin';
type Pending = { nonce: string; secret: string; url: string; until: number };

function loadPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? 'null') as Pending | null;
    return p && p.until > Date.now() ? p : null;
  } catch {
    return null;
  }
}
function savePending(p: Pending | null) {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* приватный режим */
  }
}
function randomSecret() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function LoginPage() {
  const t = useT();
  const { session, tgError } = useAuth();
  const [pending, setPending] = useState<Pending | null>(loadPending);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const finishing = useRef(false);

  const poll = useCallback(async (p: Pending) => {
    if (finishing.current) return;
    const { status, data } = await callFunction<{ status?: string; token_hash?: string }>('auth-finish', {
      nonce: p.nonce,
      client_secret: p.secret,
    }).catch(() => ({ status: 0, data: {} as { status?: string; token_hash?: string } }));
    if (data.status === 'ok' && data.token_hash) {
      finishing.current = true;
      const { error: otpErr } = await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' });
      savePending(null);
      setPending(null);
      finishing.current = false;
      if (otpErr) setError(t.login.otpFail);
      return;
    }
    if (status >= 400 && status < 500) {
      savePending(null);
      setPending(null);
      setError(data.status === 'expired' ? t.login.expired : t.login.aborted);
    }
  }, [t]);

  // Опрос раз в 2 сек, пока ждём подтверждения в Telegram (и сразу при возврате в приложение)
  useEffect(() => {
    if (!pending) return;
    const tick = () => {
      if (pending.until < Date.now()) {
        savePending(null);
        setPending(null);
        setError(t.login.expired);
        return;
      }
      void poll(pending);
    };
    const id = window.setInterval(tick, 2000);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    tick();
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pending, poll, t]);

  if (session) return <Navigate to="/" replace />;

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const secret = randomSecret();
      const { status, data } = await callFunction<{ nonce: string; url: string; expires_in: number }>('auth-start', {
        client_secret: secret,
      });
      if (status !== 200 || !data.url) throw new Error('auth-start ' + status);
      const p = { nonce: data.nonce, secret, url: data.url, until: Date.now() + data.expires_in * 1000 };
      savePending(p);
      setPending(p);
      window.location.href = data.url; // открывает приложение Telegram
    } catch {
      setError(t.login.serverDown);
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="login-bg flex min-h-[100dvh] flex-col justify-end px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(2rem+env(safe-area-inset-top))] md:justify-center">
      <div className="mx-auto w-full max-w-md">
        <h1 className="text-[40px] font-black leading-[1] tracking-tight min-[360px]:text-[46px] md:text-[60px]">
          Kazyk <span className="text-gold">· Хифз</span>
        </h1>
        <p className="mt-3 text-[17px] leading-snug text-muted">{t.app.tagline}</p>
        <ul className="my-7 grid gap-2.5">
          {t.login.features.map((text, i) => (
            <li key={text} className="flex items-center gap-3 font-semibold">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface text-xl" aria-hidden>
                {FEATURE_ICONS[i]}
              </span>
              {text}
            </li>
          ))}
        </ul>

        {webApp ? (
          <div className="card mb-3 text-center">
            <div className="font-extrabold">{tgError ? t.login.tgFail : t.login.entering}</div>
            {tgError && (
              <button className="mt-3 h-12 w-full rounded-2xl bg-tg font-extrabold text-ontg" onClick={() => window.location.reload()}>
                {t.login.retry}
              </button>
            )}
          </div>
        ) : pending ? (
          <div className="card mb-3 text-center">
            <div className="mb-1 animate-pulse text-2xl">✈️</div>
            <div className="font-extrabold">{t.login.waiting}</div>
            <div className="mt-1 text-sm text-muted">{t.login.waitingHint}</div>
            <a href={pending.url} className="mt-3 inline-flex min-h-12 items-center font-bold text-teal">
              {t.login.openBotAgain}
            </a>
            <button
              className="block h-12 w-full text-sm text-muted"
              onClick={() => {
                savePending(null);
                setPending(null);
              }}
            >
              {t.common.cancel}
            </button>
          </div>
        ) : (
          <>
            <a
              // Пришёл по ссылке /join/КОД — код уходит в Telegram, там вступит в группу сам
              href={botLink(pendingInvite.get() ?? undefined)}
              className="flex h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-tg text-base font-extrabold tracking-wide text-ontg active:scale-[0.97]"
            >
              ✈️ {t.login.openTg}
            </a>
            <p className="mt-2 text-center text-[13px] text-muted">{t.login.openTgHint}</p>
            <Button variant="ghost" className="mt-4" onClick={start} disabled={starting}>
              {starting ? t.login.opening : t.login.browser}
            </Button>
          </>
        )}
        {error && <p className="mt-3 text-center text-sm font-semibold text-err">{error}</p>}
      </div>
    </div>
  );
}
