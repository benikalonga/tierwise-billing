import { describe, expect, it } from 'vitest';
import { couponDiscount, createCouponSchema, daysBetween, invoiceTotals, periodEnd, prorate } from './billing';

describe('subscription billing', () => {
  it('computes period ends with month clamping', () => {
    expect(periodEnd('2026-01-31', 'MONTH')).toBe('2026-02-28');
    expect(periodEnd('2028-01-31', 'MONTH')).toBe('2028-02-29');
    expect(periodEnd('2026-12-15', 'MONTH')).toBe('2027-01-15');
    expect(periodEnd('2028-02-29', 'YEAR')).toBe('2029-02-28');
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
  });

  it('prorates an upgrade by the day', () => {
    const p = prorate(3_000, 9_000, '2026-04-01', '2026-05-01', '2026-04-16');
    expect(p).toEqual({ daysLeft: 15, periodDays: 30, credit: 1_500, charge: 4_500, net: 3_000 });
  });

  it('gives a net credit on downgrade', () => {
    expect(prorate(9_000, 3_000, '2026-04-01', '2026-05-01', '2026-04-16').net).toBe(-3_000);
    expect(() => prorate(1, 1, '2026-04-01', '2026-05-01', '2026-05-01')).toThrow();
  });

  it('applies coupons within their duration', () => {
    const c = { kind: 'PERCENT' as const, value: 2_500, durationCycles: 2 };
    expect(couponDiscount(10_000, c, 0)).toBe(2_500);
    expect(couponDiscount(10_000, c, 2)).toBe(0);
    expect(couponDiscount(1_000, { kind: 'FIXED', value: 5_000, durationCycles: null }, 99)).toBe(1_000);
  });

  it('applies credit after discount', () => {
    expect(invoiceTotals(10_000, 2_000, 3_000)).toEqual({ subtotal: 10_000, discount: 2_000, creditApplied: 3_000, due: 5_000, creditLeft: 0 });
    expect(invoiceTotals(1_000, 0, 3_000)).toEqual({ subtotal: 1_000, discount: 0, creditApplied: 1_000, due: 0, creditLeft: 2_000 });
  });

  it('caps percent coupons', () => {
    expect(createCouponSchema.safeParse({ code: 'C1', kind: 'PERCENT', value: 12_000, durationCycles: null, maxRedemptions: 1 }).success).toBe(false);
  });
});
