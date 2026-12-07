import { Router } from 'express';
import { pool } from '../db/pool';
import { ah, ctxOf } from '../http/context';

export const domainRouter = Router();

/** Monthly recurring revenue by plan: yearly plans count 1/12 of their price. */
domainRouter.get(
  '/reports/mrr',
  ah(async (_req, res) => {
    const ctx = ctxOf(res);
    if (!ctx.scopes.length) return res.json({ plans: [], total: 0 });
    const rows = await pool.query(
      `SELECT p.code, p.interval_unit, p.price, COUNT(s.id) AS subs FROM plans p
       LEFT JOIN subscriptions s ON s.plan_code = p.code AND s.status = 'ACTIVE'
       WHERE p.bu IN (?) GROUP BY p.code, p.interval_unit, p.price ORDER BY p.tier, p.code`,
      [ctx.scopes],
    );
    const plans = rows.map((r: Record<string, unknown>) => {
      const monthly = r.interval_unit === 'YEAR' ? Math.round(Number(r.price) / 12) : Number(r.price);
      return { plan: r.code, subscriptions: Number(r.subs), mrr: monthly * Number(r.subs) };
    });
    res.json({ plans, total: plans.reduce((s: number, p: { mrr: number }) => s + p.mrr, 0) });
  }),
);
