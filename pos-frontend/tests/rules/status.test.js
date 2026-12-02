import { describe, it, expect } from 'vitest';
import { getNextStatus, advanceOrder, filterByStatus, countByStatus } from '../../src/utilis/statusLogic.js';
import { ORDER_STATUSES } from '../../src/constants/orderStatuses.js';
import { STATUS_LADDER } from '@pos-shared/statusRules.js';

describe('statusLogic', () => {
  it('the screens\' statuses are exactly the shared ladder, in the same order', () => {
    expect(ORDER_STATUSES.map((s) => s.id)).toEqual([...STATUS_LADDER]);
  });
  it('moves one step at a time and stops at completed', () => {
    expect(getNextStatus('new')).toBe('preparing');
    expect(getNextStatus('preparing')).toBe('ready');
    expect(getNextStatus('ready')).toBe('completed');
    expect(getNextStatus('completed')).toBeNull();
    expect(getNextStatus('nonsense')).toBeNull();
  });
  it('advanceOrder returns a NEW order with history and leaves the old one alone', () => {
    const now = new Date('2026-10-29T10:00:00.000Z');
    const order = Object.freeze({ id: 'x', status: 'new', createdAt: '2026-10-29T09:00:00.000Z', statusHistory: [{ status: 'new', at: '2026-10-29T09:00:00.000Z' }] });
    const next = advanceOrder(order, now);
    expect(next.status).toBe('preparing');
    expect(next.statusHistory).toEqual([
      { status: 'new', at: '2026-10-29T09:00:00.000Z' },
      { status: 'preparing', at: now.toISOString() },
    ]);
    expect(order.status).toBe('new');
  });
  it('an old order with no history gets one started from its creation time', () => {
    const next = advanceOrder({ status: 'new', createdAt: '2026-10-29T09:00:00.000Z' }, new Date('2026-10-29T10:00:00.000Z'));
    expect(next.statusHistory[0]).toEqual({ status: 'new', at: '2026-10-29T09:00:00.000Z' });
  });
  it('a completed or unknown order cannot advance', () => {
    expect(advanceOrder({ status: 'completed' }, new Date())).toBeNull();
    expect(advanceOrder({ status: '???' }, new Date())).toBeNull();
  });
  it('filters and counts', () => {
    const orders = [{ status: 'new' }, { status: 'new' }, { status: 'ready' }, { status: 'weird' }];
    expect(filterByStatus(orders, 'all')).toHaveLength(4);
    expect(filterByStatus(orders, 'new')).toHaveLength(2);
    expect(countByStatus(orders)).toEqual({ all: 4, new: 2, preparing: 0, ready: 1, completed: 0 });
  });
});
