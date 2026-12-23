import React, { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Network,
  Globe,
  Grid3X3,
  Hash,
  Server,
  Cable,
  Layers,
  HardDrive,
  Wifi,
  Shield,
  Building2,
  Users,
  Settings,
  LogOut,
  Search,
  Sun,
  Moon,
  Menu,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { Badge } from './Badge';
import { GlobalSearchModal } from './GlobalSearchModal';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true, adminOnly: false },
  { to: '/topology', label: 'Topology', icon: Network, adminOnly: false },
  { to: '/subnets', label: 'Subnets', icon: Globe, adminOnly: false },
  { to: '/grids', label: 'IP Grids', icon: Grid3X3, adminOnly: false },
  { to: '/ips', label: 'IP Addresses', icon: Hash, adminOnly: false },
  { to: '/devices', label: 'Devices', icon: Server, adminOnly: false },
  { to: '/links', label: 'Links', icon: Cable, adminOnly: false },
  { to: '/vlans', label: 'VLANs', icon: Layers, adminOnly: false },
  { to: '/racks', label: 'Racks', icon: HardDrive, adminOnly: false },
  { to: '/wireless', label: 'Wireless', icon: Wifi, adminOnly: false },
  { to: '/vpns', label: 'VPNs', icon: Shield, adminOnly: false },
  { to: '/sites', label: 'Sites', icon: Building2, adminOnly: false },
  { to: '/users', label: 'Users', icon: Users, adminOnly: true },
  { to: '/settings', label: 'Settings', icon: Settings, adminOnly: false },
];

export const Layout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { user, authEnabled, logout } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const SidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 flex items-center justify-between border-b">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-indigo-500 flex items-center justify-center text-white font-bold text-xs shadow-sm">
            IP
          </div>
          <div>
            <div className="text-sm font-semibold leading-none tracking-tight">CoreIPAM</div>
            <div className="text-[10px] text-[var(--fg-muted)] mt-0.5">Network &amp; Topology</div>
          </div>
        </div>
        <button className="lg:hidden p-1 text-[var(--fg-muted)]" onClick={() => setMobileOpen(false)}>
          <X className="w-4 h-4" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
        {NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin').map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                isActive
                  ? 'bg-indigo-500/15 text-indigo-400'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="p-3 border-t space-y-2.5">
        {user && (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium font-mono truncate">{user.username}</div>
              <Badge label={user.role} tone={user.role === 'admin' ? 'deprecated' : user.role === 'editor' ? 'static' : 'neutral'} className="mt-1" />
            </div>
            {authEnabled && (
              <button
                onClick={logout}
                className="p-1.5 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-rose-400 hover:border-rose-500/40 transition-colors"
                title="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="text-[11px] text-[var(--fg-muted)] flex items-center justify-between">
          <span>SQLite · WAL</span>
          <a href="/docs" target="_blank" rel="noreferrer" className="hover:text-indigo-400">
            API Docs
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--fg)]">
      <aside className="hidden lg:block w-56 shrink-0 border-r bg-[var(--surface)] sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden bg-black/60" onClick={() => setMobileOpen(false)}>
          <aside className="w-56 h-full bg-[var(--surface)] border-r" onClick={(e) => e.stopPropagation()}>
            {SidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-4 lg:px-6 border-b bg-[var(--surface)]/80 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1.5 rounded-md hover:bg-[var(--surface-2)]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] w-56 sm:w-72 transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="flex-1 text-left">Search network...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] rounded border bg-[var(--surface)]">Ctrl K</kbd>
            </button>
          </div>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors"
            title="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 p-4 lg:p-6 min-w-0">
          <Outlet />
        </main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
};
