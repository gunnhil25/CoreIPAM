import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { HardwareSettingsProvider } from './context/HardwareSettingsContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';

// Lazy-load secondary & heavy routes (especially Topology + ELK) to keep initial LXC page load <80 KB gzipped
const TopologyPage = lazy(() => import('./pages/TopologyPage').then((m) => ({ default: m.TopologyPage })));
const SubnetsPage = lazy(() => import('./pages/SubnetsPage').then((m) => ({ default: m.SubnetsPage })));
const SubnetDetailPage = lazy(() => import('./pages/SubnetDetailPage').then((m) => ({ default: m.SubnetDetailPage })));
const IPGridsPage = lazy(() => import('./pages/IPGridsPage').then((m) => ({ default: m.IPGridsPage })));
const IPAddressesPage = lazy(() => import('./pages/IPAddressesPage').then((m) => ({ default: m.IPAddressesPage })));
const DevicesPage = lazy(() => import('./pages/DevicesPage').then((m) => ({ default: m.DevicesPage })));
const ActiveHardwarePage = lazy(() => import('./pages/ActiveHardwarePage').then((m) => ({ default: m.ActiveHardwarePage })));
const StorageDrivesPage = lazy(() => import('./pages/StorageDrivesPage').then((m) => ({ default: m.StorageDrivesPage })));
const PurchaseHistoryPage = lazy(() => import('./pages/PurchaseHistoryPage').then((m) => ({ default: m.PurchaseHistoryPage })));
const WishlistPage = lazy(() => import('./pages/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const LinksPage = lazy(() => import('./pages/LinksPage').then((m) => ({ default: m.LinksPage })));
const VLANsPage = lazy(() => import('./pages/VLANsPage').then((m) => ({ default: m.VLANsPage })));
const RacksPage = lazy(() => import('./pages/RacksPage').then((m) => ({ default: m.RacksPage })));
const WirelessPage = lazy(() => import('./pages/WirelessPage').then((m) => ({ default: m.WirelessPage })));
const VPNsPage = lazy(() => import('./pages/VPNsPage').then((m) => ({ default: m.VPNsPage })));
const SitesPage = lazy(() => import('./pages/SitesPage').then((m) => ({ default: m.SitesPage })));
const UsersPage = lazy(() => import('./pages/UsersPage').then((m) => ({ default: m.UsersPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const PageSkeleton: React.FC = () => (
  <div className="space-y-4">
    <div className="h-7 w-48 rounded-lg bg-[var(--surface-2)] skeleton-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="h-24 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
      <div className="h-24 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
      <div className="h-24 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
    </div>
    <div className="h-64 rounded-xl border bg-[var(--surface)] skeleton-pulse" />
  </div>
);

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading, authEnabled } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-xs text-[var(--fg-muted)]">
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border bg-[var(--surface)] card-elevated">
          <span className="w-2 h-2 rounded-full bg-indigo-500 skeleton-pulse" />
          <span>Loading CoreIPAM...</span>
        </div>
      </div>
    );
  }
  if (authEnabled && !user) {
    return <LoginPage />;
  }
  return <>{children}</>;
};

export const App: React.FC = () => (
  <ThemeProvider>
    <ToastProvider>
      <AuthProvider>
        <RequireAuth>
          <HardwareSettingsProvider>
            <BrowserRouter>
              <Suspense fallback={<PageSkeleton />}>
                <Routes>
                  <Route element={<Layout />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="topology" element={<TopologyPage />} />
                    <Route path="subnets" element={<SubnetsPage />} />
                    <Route path="subnets/:id" element={<SubnetDetailPage />} />
                    <Route path="grids" element={<IPGridsPage />} />
                    <Route path="ips" element={<IPAddressesPage />} />
                    <Route path="devices" element={<DevicesPage />} />
                    <Route path="hardware" element={<ActiveHardwarePage />} />
                    <Route path="storage" element={<StorageDrivesPage />} />
                    <Route path="purchases" element={<PurchaseHistoryPage />} />
                    <Route path="wishlist" element={<WishlistPage />} />
                    <Route path="links" element={<LinksPage />} />
                    <Route path="vlans" element={<VLANsPage />} />
                    <Route path="racks" element={<RacksPage />} />
                    <Route path="wireless" element={<WirelessPage />} />
                    <Route path="vpns" element={<VPNsPage />} />
                    <Route path="sites" element={<SitesPage />} />
                    <Route path="users" element={<UsersPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </Suspense>
            </BrowserRouter>
          </HardwareSettingsProvider>
        </RequireAuth>
      </AuthProvider>
    </ToastProvider>
  </ThemeProvider>
);

export default App;
