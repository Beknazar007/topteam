import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Sheet } from '../../components/ui/Sheet';
import { Spinner } from '../../components/ui/Spinner';
import { Switch } from '../../components/ui/Switch';
import { useChatLinkCode, useGroupChat, useSetChatReport, useUnlinkChat } from '../../lib/api/group-chat';
import { activeCode, chatCardState, fmtDayTime, fmtHm, linkCommand, startGroupUrl } from '../../lib/group-chat';
import { fmt, useT } from '../../lib/i18n';
import type { Group } from '../../lib/me';
import { errorText } from '../../lib/supabase';
import { BOT_USERNAME, openTgLink } from '../../lib/telegram';
import { toast } from '../../lib/toast';
import { useNow } from '../../lib/use-now';
import { ActionMenu } from '../../components/ui/ActionMenu';

/**
 * «Telegram-группа» (фича chat-report): привязка чата шакиртов одноразовым кодом (CR-1, CR-2), статус привязки
 * и последнего отчёта (CR-3, CR-19), «Ежедневный отчёт» (CR-7), «Отвязать» (CR-6), предупреждение о доступе (CR-17).
 * Экран «Группа» только для устаза и владельца; права всё равно проверяет БД (CR-21…23).
 */
export function ChatCard({ group }: { group: Group }) {
  const t = useT();
  const c = t.group.chat;
  // Раз в 15 с: истёкший код сам сменяется кнопкой «Привязать», а «Код действует до» не врёт
  const now = useNow(15_000);
  const status = useGroupChat(group.id);
  const getCode = useChatLinkCode(group.id);
  const setReport = useSetChatReport(group.id);
  const unlink = useUnlinkChat(group.id);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);

  const s = status.data;
  const state = chatCardState(s, now);
  const code = activeCode(s, now);
  const linked = state === 'linked' || state === 'blocked';
  const title = s?.title ?? '';
  const onError = (e: unknown) => toast(errorText(e, t));

  // Новый код и сразу Telegram: выбор чата, бот добавится и сам отправит команду привязки (CR-2)
  const link = () => getCode.mutate(undefined, { onSuccess: (k) => openTgLink(startGroupUrl(k.code, BOT_USERNAME)), onError });

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* нет доступа к буферу — команда видна на экране */
    }
  };

  const last = s?.last_report_at ? fmtDayTime(s.last_report_at) : null;

  return (
    <>
      <h2 className="h-section">{c.title}</h2>
      <div className="card" data-testid="chat-card">
        <p className="mb-3 text-[13px] text-muted">{c.hint}</p>
        {status.isLoading && <Spinner label={t.common.loading} />}
        {status.isError && (
          <div className="grid gap-2">
            <p role="alert" className="text-sm font-semibold text-err">
              {c.loadFail}
            </p>
            <button onClick={() => status.refetch()} className="min-h-12 rounded-2xl bg-surface2 px-3 text-sm font-extrabold">
              {t.common.retry}
            </button>
          </div>
        )}

        {s && (
          <>
            {state === 'blocked' && (
              <p role="alert" className="mb-3 rounded-xl bg-err/10 p-3 text-sm font-semibold text-err">
                {fmt(c.blocked, { title })}
              </p>
            )}

            {linked && (
              <div className="mb-3">
                {/* «Перепривязать» и «Отвязать» — в «⋯», а не двумя большими кнопками (решение 2026-12-22) */}
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-extrabold">{fmt(c.linked, { title })}</div>
                    <div className="text-[13px] text-muted">{last ? fmt(c.lastReport, last) : c.noReports}</div>
                  </div>
                  <ActionMenu
                    label={t.group.chatActions}
                    title={title}
                    testid="chat-menu"
                    actions={[
                      { label: c.relink, onSelect: link, disabled: getCode.isPending },
                      { label: c.unlink, onSelect: () => setConfirm(true), danger: true, disabled: unlink.isPending },
                    ]}
                  />
                </div>
                <div className="mt-2 flex min-h-12 items-center gap-3 border-t border-line pt-2">
                  <span className="min-w-0 flex-1 font-semibold">{c.daily}</span>
                  <Switch
                    on={s.enabled}
                    label={c.daily}
                    onChange={(v) => !setReport.isPending && setReport.mutate(v, { onError })}
                  />
                </div>
              </div>
            )}

            {code && (
              <div className="mb-3 grid gap-1 rounded-xl bg-surface2 p-3" data-testid="chat-code">
                <div className="text-[13px] text-muted">{c.command}</div>
                <div className="num break-all text-base font-bold">{linkCommand(code.code, BOT_USERNAME)}</div>
                <div className="text-[13px] font-semibold">{fmt(c.codeUntil, { time: fmtHm(code.expires_at) })}</div>
                <p className="text-[13px] text-muted">{c.codeHint}</p>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => copy(linkCommand(code.code, BOT_USERNAME))}
                    className="min-h-12 rounded-2xl bg-surface px-2 text-sm font-extrabold"
                  >
                    {copied ? c.copied : c.copy}
                  </button>
                  <button
                    onClick={() => openTgLink(startGroupUrl(code.code, BOT_USERNAME))}
                    className="min-h-12 rounded-2xl bg-tg px-2 text-sm font-extrabold text-ontg"
                  >
                    {c.openTg}
                  </button>
                </div>
              </div>
            )}

            {linked ? null : (
              <Button disabled={getCode.isPending} onClick={link}>
                {c.link}
              </Button>
            )}
          </>
        )}
      </div>

      <Sheet open={confirm} onClose={() => setConfirm(false)}>
        <div className="grid gap-3">
          <div className="text-lg font-black">{fmt(c.unlinkQ, { title })}</div>
          <button
            className="min-h-12 rounded-2xl bg-err/15 font-extrabold text-err"
            onClick={() => {
              unlink.mutate(undefined, { onError });
              setConfirm(false);
            }}
          >
            {c.unlink}
          </button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            {t.common.cancel}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
