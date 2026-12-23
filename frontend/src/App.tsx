import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { TopologyPage } from './pages/TopologyPage';
import { SubnetsPage } from './pages/SubnetsPage';
import { SubnetDetailPage } from './pages/SubnetDetailPage';
import { IPGridsPage } from './pages/IPGridsPage';
import { IPAddressesPage } from './pages/IPAddressesPage';
import { DevicesPage } from './pages/DevicesPage';
import { LinksPage } from './pages/LinksPage';
import { VLANsPage } from './pages/VLANsPage';
import { RacksPage } from './pages/RacksPage';
import { WirelessPage } from './pages/WirelessPage';
import { VPNsPage } from './pages/VPNsPage';
import { SitesPage } from './pages/SitesPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading, authEnabled } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-xs text-[var(--fg-muted)]">
        Loading CoreIPAM...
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
    <AuthProvider>
      <RequireAuth>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="topology" element={<TopologyPage />} />
              <Route path="subnets" element={<SubnetsPage />} />
              <Route path="subnets/:id" element={<SubnetDetailPage />} />
              <Route path="grids" element={<IPGridsPage />} />
              <Route path="ips" element={<IPAddressesPage />} />
              <Route path="devices" element={<DevicesPage />} />
              <Route path="links" element={<LinksPage />} />
              <Route path="vlans" element={<VLANsPage />} />
              <Route path="racks" element={<RacksPage />} />
              <Route path="wireless" element={<WirelessPage />} />
              <Route path="vpns" element={<VPNsPage />} />
              <Route path="sites" element={<SitesPage />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </RequireAuth>
    </AuthProvider>
  </ThemeProvider>
);

export default App;
