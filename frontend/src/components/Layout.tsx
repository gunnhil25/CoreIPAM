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
  Monitor,
  ArrowLeft,
  Eye,
  X,
} from 'lucide-react';
import { ThemeMode, useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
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
      { to: '/users', label: 'Users', icon: Users },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'System', icon: Monitor },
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
  const { theme, setTheme, cycleTheme } = useTheme();
  const { user, authEnabled, activeWorkspace, switchWorkspace, workspaceRevision, logout } = useAuth();
  const location = useLocation();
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

  const ActiveThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  const activeThemeLabel = theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System';

  const renderSidebarContent = (collapsed: boolean, isMobile = false) => (
    <div className="flex flex-col h-full overflow-hidden select-none">
      {/* Brand header + collapse hamburger */}
      {collapsed ? (
        <div className="py-2.5 border-b shrink-0 flex flex-col items-center gap-2">
          <img
            src="/favicon.svg"
            alt="CoreIPAM"
            className="w-7 h-7 rounded-lg shadow-sm shrink-0 scale-105 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
          <button
            type="button"
            onClick={() => setSidebarCollapsed((prev) => !prev)}
            onMouseEnter={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setHoveredTooltip({ label: 'Expand sidebar (Ctrl+B)', top: rect.top + rect.height / 2 });
            }}
            onMouseLeave={() => setHoveredTooltip(null)}
            className="p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 active:scale-95 transition-all"
            title="Expand sidebar (Ctrl+B)"
            aria-label="Expand sidebar"
            aria-expanded={false}
          >
            <AnimatedHamburgerIcon collapsed={true} />
          </button>
        </div>
      ) : (
        <div className="h-14 px-3.5 border-b shrink-0 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/favicon.svg"
              alt="CoreIPAM"
              className="w-7 h-7 rounded-lg shadow-sm shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
            <div className="sidebar-label overflow-hidden whitespace-nowrap max-w-[140px] opacity-100 translate-x-0">
              <div className="text-sm font-semibold leading-none tracking-tight">CoreIPAM</div>
              <div className="text-[10px] text-[var(--fg-muted)] mt-0.5">Network &amp; Topology</div>
            </div>
          </div>
          {isMobile ? (
            <button
              type="button"
              className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition-colors"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              className="p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 active:scale-95 transition-all shrink-0"
              title="Collapse sidebar (Ctrl+B)"
              aria-label="Collapse sidebar"
              aria-expanded={true}
            >
              <AnimatedHamburgerIcon collapsed={false} />
            </button>
          )}
        </div>
      )}

      {/* Search bar */}
      <div className="px-2.5 pt-2.5 pb-1 shrink-0">
        {collapsed ? (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            onMouseEnter={(e) => {
              if (!isMobile) {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredTooltip({ label: 'Search network (Ctrl+K)', top: rect.top + rect.height / 2 });
              }
            }}
            onMouseLeave={() => {
              if (!isMobile) setHoveredTooltip(null);
            }}
            className="w-full flex items-center justify-center py-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 transition-colors"
            title="Search network (Ctrl+K)"
            aria-label="Search network"
          >
            <Search className="w-4 h-4 shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              setSearchOpen(true);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 transition-colors"
            title="Search network (Ctrl+K)"
            aria-label="Search network"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="flex-1 text-left truncate">Search...</span>
            <kbd className="px-1.5 py-0.5 text-[10px] rounded border bg-[var(--surface)] font-mono shrink-0">
              Ctrl K
            </kbd>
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
                        collapsed
                          ? 'max-w-0 opacity-0 -translate-x-2 pointer-events-none'
                          : 'max-w-[150px] opacity-100 translate-x-0'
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

      {/* Footer: 3-way theme toggle + user + meta */}
      <div className="p-2.5 border-t space-y-2.5 shrink-0">
        {collapsed ? (
          <button
            type="button"
            onClick={cycleTheme}
            onMouseEnter={(e) => {
              if (!isMobile) {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoveredTooltip({
                  label: `Theme: ${activeThemeLabel} (click to switch)`,
                  top: rect.top + rect.height / 2,
                });
              }
            }}
            onMouseLeave={() => {
              if (!isMobile) setHoveredTooltip(null);
            }}
            className="w-full flex items-center justify-center py-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40 transition-colors"
            title={`Theme: ${activeThemeLabel} (click to switch)`}
            aria-label={`Theme: ${activeThemeLabel}. Click to cycle theme`}
          >
            <ActiveThemeIcon className="w-4 h-4 shrink-0" />
          </button>
        ) : (
          <div
            role="group"
            aria-label="Theme mode"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl border bg-[var(--surface-2)]/80"
          >
            {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => {
              const active = theme === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  aria-pressed={active}
                  title={`Switch theme to ${label}`}
                  className={`h-7 px-1 rounded-lg inline-flex items-center justify-center gap-1 text-[11px] transition-all active:scale-[0.97] ${
                    active
                      ? 'bg-indigo-500 text-white shadow-sm font-semibold'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)]/60 font-medium'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        {user && (
          <div
            className={`flex items-center transition-all duration-300 ${
              collapsed ? 'justify-center' : 'justify-between gap-2 px-0.5'
            }`}
          >
            <div
              className={`sidebar-label min-w-0 overflow-hidden whitespace-nowrap ${
                collapsed
                  ? 'max-w-0 opacity-0 -translate-x-2 pointer-events-none'
                  : 'max-w-[145px] opacity-100 translate-x-0'
              }`}
            >
              <div className="text-xs font-medium font-mono truncate">{user.username}</div>
              <Badge
                label={user.role}
                tone={user.role === 'admin' ? 'deprecated' : 'static'}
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
          className={`sidebar-label px-0.5 text-[11px] text-[var(--fg-muted)] flex items-center justify-between overflow-hidden whitespace-nowrap ${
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
        className={`hidden md:block shrink-0 border-r bg-[var(--surface)] sticky top-0 h-screen sidebar-spring z-20 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        {renderSidebarContent(sidebarCollapsed, false)}
      </aside>

      {/* Floating tooltip when desktop sidebar is collapsed */}
      {sidebarCollapsed && hoveredTooltip && (
        <div
          className="hidden md:flex fixed left-[76px] z-50 pointer-events-none items-center px-2.5 py-1.5 rounded-lg border bg-[var(--surface)] text-[var(--fg)] text-xs font-medium shadow-lg whitespace-nowrap sidebar-tooltip"
          style={{ top: hoveredTooltip.top }}
        >
          {hoveredTooltip.label}
        </div>
      )}

      {/* Mobile slide-over drawer with smooth fade + slide */}
      <div
        className={`fixed inset-0 z-40 md:hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          mobileOpen
            ? 'opacity-100 pointer-events-auto bg-black/55 backdrop-blur-[2px]'
            : 'opacity-0 pointer-events-none bg-black/0'
        }`}
        onClick={() => setMobileOpen(false)}
        aria-hidden={!mobileOpen}
      >
        <aside
          className={`w-64 h-full bg-[var(--surface)] border-r shadow-2xl sidebar-spring ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {renderSidebarContent(false, true)}
        </aside>
      </div>

      {/* Main content (no horizontal top bar) */}
      <main className="flex-1 p-4 pb-20 md:p-4 md:pb-4 lg:p-6 min-w-0 flex flex-col gap-4">
        {user?.role === 'admin' && activeWorkspace && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-amber-500/40 bg-amber-500/12 text-amber-900 dark:text-amber-200 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Eye className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate">
                Viewing <span className="font-mono font-semibold">@{activeWorkspace.username}</span>&apos;s CoreIPAM
                instance{' '}
                <span className="text-[11px] opacity-80">(admin full-control mode)</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => switchWorkspace(null)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-500/40 bg-[var(--surface)] text-[var(--fg)] font-medium hover:bg-[var(--surface-2)] transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Return to My Instance
            </button>
          </div>
        )}
        <div key={`${location.pathname}:${workspaceRevision}`} className="page-enter flex-1 min-h-0">
          <Outlet />
        </div>
      </main>

      {/* Floating mobile quick-access pill (< md) */}
      <div className="md:hidden fixed bottom-4 left-4 z-30 inline-flex items-center gap-1 p-1 rounded-full border bg-[var(--surface)]/92 backdrop-blur-md shadow-lg">
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="p-2 rounded-full text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition-colors"
          title="Toggle navigation menu"
          aria-label="Toggle navigation menu"
        >
          <AnimatedHamburgerIcon collapsed={!mobileOpen} />
        </button>
        <span className="h-4 w-px bg-[var(--border)]" aria-hidden="true" />
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="p-2 rounded-full text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)] transition-colors"
          title="Search network"
          aria-label="Search network"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
};
