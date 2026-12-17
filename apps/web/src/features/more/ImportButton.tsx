import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { fmt, useT } from '../../lib/i18n';
import { parseBackup, type ImportResult } from '../../lib/import';
import { savePrefs } from '../../lib/prefs';
import { errorText, supabase } from '../../lib/supabase';
import { toast } from '../../lib/toast';

/** FileReader, а не file.text(): Blob.text() нет в iOS Safari до 14 (и в jsdom тестов). */
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(r.error ?? new Error('read_failed'));
    r.readAsText(file);
  });
}

/**
 * «Загрузить данные из старого приложения» (AC-36, AC-38). Файл читается на устройстве и проверяется (lib/import.ts),
 * записи переносит RPC import_legacy — повторная загрузка того же файла ничего не дублирует.
 */
export function ImportButton() {
  const t = useT();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const load = async (file: File) => {
    setBusy(true);
    try {
      const parsed = parseBackup(await readText(file), file.size);
      if (!parsed.ok) {
        toast(t.err[parsed.code]);
        return;
      }
      const { data, error } = await supabase.rpc('import_legacy', { p_data: parsed.payload });
      if (error) {
        toast(errorText(error, t));
        return;
      }
      const r = data as ImportResult;
      savePrefs(parsed.prefs);
      toast(fmt(t.more.imported, { n: r.readings, m: r.marks }), 4000);
      // Прочтения, недели и ошибки поменялись на сервере — перечитать все экраны
      void qc.invalidateQueries();
    } catch (e) {
      toast(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-4 py-3">
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="flex min-h-12 w-full items-center justify-center rounded-2xl border border-line bg-surface2 px-4 py-2 text-center font-bold disabled:opacity-60"
      >
        {busy ? t.more.importing : t.more.import}
      </button>
      <p className="mt-2 text-xs text-muted">{t.more.importHint}</p>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        data-testid="import-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ''; // тот же файл можно выбрать ещё раз
          if (f) void load(f);
        }}
      />
    </div>
  );
}
