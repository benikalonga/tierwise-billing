import { z } from 'zod';
import { applyBps } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

export const INTERVALS = ['MONTH', 'YEAR'] as const;
export type Interval = (typeof INTERVALS)[number];

const DAY = 86_400_000;
const parse = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fmt = (t: number) => new Date(t).toISOString().slice(0, 10);

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to) - parse(from)) / DAY);
}

/** End of a billing period (exclusive), clamping the day for short months (Jan 31 + 1 month = Feb 28/29). */
export function periodEnd(start: string, interval: Interval): string {
  const d = new Date(parse(start));
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear() + (interval === 'YEAR' ? 1 : 0), d.getUTCMonth() + (interval === 'MONTH' ? 1 : 0), 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return fmt(target.getTime());
}

export interface Proration {
  daysLeft: number;
  periodDays: number;
  credit: number;
  charge: number;
  net: number;
}

/**
 * Day-accurate proration for a plan change on `changeDate` within [start, end).
 * The unused part of the old price is credited, the remaining part of the new price is charged.
 */
export function prorate(oldPrice: number, newPrice: number, start: string, end: string, changeDate: string): Proration {
  const periodDays = daysBetween(start, end);
  const daysLeft = daysBetween(changeDate, end);
  if (periodDays <= 0) throw new RangeError('empty billing period');
  if (daysLeft <= 0 || daysLeft > periodDays) throw new RangeError('change date must fall inside the current period');
  const credit = Math.round((oldPrice * daysLeft) / periodDays);
  const charge = Math.round((newPrice * daysLeft) / periodDays);
  return { daysLeft, periodDays, credit, charge, net: charge - credit };
}

export type CouponKind = 'PERCENT' | 'FIXED';
export interface Coupon {
  kind: CouponKind;
  /** Basis points for PERCENT, minor units for FIXED. */
  value: number;
  /** Number of invoices the coupon applies to; null = forever. */
  durationCycles: number | null;
}

export function couponDiscount(amount: number, coupon: Coupon | null, cyclesUsed: number): number {
  if (!coupon) return 0;
  if (coupon.durationCycles !== null && cyclesUsed >= coupon.durationCycles) return 0;
  const raw = coupon.kind === 'PERCENT' ? applyBps(amount, coupon.value) : coupon.value;
  return Math.min(amount, raw);
}

export interface InvoiceTotals {
  subtotal: number;
  discount: number;
  creditApplied: number;
  due: number;
  creditLeft: number;
}

/** Build an invoice: discount first, then account credit, never below zero. */
export function invoiceTotals(subtotal: number, discount: number, credit: number): InvoiceTotals {
  const afterDiscount = Math.max(0, subtotal - discount);
  const creditApplied = Math.min(afterDiscount, Math.max(0, credit));
  return { subtotal, discount: Math.min(subtotal, discount), creditApplied, due: afterDiscount - creditApplied, creditLeft: credit - creditApplied };
}

export const publishPlanSchema = z.object({ code: codeSchema, interval: z.enum(INTERVALS), price: z.number().int().min(0), tier: z.number().int().min(1).max(9) });
export const createCouponSchema = z
  .object({ code: codeSchema, kind: z.enum(['PERCENT', 'FIXED']), value: z.number().int().positive(), durationCycles: z.number().int().min(1).max(36).nullable(), maxRedemptions: z.number().int().min(1).max(100_000) })
  .refine((c) => c.kind !== 'PERCENT' || c.value <= 10_000, { message: 'Percent coupons are at most 100 %', path: ['value'] });
export const startSchema = z.object({ id: idSchema, customerCode: codeSchema, planCode: codeSchema, startDate: isoDateSchema, couponCode: codeSchema.nullable().default(null) });
export const changePlanSchema = z.object({ subscriptionId: idSchema, planCode: codeSchema, changeDate: isoDateSchema });
export const cancelSchema = z.object({ subscriptionId: idSchema });
export const renewalRunSchema = z.object({ asOf: isoDateSchema });
