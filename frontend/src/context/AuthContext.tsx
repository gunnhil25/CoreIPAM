import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, TOKEN_KEY, WORKSPACE_USER_KEY } from '../api/client';
import { AuthStatus, TokenResponse, User, WorkspaceTarget } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authEnabled: boolean;
  needsSetup: boolean;
  allowRegistration: boolean;
  activeWorkspace: WorkspaceTarget | null;
  workspaceRevision: number;
  login: (username: string, password: string) => Promise<void>;
  setup: (data: { username: string; password: string; email?: string; full_name?: string }) => Promise<void>;
  register: (data: {
    username: string;
    password: string;
    email?: string;
    full_name?: string;
    seed_mode?: 'clean' | 'demo';
  }) => Promise<void>;
  updateProfile: (data: { full_name?: string | null; email?: string | null }) => Promise<User>;
  applyTokenResponse: (res: TokenResponse) => void;
  switchWorkspace: (target: WorkspaceTarget | null) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  authEnabled: true,
  needsSetup: false,
  allowRegistration: false,
  activeWorkspace: null,
  workspaceRevision: 0,
  login: async () => {},
  setup: async () => {},
  register: async () => {},
  updateProfile: async () => {
    throw new Error('AuthProvider not mounted');
  },
  applyTokenResponse: () => {},
  switchWorkspace: () => {},
  logout: () => {},
});

function readStoredWorkspace(): WorkspaceTarget | null {
  try {
    const raw = sessionStorage.getItem(WORKSPACE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorkspaceTarget;
    if (parsed && typeof parsed.id === 'number' && typeof parsed.username === 'string') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceTarget | null>(readStoredWorkspace);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);

  const clearWorkspaceSelection = useCallback(() => {
    try {
      sessionStorage.removeItem(WORKSPACE_USER_KEY);
    } catch {
      // ignore
    }
    setActiveWorkspace(null);
  }, []);

  const loadSession = useCallback(async () => {
    try {
      const status = await api.get<AuthStatus>('/auth/status');
      setAuthEnabled(status.auth_enabled);
      setNeedsSetup(status.needs_setup);
      setAllowRegistration(Boolean(status.allow_registration));

      if (!status.auth_enabled) {
        const me = await api.get<User>('/auth/me');
        setUser(me);
        clearWorkspaceSelection();
        return;
      }

      if (status.needs_setup) {
        localStorage.removeItem(TOKEN_KEY);
        clearWorkspaceSelection();
        setUser(null);
        return;
      }

      const token = localStorage.getItem(TOKEN_KEY);
      if (token) {
        try {
          const me = await api.get<User>('/auth/me');
          setUser(me);
          const storedWs = readStoredWorkspace();
          if (me.role !== 'admin' || (storedWs && storedWs.id === me.id)) {
            clearWorkspaceSelection();
          }
        } catch {
          localStorage.removeItem(TOKEN_KEY);
          clearWorkspaceSelection();
          setUser(null);
        }
      } else {
        clearWorkspaceSelection();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, [clearWorkspaceSelection]);

  useEffect(() => {
    loadSession().catch(() => setLoading(false));
  }, [loadSession]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearWorkspaceSelection();
      setUser(null);
    };
    window.addEventListener('coreipam:unauthorized', onUnauthorized);
    return () => window.removeEventListener('coreipam:unauthorized', onUnauthorized);
  }, [clearWorkspaceSelection]);

  const applyTokenResponse = useCallback((res: TokenResponse) => {
    localStorage.setItem(TOKEN_KEY, res.access_token);
    setUser(res.user);
    setNeedsSetup(false);
  }, []);

  const switchWorkspace = useCallback(
    (target: WorkspaceTarget | null) => {
      if (!target || !user || user.role !== 'admin' || target.id === user.id) {
        clearWorkspaceSelection();
      } else {
        try {
          sessionStorage.setItem(WORKSPACE_USER_KEY, JSON.stringify(target));
        } catch {
          // ignore
        }
        setActiveWorkspace(target);
      }
      setWorkspaceRevision((rev) => rev + 1);
    },
    [clearWorkspaceSelection, user]
  );

  const login = async (username: string, password: string) => {
    const res = await api.post<TokenResponse>('/auth/login', { username, password });
    clearWorkspaceSelection();
    applyTokenResponse(res);
    setWorkspaceRevision((rev) => rev + 1);
  };

  const setup = async (data: { username: string; password: string; email?: string; full_name?: string }) => {
    const res = await api.post<TokenResponse>('/auth/setup', data);
    clearWorkspaceSelection();
    applyTokenResponse(res);
    setAllowRegistration(false);
    setWorkspaceRevision((rev) => rev + 1);
  };

  const register = async (data: {
    username: string;
    password: string;
    email?: string;
    full_name?: string;
    seed_mode?: 'clean' | 'demo';
  }) => {
    const res = await api.post<TokenResponse>('/auth/register', data);
    clearWorkspaceSelection();
    applyTokenResponse(res);
    setWorkspaceRevision((rev) => rev + 1);
  };

  const updateProfile = async (data: { full_name?: string | null; email?: string | null }): Promise<User> => {
    const updated = await api.put<User>('/auth/me', data);
    setUser(updated);
    return updated;
  };

  const logout = () => {
    localStorage.removeItem(TOKEN_KEY);
    clearWorkspaceSelection();
    setUser(null);
    setWorkspaceRevision((rev) => rev + 1);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authEnabled,
        needsSetup,
        allowRegistration,
        activeWorkspace,
        workspaceRevision,
        login,
        setup,
        register,
        updateProfile,
        applyTokenResponse,
        switchWorkspace,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
