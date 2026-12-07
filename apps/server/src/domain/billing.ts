import {
  cancelSchema,
  changePlanSchema,
  couponDiscount,
  createCouponSchema,
  invoiceTotals,
  periodEnd,
  prorate,
  publishPlanSchema,
  renewalRunSchema,
  startSchema,
  type Coupon,
  type Interval,
} from '@tierwise/shared';
import { randomUUID } from 'node:crypto';
import type { Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

function requireRole(ctx: RequestContext, role: string): void {
  if (!ctx.roles.includes(role)) throw new DomainError(`Requires role ${role}`, 'FORBIDDEN');
}
function bu(ctx: RequestContext): string {
  const b = ctx.scopes[0];
  if (!b) throw new DomainError('Device has no business-unit scope', 'FORBIDDEN');
  return b;
}

interface PlanRow { code: string; bu: string; interval_unit: Interval; price: number; tier: number; active: number }
async function plan(conn: Conn, code: string, unit: string): Promise<PlanRow> {
  const [p] = await conn.query('SELECT * FROM plans WHERE code = ? AND bu = ?', [code, unit]);
  if (!p) throw new NotFoundError(`Plan ${code}`);
  return { ...p, price: Number(p.price) };
}

async function couponOf(conn: Conn, code: string | null): Promise<Coupon | null> {
  if (!code) return null;
  const [c] = await conn.query('SELECT kind, value, duration_cycles FROM coupons WHERE code = ?', [code]);
  return c ? { kind: c.kind, value: Number(c.value), durationCycles: c.duration_cycles } : null;
}

async function credit(conn: Conn, customer: string, unit: string): Promise<number> {
  await conn.query('INSERT IGNORE INTO customer_credit (customer_code, bu, balance) VALUES (?, ?, 0)', [customer, unit]);
  const [c] = await conn.query('SELECT balance FROM customer_credit WHERE customer_code = ? FOR UPDATE', [customer]);
  return Number(c.balance);
}

async function subChange(conn: Conn, id: string): Promise<Change> {
  const [s] = await conn.query('SELECT s.*, c.balance AS credit FROM subscriptions s LEFT JOIN customer_credit c ON c.customer_code = s.customer_code WHERE s.id = ?', [id]);
  if (!s) throw new NotFoundError('Subscription');
  return {
    entity: 'subscription', id, scope: s.bu,
    data: {
      id, customerCode: s.customer_code, planCode: s.plan_code, couponCode: s.coupon_code, couponCyclesUsed: s.coupon_cycles_used,
      periodStart: s.period_start, periodEnd: s.period_end, status: s.status, pendingCharge: Number(s.pending_charge), customerCredit: Number(s.credit ?? 0),
    },
  };
}

/** Issue the invoice for the subscription's current period, then roll the period forward. */
async function invoicePeriod(conn: Conn, subId: string, issuedOn: string): Promise<Change> {
  const [s] = await conn.query('SELECT * FROM subscriptions WHERE id = ? FOR UPDATE', [subId]);
  const p = await plan(conn, s.plan_code, s.bu);
  const coupon = await couponOf(conn, s.coupon_code);
  const discount = couponDiscount(p.price, coupon, s.coupon_cycles_used);
  const available = await credit(conn, s.customer_code, s.bu);
  const totals = invoiceTotals(p.price + Number(s.pending_charge), discount, available);
  const id = randomUUID();
  const number = `${s.bu}-${String(s.period_start).replace(/-/g, '')}-${id.slice(0, 6).toUpperCase()}`;
  await conn.query(
    'INSERT INTO invoices (id, number, bu, subscription_id, customer_code, period_start, subtotal, discount, credit_applied, due, issued_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [id, number, s.bu, subId, s.customer_code, s.period_start, totals.subtotal, totals.discount, totals.creditApplied, totals.due, issuedOn],
  );
  await conn.query('UPDATE customer_credit SET balance = ? WHERE customer_code = ?', [totals.creditLeft, s.customer_code]);
  await conn.query('UPDATE subscriptions SET pending_charge = 0, coupon_cycles_used = coupon_cycles_used + ? WHERE id = ?', [discount > 0 ? 1 : 0, subId]);
  return {
    entity: 'invoice', id, scope: s.bu,
    data: { id, number, subscriptionId: subId, customerCode: s.customer_code, periodStart: s.period_start, planCode: s.plan_code, ...totals, issuedOn },
  };
}

export const billingCommands: CommandRegistry = {
  'plan.publish': async (conn, raw, ctx) => {
    const d = publishPlanSchema.parse(raw);
    requireRole(ctx, 'PRICING');
    const unit = bu(ctx);
    const [existing] = await conn.query('SELECT code FROM plans WHERE code = ?', [d.code]);
    invariant(!existing, `Plan ${d.code} exists; publish a new code instead of repricing live subscriptions`);
    await conn.query('INSERT INTO plans (code, bu, interval_unit, price, tier) VALUES (?, ?, ?, ?, ?)', [d.code, unit, d.interval, d.price, d.tier]);
    return [{ entity: 'plan', id: d.code, scope: unit, data: { id: d.code, ...d, active: true } }];
  },

  'coupon.create': async (conn, raw, ctx) => {
    const d = createCouponSchema.parse(raw);
    requireRole(ctx, 'PRICING');
    const unit = bu(ctx);
    await conn.query('INSERT INTO coupons (code, bu, kind, value, duration_cycles, max_redemptions) VALUES (?, ?, ?, ?, ?, ?)', [d.code, unit, d.kind, d.value, d.durationCycles, d.maxRedemptions]);
    return [{ entity: 'coupon', id: d.code, scope: unit, data: { id: d.code, ...d, redemptions: 0 } }];
  },

  'subscription.start': async (conn, raw, ctx) => {
    const d = startSchema.parse(raw);
    requireRole(ctx, 'BILLING');
    const unit = bu(ctx);
    const p = await plan(conn, d.planCode, unit);
    invariant(p.active, `Plan ${p.code} is retired`);
    const [dup] = await conn.query("SELECT id FROM subscriptions WHERE customer_code = ? AND plan_code = ? AND status <> 'ENDED'", [d.customerCode, d.planCode]);
    invariant(!dup, `${d.customerCode} already subscribes to ${d.planCode}`);
    const changes: Change[] = [];
    if (d.couponCode) {
      const [c] = await conn.query('SELECT * FROM coupons WHERE code = ? AND bu = ? FOR UPDATE', [d.couponCode, unit]);
      if (!c) throw new NotFoundError(`Coupon ${d.couponCode}`);
      invariant(c.redemptions < c.max_redemptions, `Coupon ${d.couponCode} is fully redeemed`);
      await conn.query('UPDATE coupons SET redemptions = redemptions + 1 WHERE code = ?', [d.couponCode]);
      changes.push({ entity: 'coupon', id: c.code, scope: unit, data: { id: c.code, code: c.code, kind: c.kind, value: Number(c.value), durationCycles: c.duration_cycles, maxRedemptions: c.max_redemptions, redemptions: c.redemptions + 1 } });
    }
    await conn.query('INSERT INTO subscriptions (id, bu, customer_code, plan_code, coupon_code, period_start, period_end) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      d.id, unit, d.customerCode, d.planCode, d.couponCode, d.startDate, periodEnd(d.startDate, p.interval_unit),
    ]);
    // Billing is in advance: the first period is invoiced on start.
    changes.push(await invoicePeriod(conn, d.id, d.startDate));
    changes.push(await subChange(conn, d.id));
    return changes;
  },

  'subscription.changePlan': async (conn, raw, ctx) => {
    const d = changePlanSchema.parse(raw);
    requireRole(ctx, 'BILLING');
    const [s] = await conn.query('SELECT * FROM subscriptions WHERE id = ? FOR UPDATE', [d.subscriptionId]);
    if (!s) throw new NotFoundError('Subscription');
    invariant(s.status === 'ACTIVE', 'Only active subscriptions can change plan');
    invariant(s.plan_code !== d.planCode, 'Already on this plan');
    const from = await plan(conn, s.plan_code, s.bu);
    const to = await plan(conn, d.planCode, s.bu);
    invariant(to.active, `Plan ${to.code} is retired`);
    invariant(from.interval_unit === to.interval_unit, 'Switching between monthly and yearly happens at renewal');
    let p;
    try {
      p = prorate(from.price, to.price, s.period_start, s.period_end, d.changeDate);
    } catch (e) {
      throw new DomainError((e as Error).message);
    }
    await conn.query('INSERT INTO plan_changes (subscription_id, from_plan, to_plan, change_date, credit, charge) VALUES (?, ?, ?, ?, ?, ?)', [s.id, from.code, to.code, d.changeDate, p.credit, p.charge]);
    if (p.net >= 0) {
      await conn.query('UPDATE subscriptions SET plan_code = ?, pending_charge = pending_charge + ? WHERE id = ?', [to.code, p.net, s.id]);
    } else {
      await credit(conn, s.customer_code, s.bu);
      await conn.query('UPDATE customer_credit SET balance = balance + ? WHERE customer_code = ?', [-p.net, s.customer_code]);
      await conn.query('UPDATE subscriptions SET plan_code = ? WHERE id = ?', [to.code, s.id]);
    }
    return [await subChange(conn, s.id)];
  },

  'subscription.cancel': async (conn, raw, ctx) => {
    const d = cancelSchema.parse(raw);
    requireRole(ctx, 'BILLING');
    const [s] = await conn.query('SELECT status FROM subscriptions WHERE id = ? FOR UPDATE', [d.subscriptionId]);
    if (!s) throw new NotFoundError('Subscription');
    invariant(s.status === 'ACTIVE', 'Subscription is not active');
    await conn.query("UPDATE subscriptions SET status = 'CANCELLING' WHERE id = ?", [d.subscriptionId]);
    return [await subChange(conn, d.subscriptionId)];
  },

  /** Idempotent: invoices every period that started on or before asOf and has not been invoiced. */
  'renewal.run': async (conn, raw, ctx) => {
    const d = renewalRunSchema.parse(raw);
    requireRole(ctx, 'BILLING');
    const unit = bu(ctx);
    invariant(d.asOf <= new Date().toISOString().slice(0, 10), 'Cannot run renewals for a future date');
    const due = await conn.query("SELECT id FROM subscriptions WHERE bu = ? AND status <> 'ENDED' AND period_end <= ? FOR UPDATE", [unit, d.asOf]);
    const changes: Change[] = [];
    for (const { id } of due) {
      for (let guard = 0; guard < 36; guard++) {
        const [s] = await conn.query('SELECT s.*, p.interval_unit FROM subscriptions s JOIN plans p ON p.code = s.plan_code WHERE s.id = ?', [id]);
        if (s.period_end > d.asOf) break;
        if (s.status === 'CANCELLING') {
          await conn.query("UPDATE subscriptions SET status = 'ENDED' WHERE id = ?", [id]);
          break;
        }
        const next = s.period_end;
        await conn.query('UPDATE subscriptions SET period_start = ?, period_end = ? WHERE id = ?', [next, periodEnd(next, s.interval_unit), id]);
        changes.push(await invoicePeriod(conn, id, d.asOf));
      }
      changes.push(await subChange(conn, id));
    }
    return changes;
  },
};
