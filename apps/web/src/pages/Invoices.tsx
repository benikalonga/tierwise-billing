import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { formatMinor } from '@tierwise/shared';
import { Card, Empty, Stat } from '../components/ui';
import { db } from '../db/local';
import { apiGet } from '../sync/api';

const money = (n: number) => formatMinor(n, 'USD');

export function Invoices() {
  const invoices = useLiveQuery(() => db.invoices.orderBy('issuedOn').reverse().toArray(), [], []);
  const [mrr, setMrr] = useState<{ total: number } | null>(null);
  useEffect(() => { apiGet<{ total: number }>('/reports/mrr').then(setMrr, () => setMrr(null)); }, []);
  const billed = invoices.reduce((s, i) => s + i.due, 0);
  return (
    <>
      <div className="stats">
        <Stat label="MRR (online)" value={mrr ? money(mrr.total) : '—'} />
        <Stat label="Invoices" value={invoices.length} />
        <Stat label="Amount due" value={money(billed)} />
        <Stat label="Discounts" value={money(invoices.reduce((s, i) => s + i.discount, 0))} />
      </div>
      <Card title="Issued invoices">
        {invoices.length === 0 ? <Empty>No invoices yet.</Empty> : (
          <table>
            <thead><tr><th>Number</th><th>Customer</th><th>Plan</th><th>Period</th><th className="num">Subtotal</th><th className="num">Discount</th><th className="num">Credit</th><th className="num">Due</th></tr></thead>
            <tbody>{invoices.map((i) => (
              <tr key={i.id}><td className="mono">{i.number}</td><td>{i.customerCode}</td><td>{i.planCode}</td><td>{i.periodStart}</td><td className="num">{money(i.subtotal)}</td><td className="num">{money(i.discount)}</td><td className="num">{money(i.creditApplied)}</td><td className="num"><b>{money(i.due)}</b></td></tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}
