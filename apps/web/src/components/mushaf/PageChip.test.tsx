// Компактная шапка листа (compact-header): «Стр. p · Джуз j · Сура»; на листе нет строки «джуз · сура» и выделения фрагмента.
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Mushaf } from '../../lib/mushaf';

// Язык берётся из профиля — без сессии русский
vi.mock('../../lib/me', () => ({ useMe: () => ({ data: undefined }), isStaff: () => false }));
import { PageChip } from './PageChip';
import { MushafSheet } from './MushafSheet';

const w = (k: string): [string, string] => ['كَلِمَة', k];
// Мини-мусхаф: страница 582 — начало Ан-Набы (78)
const pages: Mushaf['pages'] = [];
pages[582] = { l: [['h', 78], ['w', [w('78:1:1'), w('78:1:2'), w('78:1:0')]], ['w', [w('78:6:1')]]] } as Mushaf['pages'][number];
const surahs = Array.from({ length: 114 }, (_, i) => ['نبأ', i === 77 ? 'Ан-Наба' : `Сура ${i + 1}`, i === 77 ? 582 : i < 77 ? 1 : 600, 40]);
const M = { bsm: '', surahs, pages } as unknown as Mushaf;

describe('PageChip', () => {
  it('одна строка «Стр. · Джуз · Сура», без нажатия — не кнопка', () => {
    render(<PageChip mushaf={M} page={582} />);
    const chip = screen.getByTestId('page-chip');
    expect(chip.textContent).toBe('Стр. 582 · Джуз 30 · Ан-Наба');
    expect(chip.querySelector('button')).toBeNull();
    expect(chip.className).toBe('page-chip');
  });

  it('с onClick — кнопка перехода; inline=false — только для полноэкранного Telegram', () => {
    const go = vi.fn();
    render(<PageChip mushaf={M} page={582} onClick={go} inline={false} />);
    expect(screen.getByTestId('page-chip').className).toContain('page-chip-fs');
    fireEvent.click(screen.getByRole('button', { name: /Стр\. 582 · Джуз 30 · Ан-Наба/ }));
    expect(go).toHaveBeenCalledOnce();
  });

  it('action — своя подпись действия («Открыть в мусхафе» на «Чтении» и фрагменте)', () => {
    render(<PageChip mushaf={M} page={582} onClick={vi.fn()} action="Открыть в мусхафе" />);
    expect(screen.getByRole('button', { name: 'Стр. 582 · Джуз 30 · Ан-Наба. Открыть в мусхафе' })).toBeTruthy();
  });
});

describe('MushafSheet', () => {
  it('нет строки «джуз · сура» внутри листа и нет выделения/приглушения фрагмента; отметки ошибок остаются', () => {
    render(<MushafSheet mushaf={M} page={582} marks={{ '78:1:2': { ok: false }, '78:6:1': { ok: true } }} />);
    const sheet = screen.getByTestId('mushaf-sheet');
    expect(sheet.querySelector('.rh')).toBeNull();
    expect(sheet.querySelector('.frag, .fg, .fa')).toBeNull();
    expect(sheet.querySelector('[data-k="78:1:2"]')!.className).toContain('mk');
    expect(sheet.querySelector('[data-k="78:6:1"]')!.className).toContain('mk ok');
  });
});
