import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, TOKEN_KEY } from '../api/client';
import { AuthStatus, TokenResponse, User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authEnabled: boolean;
  needsSetup: boolean;
  login: (username: string, password: string) => Promise<void>;
  setup: (data: { username: string; password: string; email?: string; full_name?: string }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  authEnabled: true,
  needsSetup: false,
  login: async () => {},
  setup: async () => {},
  logout: () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);

  const loadSession = useCallback(async () => {
    try {
      const status = await api.get<AuthStatus>('/auth/status');
      setAuthEnabled(status.auth_enabled);
      setNeedsSetup(status.needs_setup);

      if (!status.auth_enabled) {
        const me = await api.get<User>('/auth/me');
        setUser(me);
        return;
      }

      if (status.needs_setup) {
        localStorage.removeItem(TOKEN_KEY);
        setUser(null);
        return;
      }

      const token = localStorage.getItem(TOKEN_KEY);
      if (token) {
        try {
          const me = await api.get<User>('/auth/me');
          setUser(me);
        } catch {
          localStorage.removeItem(TOKEN_KEY);
          setUser(null);
        }
      } else {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession().catch(() => setLoading(false));
  }, [loadSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('coreipam:unauthorized', onUnauthorized);
    return () => window.removeEventListener('coreipam:unauthorized', onUnauthorized);
  }, []);

  const login = async (username: string, password: string) => {
    const res = await api.post<TokenResponse>('/auth/login', { username, password });
    localStorage.setItem(TOKEN_KEY, res.access_token);
    setUser(res.user);
    setNeedsSetup(false);
  };

  const setup = async (data: { username: string; password: string; email?: string; full_name?: string }) => {
    const res = await api.post<TokenResponse>('/auth/setup', data);
    localStorage.setItem(TOKEN_KEY, res.access_token);
    setUser(res.user);
    setNeedsSetup(false);
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, authEnabled, needsSetup, login, setup, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
