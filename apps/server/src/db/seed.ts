import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** A three-tier monthly catalogue and one yearly plan for business unit BU_01. */
const PLANS = [
  { code: 'STARTER_M', interval: 'MONTH', price: 1_900, tier: 1 },
  { code: 'TEAM_M', interval: 'MONTH', price: 4_900, tier: 2 },
  { code: 'SCALE_M', interval: 'MONTH', price: 12_900, tier: 3 },
  { code: 'TEAM_Y', interval: 'YEAR', price: 49_000, tier: 2 },
];

async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const p of PLANS) {
      await conn.query("INSERT IGNORE INTO plans (code, bu, interval_unit, price, tier) VALUES (?, 'BU_01', ?, ?, ?)", [p.code, p.interval, p.price, p.tier]);
      await emit(conn, [{ entity: 'plan', id: p.code, scope: 'BU_01', data: { id: p.code, ...p, active: true } }]);
    }
    await conn.query("INSERT IGNORE INTO coupons (code, bu, kind, value, duration_cycles, max_redemptions) VALUES ('WELCOME25', 'BU_01', 'PERCENT', 2500, 3, 100)");
    await emit(conn, [{ entity: 'coupon', id: 'WELCOME25', scope: 'BU_01', data: { id: 'WELCOME25', code: 'WELCOME25', kind: 'PERCENT', value: 2500, durationCycles: 3, maxRedemptions: 100, redemptions: 0 } }]);
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
