import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { fmt, useT } from '../../lib/i18n';
import type { Group } from '../../lib/me';
import { botLink } from '../../lib/telegram';
import { IconButton } from '../../components/ui/IconButton';
import { Sheet } from '../../components/ui/Sheet';
import { CopyIcon, QrIcon, ShareIcon } from '../../components/ui/icons';

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Приглашение в группу (AC-7): код, ссылка, «Скопировать ссылку», «Поделиться», QR. */
export function InviteCard({ group }: { group: Group }) {
  const t = useT();
  // Ссылка ведёт в бота: Mini App откроется, вход и вступление в группу — автоматически (AC-4)
  const link = botLink(group.invite_code);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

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

  // Компактно (решение 2026-12-22): код и три иконки с подписью; QR — в шторке по ▦, а не на пол-экрана
  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 basis-40">
          <div className="font-extrabold">{t.group.invite}</div>
          <div className="text-[13px] text-muted">{t.group.inviteHint}</div>
        </div>
        <div className="num rounded-xl bg-surface2 px-3 py-1.5 text-lg font-black tracking-[0.2em]" aria-label={t.group.code}>
          {group.invite_code}
        </div>
      </div>
      <div className="mt-3 flex justify-around gap-2 border-t border-line pt-3">
        <IconButton label={copied ? t.group.copied : t.group.copy} caption={copied ? t.group.copied : t.group.copyShort} onClick={copy} testid="invite-copy">
          <CopyIcon />
        </IconButton>
        <IconButton label={t.group.share} caption={t.group.share} onClick={share} tone="accent" testid="invite-share">
          <ShareIcon />
        </IconButton>
        <IconButton label={t.group.qr} caption={t.group.qr} onClick={() => setQrOpen(true)} disabled={!qr} testid="invite-qr">
          <QrIcon />
        </IconButton>
      </div>
      <Sheet open={qrOpen} onClose={() => setQrOpen(false)}>
        {qr && (
          <div className="grid justify-items-center gap-3 text-center">
            <a href={qr} download={`kazyk-${group.invite_code}.png`} className="block w-60">
              <img src={qr} alt={fmt(t.group.qrAlt, { name: group.name })} className="w-60 rounded-xl" />
            </a>
            <div className="break-all rounded-xl bg-surface2 px-3 py-2 text-[13px] text-muted">{link}</div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
