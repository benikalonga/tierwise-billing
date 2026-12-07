import type { Table } from 'dexie';
import type { CouponKind, Interval } from '@tierwise/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Plan extends Pending { id: string; code: string; interval: Interval; price: number; tier: number; active: boolean }
export interface CouponRow extends Pending { id: string; code: string; kind: CouponKind; value: number; durationCycles: number | null; maxRedemptions: number; redemptions: number }
export interface Subscription extends Pending { id: string; customerCode: string; planCode: string; couponCode: string | null; couponCyclesUsed: number; periodStart: string; periodEnd: string; status: 'ACTIVE' | 'CANCELLING' | 'ENDED'; pendingCharge: number; customerCredit: number }
export interface Invoice { id: string; number: string; subscriptionId: string; customerCode: string; planCode: string; periodStart: string; subtotal: number; discount: number; creditApplied: number; due: number; issuedOn: string }

class TierwiseDb extends BaseDb {
  declare plans: Table<Plan, string>;
  declare coupons: Table<CouponRow, string>;
  declare subscriptions: Table<Subscription, string>;
  declare invoices: Table<Invoice, string>;

  constructor() {
    super('tierwise');
    this.version(1).stores({
      ...BASE_STORES,
      plans: 'id, tier',
      coupons: 'id',
      subscriptions: 'id, customerCode, status, periodEnd',
      invoices: 'id, subscriptionId, customerCode, issuedOn',
    });
  }
}

export const db = new TierwiseDb();

export const ENTITY_TABLES: Record<string, string> = {
  plan: 'plans',
  coupon: 'coupons',
  subscription: 'subscriptions',
  invoice: 'invoices',
};
