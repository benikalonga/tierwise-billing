import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { useScope } from './hooks/useScope';
import { Catalog } from './pages/Catalog';
import { Invoices } from './pages/Invoices';
import { Settings } from './pages/Settings';
import { Subscriptions } from './pages/Subscriptions';
import { SyncIssues } from './pages/SyncIssues';

const NAV: NavItem[] = [
  { to: '/', label: 'Subs', icon: '↻' },
  { to: '/catalog', label: 'Plans', icon: '≣' },
  { to: '/invoices', label: 'Invoices', icon: '¤' },
  { to: '/device', label: 'Device', icon: '⚙' },
];

export function App() {
  const { code } = useScope();
  return (
    <Layout title="Tierwise" scope={code} nav={NAV}>
      <Routes>
        <Route path="/" element={<Subscriptions />} />
        <Route path="/catalog" element={<Catalog />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/device" element={<><SyncIssues /><Settings /></>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
