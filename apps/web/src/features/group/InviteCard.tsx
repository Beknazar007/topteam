import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { fmt, useT } from '../../lib/i18n';
import type { Group } from '../../lib/me';
import { botLink } from '../../lib/telegram';

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Приглашение в группу (AC-7): код, ссылка, «Скопировать ссылку», «Поделиться», QR. */
export function InviteCard({ group }: { group: Group }) {
  const t = useT();
  // Ссылка ведёт в бота: Mini App откроется, вход и вступление в группу — автоматически (AC-4)
  const link = botLink(group.invite_code);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    QRCode.toDataURL(link, { margin: 1, width: 480, color: { dark: cssVar('--qr-dark'), light: cssVar('--qr-light') } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [link]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* нет доступа к буферу — ссылка видна на экране */
    }
  };

  const share = async () => {
    const text = fmt(t.group.shareText, { name: group.name, link });
    if (navigator.share) {
      await navigator.share({ title: t.app.name, text }).catch(() => {});
      return;
    }
    await copy();
  };

  return (
    <div className="card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-48">
          <div className="font-extrabold">{t.group.invite}</div>
          <div className="text-[13px] text-muted">{t.group.inviteHint}</div>
        </div>
        <div className="num rounded-xl bg-surface2 px-3 py-1.5 text-lg font-black tracking-[0.2em]" aria-label={t.group.code}>
          {group.invite_code}
        </div>
      </div>
      {qr && (
        <a href={qr} download={`kazyk-${group.invite_code}.png`} className="mx-auto mb-3 block w-44">
          <img src={qr} alt={fmt(t.group.qrAlt, { name: group.name })} className="w-44 rounded-xl" />
        </a>
      )}
      <div className="mb-3 break-all rounded-xl bg-surface2 px-3 py-2 text-[13px] text-muted">{link}</div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={copy} className="min-h-12 rounded-2xl bg-surface2 px-2 text-sm font-extrabold">
          {copied ? t.group.copied : t.group.copy}
        </button>
        <button onClick={share} className="min-h-12 rounded-2xl bg-accent px-2 text-sm font-extrabold text-onaccent">
          {t.group.share}
        </button>
      </div>
    </div>
  );
}
