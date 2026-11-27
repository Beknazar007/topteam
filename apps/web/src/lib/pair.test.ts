import { filterBoard, filterCandidates, pairErrorText, pairLabel } from './pair';

describe('подпись пары', () => {
  it('пара, без напарника, обычный блок', () => {
    expect(pairLabel({ display_name: 'Нурлан', paired: true, partner_name: 'Эрмек' })).toBe('Нурлан + Эрмек');
    expect(pairLabel({ display_name: 'Нурлан', paired: true, partner_name: null })).toBe('Нурлан (без напарника)');
    expect(pairLabel({ display_name: 'Нурлан', paired: false, partner_name: null })).toBe('Нурлан');
    expect(pairLabel({ display_name: 'Нурлан' })).toBe('Нурлан');
  });
});

describe('фильтр доски по категории', () => {
  const rows = [
    { id: 1, scale: 'RX', category: 'm' },
    { id: 2, scale: 'RX', category: 'f' },
    { id: 3, scale: 'RX', category: 'x' },
    { id: 4, scale: 'RX', category: null },
    { id: 5, scale: 'Scaled', category: 'm' },
  ];
  const ids = (r: { id: number }[]) => r.map((x) => x.id);
  it('m / f / x — только своя категория и уровень', () => {
    expect(ids(filterBoard(rows, 'RX', 'm'))).toEqual([1]);
    expect(ids(filterBoard(rows, 'RX', 'f'))).toEqual([2]);
    expect(ids(filterBoard(rows, 'RX', 'x'))).toEqual([3]);
    expect(ids(filterBoard(rows, 'Scaled', 'm'))).toEqual([5]);
  });
  it('категория null видна только во «Все»', () => {
    expect(ids(filterBoard(rows, 'RX', 'all'))).toEqual([1, 2, 3, 4]);
  });
});

describe('поиск напарника', () => {
  const list = [{ display_name: 'Алёна' }, { display_name: 'Эрмек' }, { display_name: 'АЛЕКСЕЙ' }];
  it('без учёта регистра и ё = е', () => {
    expect(filterCandidates(list, 'але').map((c) => c.display_name)).toEqual(['Алёна', 'АЛЕКСЕЙ']);
    expect(filterCandidates(list, 'алё').map((c) => c.display_name)).toEqual(['Алёна', 'АЛЕКСЕЙ']);
    expect(filterCandidates(list, 'эРм').map((c) => c.display_name)).toEqual(['Эрмек']);
  });
  it('пустой запрос — весь список', () => {
    expect(filterCandidates(list, '  ')).toHaveLength(3);
  });
});

describe('ошибка «напарник уже записан»', () => {
  it('с именем напарника', () => {
    expect(pairErrorText('partner_already_logged', 'Эрмек')).toBe('Эрмек уже записан в этом блоке — выберите другого напарника');
  });
  it('другие ошибки и без имени — null', () => {
    expect(pairErrorText('already_logged', 'Эрмек')).toBeNull();
    expect(pairErrorText('partner_already_logged', null)).toBeNull();
  });
});
