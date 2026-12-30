import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Network,
  Globe,
  Grid3X3,
  Hash,
  Server,
  Cpu,
  Database,
  Receipt,
  Bookmark,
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
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { Badge } from './Badge';
import { GlobalSearchModal } from './GlobalSearchModal';

interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    end?: boolean;
    adminOnly?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/topology', label: 'Topology', icon: Network },
    ],
  },
  {
    label: 'Network & IPAM',
    items: [
      { to: '/subnets', label: 'Subnets', icon: Globe },
      { to: '/grids', label: 'IP Grids', icon: Grid3X3 },
      { to: '/ips', label: 'IP Addresses', icon: Hash },
      { to: '/vlans', label: 'VLANs', icon: Layers },
      { to: '/links', label: 'Links', icon: Cable },
      { to: '/wireless', label: 'Wireless', icon: Wifi },
      { to: '/vpns', label: 'VPNs', icon: Shield },
    ],
  },
  {
    label: 'Hardware & DCIM',
    items: [
      { to: '/devices', label: 'Devices', icon: Server },
      { to: '/hardware', label: 'Active Hardware', icon: Cpu },
      { to: '/storage', label: 'Storage & SMART', icon: Database },
      { to: '/racks', label: 'Racks', icon: HardDrive },
      { to: '/sites', label: 'Sites', icon: Building2 },
    ],
  },
  {
    label: 'Ledger & Planning',
    items: [
      { to: '/purchases', label: 'Purchase History', icon: Receipt },
      { to: '/wishlist', label: 'Wishlist', icon: Bookmark },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/users', label: 'Users', icon: Users, adminOnly: true },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const SIDEBAR_STORAGE_KEY = 'coreipam_sidebar_collapsed';

const AnimatedHamburgerIcon: React.FC<{ collapsed: boolean }> = ({ collapsed }) => (
  <span className="relative w-4 h-3.5 flex flex-col justify-between items-start" aria-hidden="true">
    <span
      className={`hamburger-bar block h-[1.75px] rounded-full bg-current ${
        collapsed ? 'w-4 translate-x-0' : 'w-3 translate-x-0'
      }`}
    />
    <span className="hamburger-bar block h-[1.75px] w-4 rounded-full bg-current" />
    <span
      className={`hamburger-bar block h-[1.75px] rounded-full bg-current ${
        collapsed ? 'w-4 translate-x-0' : 'w-2.5 translate-x-0'
      }`}
    />
  </span>
);

export const Layout: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { user, authEnabled, logout } = useAuth();
  const { settings } = useHardwareSettings();
  const location = useLocation();
  const topbarTranslucent = settings.topbar_translucent !== 'false';
  const rawOpacity = Number(settings.topbar_opacity ?? 55);
  const topbarOpacity = Number.isFinite(rawOpacity) ? Math.min(95, Math.max(15, rawOpacity)) : 55;
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // ignore storage errors
    }
    if (!sidebarCollapsed) {
      setHoveredTooltip(null);
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.adminOnly || user?.role === 'admin'),
  })).filter((group) => group.items.length > 0);

  const renderSidebarContent = (collapsed: boolean, isMobile = false) => (
    <div className="flex flex-col h-full overflow-hidden select-none">
      {/* Brand header */}
      <div
        className={`h-14 flex items-center border-b shrink-0 transition-[padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          collapsed ? 'px-0 justify-center' : 'px-4 justify-between'
        }`}
      >
        <div className={`flex items-center min-w-0 ${collapsed ? 'gap-0' : 'gap-2.5'}`}>
          <img
            src="/favicon.svg"
            alt="CoreIPAM"
            className={`w-7 h-7 rounded-lg shadow-sm shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              collapsed ? 'scale-105' : 'scale-100'
            }`}
          />
          <div
            className={`sidebar-label overflow-hidden whitespace-nowrap ${
              collapsed ? 'max-w-0 opacity-0 -translate-x-2 pointer-events-none' : 'max-w-[140px] opacity-100 translate-x-0'
            }`}
          >
            <div className="text-sm font-semibold leading-none tracking-tight">CoreIPAM</div>
            <div className="text-[10px] text-[var(--fg-muted)] mt-0.5">Network &amp; Topology</div>
          </div>
        </div>
        {isMobile && (
          <button
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition-colors"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav
        className="flex-1 overflow-y-auto overflow-x-hidden p-2.5 space-y-3"
        onScroll={() => setHoveredTooltip(null)}
      >
        {visibleNavGroups.map((group, groupIdx) => (
          <div key={group.label} className="space-y-0.5">
            {!collapsed ? (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]/75">
                {group.label}
              </div>
            ) : groupIdx > 0 ? (
              <div className="mx-3 my-1.5 border-t border-[var(--border)]/60" />
            ) : null}
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                onMouseEnter={(e) => {
                  if (collapsed && !isMobile) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredTooltip({ label, top: rect.top + rect.height / 2 });
                  }
                }}
                onMouseLeave={() => {
                  if (collapsed && !isMobile) {
                    setHoveredTooltip(null);
                  }
                }}
                aria-label={collapsed ? label : undefined}
                className={({ isActive }) =>
                  `group relative flex items-center rounded-lg text-[13px] font-medium transition-all duration-200 ${
                    collapsed ? 'px-0 py-2 justify-center' : 'px-3 py-1.5 gap-2.5'
                  } ${
                    isActive
                      ? 'bg-indigo-500/15 text-[var(--accent-fg)]'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`absolute left-0 top-1/2 -translate-y-1/2 w-[3px] rounded-r-full bg-indigo-500 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isActive ? 'h-5 opacity-100 scale-y-100' : 'h-2 opacity-0 scale-y-50'
                      }`}
                    />
                    <span className="w-5 h-5 flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105">
                      <Icon className="w-4 h-4 shrink-0" />
                    </span>
                    <span
                      className={`sidebar-label overflow-hidden whitespace-nowrap ${
                        collapsed ? 'max-w-0 opacity-0 -translate-x-2 pointer-events-none' : 'max-w-[150px] opacity-100 translate-x-0'
                      }`}
                    >
                      {label}
                    </span>
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="p-3 border-t space-y-2.5 shrink-0">
        {user && (
          <div
            className={`flex items-center transition-all duration-300 ${
              collapsed ? 'justify-center' : 'justify-between gap-2'
            }`}
          >
            <div
              className={`sidebar-label min-w-0 overflow-hidden whitespace-nowrap ${
                collapsed ? 'max-w-0 opacity-0 -translate-x-2 pointer-events-none' : 'max-w-[140px] opacity-100 translate-x-0'
              }`}
            >
              <div className="text-xs font-medium font-mono truncate">{user.username}</div>
              <Badge
                label={user.role}
                tone={user.role === 'admin' ? 'deprecated' : user.role === 'editor' ? 'static' : 'neutral'}
                className="mt-1"
              />
            </div>
            {authEnabled && (
              <button
                onClick={logout}
                onMouseEnter={(e) => {
                  if (collapsed && !isMobile) {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredTooltip({ label: `Sign out (${user.username})`, top: rect.top + rect.height / 2 });
                  }
                }}
                onMouseLeave={() => {
                  if (collapsed && !isMobile) setHoveredTooltip(null);
                }}
                className="p-1.5 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-rose-500 hover:border-rose-500/40 transition-colors shrink-0"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
        <div
          className={`sidebar-label text-[11px] text-[var(--fg-muted)] flex items-center justify-between overflow-hidden whitespace-nowrap ${
            collapsed ? 'max-h-0 opacity-0 pointer-events-none !mt-0' : 'max-h-6 opacity-100'
          }`}
        >
          <span>SQLite · WAL</span>
          <a href="/docs" target="_blank" rel="noreferrer" className="hover:text-[var(--accent-fg)] transition-colors">
            API Docs
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--fg)]">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r bg-[var(--surface)] sticky top-0 h-screen sidebar-spring z-20 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-56'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Floating tooltip when desktop sidebar is collapsed */}
      {sidebarCollapsed && hoveredTooltip && (
        <div
          className="hidden lg:flex fixed left-[76px] z-50 pointer-events-none items-center px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-[var(--fg)] text-xs font-medium shadow-lg whitespace-nowrap sidebar-tooltip"
          style={{ top: hoveredTooltip.top }}
        >
          {hoveredTooltip.label}
        </div>
      )}

      {/* Mobile slide-over drawer with smooth fade + slide */}
      <div
        className={`fixed inset-0 z-40 lg:hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          mobileOpen ? 'opacity-100 pointer-events-auto bg-black/55 backdrop-blur-[2px]' : 'opacity-0 pointer-events-none bg-black/0'
        }`}
        onClick={() => setMobileOpen(false)}
        aria-hidden={!mobileOpen}
      >
        <aside
          className={`w-60 h-full bg-[var(--surface)] border-r shadow-2xl sidebar-spring ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {renderSidebarContent(false, true)}
        </aside>
      </div>

      <div className="flex-1 flex flex-col min-w-0">
        <header
          className={`h-14 px-4 lg:px-6 border-b sticky top-0 z-30 flex items-center justify-between gap-3 transition-[background-color,backdrop-filter] duration-200 ${
            topbarTranslucent ? 'backdrop-blur-md backdrop-saturate-150' : ''
          }`}
          style={{
            backgroundColor: topbarTranslucent
              ? `color-mix(in srgb, var(--surface) ${topbarOpacity}%, transparent)`
              : 'var(--surface)',
          }}
        >
          <div className="flex items-center gap-2.5">
            {/* Mobile hamburger */}
            <button
              onClick={() => setMobileOpen((prev) => !prev)}
              className="lg:hidden p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 transition-colors"
              title="Toggle navigation menu"
              aria-label="Toggle navigation menu"
            >
              <AnimatedHamburgerIcon collapsed={!mobileOpen} />
            </button>
            {/* Desktop sidebar collapse/expand hamburger */}
            <button
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              className="hidden lg:inline-flex items-center justify-center p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 active:scale-95 transition-all"
              title={sidebarCollapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!sidebarCollapsed}
            >
              <AnimatedHamburgerIcon collapsed={sidebarCollapsed} />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] w-52 sm:w-72 transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 text-left truncate">Search network...</span>
              <kbd className="hidden sm:inline px-1.5 py-0.5 text-[10px] rounded border bg-[var(--surface)]">Ctrl K</kbd>
            </button>
          </div>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 active:scale-95 transition-all"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 p-4 lg:p-6 min-w-0">
          <div key={location.pathname} className="page-enter h-full">
            <Outlet />
          </div>
        </main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
};
