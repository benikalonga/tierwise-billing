import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useSyncState } from '../hooks/useSyncState';
import { syncManager } from '../sync/manager';

export interface NavItem {
  to: string;
  label: string;
  icon: string;
  primary?: boolean;
}

interface Props {
  title: string;
  scope: string;
  nav: NavItem[];
  children: ReactNode;
}

function SyncBadge() {
  const { state, pending, issues } = useSyncState();
  const label = state === 'offline' ? 'Offline' : state === 'syncing' ? 'Syncing' : state === 'error' ? 'Retry' : 'Synced';
  return (
    <button type="button" className={`sync sync-${state}`} onClick={() => syncManager.kick()} aria-label="Sync now">
      {label}
      {pending > 0 && <i>{pending} queued</i>}
      {issues > 0 && <i className="bad">{issues} failed</i>}
    </button>
  );
}

/** Slim icon rail with captions on wide screens; turns into a bottom bar on phones. */
export function Layout({ title, scope, nav, children }: Props) {
  return (
    <div className="shell">
      <nav className="rail chrome" aria-label="Main">
        <img className="logo" src="/icon.svg" alt={title} width={36} height={36} />
        {nav.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'}>
            <span className="ico" aria-hidden>{n.icon}</span>
            <small>{n.label}</small>
          </NavLink>
        ))}
      </nav>
      <div className="main">
        <header className="bar chrome">
          <h1 className="title">{title}</h1>
          <span className="scope">{scope}</span>
          <SyncBadge />
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}
