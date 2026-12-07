import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { INTERVALS, formatMinor, toMinor, type Interval } from '@tierwise/shared';
import { Card, Empty, Field, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useScope } from '../hooks/useScope';
import { queue } from '../sync/queue';

export function Catalog() {
  const { hasRole } = useScope();
  const plans = useLiveQuery(() => db.plans.orderBy('tier').toArray(), [], []);
  const coupons = useLiveQuery(() => db.coupons.toArray(), [], []);
  const [p, setP] = useState({ code: '', interval: 'MONTH' as Interval, price: '', tier: '1' });
  const [c, setC] = useState({ code: '', kind: 'PERCENT' as 'PERCENT' | 'FIXED', value: '', cycles: '3', max: '100' });

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    const data = { code: p.code, interval: p.interval, price: toMinor(p.price, 'USD'), tier: Number(p.tier) };
    await queue('plan', 'publish', data, { table: 'plans', row: { id: p.code, ...data, active: true } });
    setP({ ...p, code: '', price: '' });
  };
  const create = async (e: FormEvent) => {
    e.preventDefault();
    const value = c.kind === 'PERCENT' ? Math.round(Number(c.value) * 100) : toMinor(c.value, 'USD');
    const data = { code: c.code, kind: c.kind, value, durationCycles: c.cycles ? Number(c.cycles) : null, maxRedemptions: Number(c.max) };
    await queue('coupon', 'create', data, { table: 'coupons', row: { id: c.code, ...data, redemptions: 0 } });
    setC({ ...c, code: '', value: '' });
  };

  return (
    <>
      <Card title="Plan catalogue">
        {plans.length === 0 ? <Empty>No plans synced.</Empty> : (
          <div className="plan-grid">
            {plans.map((pl) => (
              <div className="plan" key={pl.id}>
                <span className="muted">Tier {pl.tier} · per {pl.interval.toLowerCase()}</span>
                <h3>{pl.code} <PendingTag pending={pl._pending} /></h3>
                <span className="price">{formatMinor(pl.price, 'USD')}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Coupons">
        {coupons.length === 0 ? <Empty>No coupons.</Empty> : (
          <table>
            <thead><tr><th>Code</th><th>Discount</th><th>Duration</th><th className="num">Redeemed</th></tr></thead>
            <tbody>{coupons.map((cp) => (
              <tr key={cp.id}><td>{cp.code}</td><td>{cp.kind === 'PERCENT' ? `${cp.value / 100} %` : formatMinor(cp.value, 'USD')}</td><td>{cp.durationCycles ? `${cp.durationCycles} invoices` : 'forever'}</td><td className="num">{cp.redemptions}/{cp.maxRedemptions}</td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
      {hasRole('PRICING') && (
        <div className="grid">
          <Card title="Publish a plan">
            <form className="form" onSubmit={publish}>
              <Field label="Code" hint="Plans are immutable: reprice by publishing a new code."><input value={p.code} onChange={(e) => setP({ ...p, code: e.target.value.toUpperCase() })} required pattern="[A-Z0-9][A-Z0-9_\-]{0,31}" /></Field>
              <div className="form-row">
                <Field label="Interval"><select value={p.interval} onChange={(e) => setP({ ...p, interval: e.target.value as Interval })}>{INTERVALS.map((i) => <option key={i}>{i}</option>)}</select></Field>
                <Field label="Price"><input inputMode="decimal" value={p.price} onChange={(e) => setP({ ...p, price: e.target.value })} required /></Field>
                <Field label="Tier"><input type="number" min={1} max={9} value={p.tier} onChange={(e) => setP({ ...p, tier: e.target.value })} /></Field>
              </div>
              <button className="primary">Publish</button>
            </form>
          </Card>
          <Card title="Create a coupon">
            <form className="form" onSubmit={create}>
              <Field label="Code"><input value={c.code} onChange={(e) => setC({ ...c, code: e.target.value.toUpperCase() })} required /></Field>
              <div className="form-row">
                <Field label="Kind"><select value={c.kind} onChange={(e) => setC({ ...c, kind: e.target.value as 'PERCENT' | 'FIXED' })}><option>PERCENT</option><option>FIXED</option></select></Field>
                <Field label={c.kind === 'PERCENT' ? 'Percent' : 'Amount'}><input inputMode="decimal" value={c.value} onChange={(e) => setC({ ...c, value: e.target.value })} required /></Field>
              </div>
              <div className="form-row">
                <Field label="Invoices (empty = forever)"><input type="number" min={1} max={36} value={c.cycles} onChange={(e) => setC({ ...c, cycles: e.target.value })} /></Field>
                <Field label="Max redemptions"><input type="number" min={1} value={c.max} onChange={(e) => setC({ ...c, max: e.target.value })} /></Field>
              </div>
              <button className="primary">Create</button>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
