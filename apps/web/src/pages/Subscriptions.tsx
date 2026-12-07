import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { formatMinor, periodEnd, prorate, type Proration } from '@tierwise/shared';
import { Card, Empty, Field, PendingTag, Tag } from '../components/ui';
import { db, type Plan, type Subscription } from '../db/local';
import { queue, today } from '../sync/queue';

const money = (n: number) => formatMinor(n, 'USD');

export function Subscriptions() {
  const subs = useLiveQuery(() => db.subscriptions.orderBy('periodEnd').toArray(), [], []);
  const plans = useLiveQuery(() => db.plans.orderBy('tier').toArray(), [], []);
  const [asOf, setAsOf] = useState(today());
  const due = subs.filter((s) => s.status !== 'ENDED' && s.periodEnd <= asOf).length;
  return (
    <>
      <div className="page-head">
        <div><h1>Subscriptions</h1><p>Billed in advance. Plan changes are prorated by the day; credits from downgrades are applied to the next invoices.</p></div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void queue('renewal', 'run', { asOf }); }}>
          <input type="date" value={asOf} max={today()} onChange={(e) => setAsOf(e.target.value)} style={{ width: 'auto' }} />
          <button className="primary">Run renewals ({due} due)</button>
        </form>
      </div>
      <Card title="Active book">
        {subs.length === 0 ? <Empty>No subscriptions yet.</Empty> : (
          <ul className="list">{subs.map((s) => <SubRow key={s.id} s={s} plans={plans} />)}</ul>
        )}
      </Card>
      <StartForm plans={plans} />
    </>
  );
}

function SubRow({ s, plans }: { s: Subscription; plans: Plan[] }) {
  const [target, setTarget] = useState('');
  const [date, setDate] = useState(today());
  const current = plans.find((p) => p.code === s.planCode);
  const next = plans.find((p) => p.code === target);
  let preview: Proration | null = null;
  let error = '';
  if (current && next) {
    try {
      if (current.interval !== next.interval) throw new Error('Interval changes happen at renewal');
      preview = prorate(current.price, next.price, s.periodStart, s.periodEnd, date);
    } catch (e) { error = (e as Error).message; }
  }
  const change = () => void queue('subscription', 'changePlan', { subscriptionId: s.id, planCode: target, changeDate: date }).then(() => setTarget(''));
  return (
    <li style={{ display: 'block' }}>
      <div className="spread">
        <div>
          <strong>{s.customerCode}</strong> on <b>{s.planCode}</b> {s.couponCode && <Tag>{s.couponCode}</Tag>} <PendingTag pending={s._pending} />
          <p className="muted">Period {s.periodStart} → {s.periodEnd} · credit {money(s.customerCredit)}{s.pendingCharge ? ` · ${money(s.pendingCharge)} prorated charge on next invoice` : ''}</p>
        </div>
        <div className="row">
          <Tag tone={s.status === 'ACTIVE' ? 'ok' : 'warn'}>{s.status.toLowerCase()}</Tag>
          {s.status === 'ACTIVE' && <button className="small danger" onClick={() => void queue('subscription', 'cancel', { subscriptionId: s.id }, { table: 'subscriptions', row: { ...s, status: 'CANCELLING' } })}>Cancel at period end</button>}
        </div>
      </div>
      {s.status === 'ACTIVE' && (
        <div className="row" style={{ marginTop: '0.5rem' }}>
          <select value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 'auto' }}>
            <option value="">Change plan…</option>
            {plans.filter((p) => p.code !== s.planCode).map((p) => <option key={p.id} value={p.code}>{p.code} ({money(p.price)}/{p.interval.toLowerCase()})</option>)}
          </select>
          {target && <input type="date" value={date} min={s.periodStart} max={s.periodEnd} onChange={(e) => setDate(e.target.value)} style={{ width: 'auto' }} />}
        </div>
      )}
      {preview && (
        <div className="proration" style={{ marginTop: '0.5rem' }}>
          <span>{preview.daysLeft} of {preview.periodDays} days left</span>
          <span>credit unused {s.planCode}: −{money(preview.credit)}</span>
          <span>charge {target}: +{money(preview.charge)}</span>
          <strong>{preview.net >= 0 ? `Charge ${money(preview.net)} on next invoice` : `Credit ${money(-preview.net)} to the account`}</strong>
          <button className="primary" onClick={change}>Confirm change</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </li>
  );
}

function StartForm({ plans }: { plans: Plan[] }) {
  const [f, setF] = useState({ customer: '', plan: '', start: today(), coupon: '' });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = plans.find((x) => x.code === f.plan);
    if (!p) return;
    const id = crypto.randomUUID();
    const data = { id, customerCode: f.customer, planCode: f.plan, startDate: f.start, couponCode: f.coupon || null };
    await queue('subscription', 'start', data, { table: 'subscriptions', row: { ...data, couponCyclesUsed: 0, periodStart: f.start, periodEnd: periodEnd(f.start, p.interval), status: 'ACTIVE', pendingCharge: 0, customerCredit: 0 } });
    setF({ ...f, customer: '', coupon: '' });
  };
  return (
    <Card title="Start a subscription">
      <form className="form" onSubmit={submit}>
        <div className="form-row">
          <Field label="Customer code"><input value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value.toUpperCase() })} placeholder="CUST_0001" required /></Field>
          <Field label="Plan"><select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} required><option value="">Choose…</option>{plans.filter((p) => p.active).map((p) => <option key={p.id}>{p.code}</option>)}</select></Field>
          <Field label="Start date"><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Coupon"><input value={f.coupon} onChange={(e) => setF({ ...f, coupon: e.target.value.toUpperCase() })} /></Field>
        </div>
        <button className="primary">Start and invoice first period</button>
      </form>
    </Card>
  );
}
