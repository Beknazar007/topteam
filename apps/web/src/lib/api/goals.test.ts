import { goalPending } from './goals';
import type { QueueOp } from '../offline-queue';

// Счётчик фрагмента на экране = сервер + недоставленные (AC-25 «то же действует для фрагментов»).
describe('goalPending', () => {
  const o = (id: string, op: 'add' | 'undo', goal: string, at: number, ackedAt?: number): QueueOp => ({ id, op, kind: 'goal', goal, at, ackedAt });
  const ops: QueueOp[] = [
    o('1', 'add', 'g1', 100),
    o('2', 'add', 'g1', 200, 1000), // принято до загрузки — уже в данных сервера
    o('3', 'add', 'g1', 300, 3000), // принято после загрузки — ещё поправка
    o('4', 'undo', 'g1', 400),
    o('5', 'add', 'g2', 500),
    { id: '6', op: 'add', kind: 'page', week: '2026-12-13', part: 'A', at: 600 },
  ];
  it('только свой фрагмент; принятое до загрузки не считается дважды', () => {
    expect(goalPending(ops, 'g1', 2000).count).toBe(1); // +1 +1 −1
    expect(goalPending(ops, 'g2', 2000).count).toBe(1);
  });
  it('сегодня — по времени нажатия', () => {
    expect(goalPending(ops, 'g1', 2000, (at) => at >= 300).today).toBe(0); // +1 (3) −1 (4)
    expect(goalPending(ops, 'g1', 2000, (at) => at < 300).today).toBe(1);
  });
});
