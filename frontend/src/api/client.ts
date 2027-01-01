const BASE = '/api/v1';
export const TOKEN_KEY = 'coreipam-token';
export const WORKSPACE_USER_KEY = 'coreipam-workspace-user';

function getActiveWorkspaceHeader(path: string): Record<string, string> {
  if (path.startsWith('/auth') || path.startsWith('/users')) {
    return {};
  }
  try {
    const raw = sessionStorage.getItem(WORKSPACE_USER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { id?: unknown };
    if (typeof parsed?.id === 'number' && Number.isFinite(parsed.id) && parsed.id > 0) {
      return { 'X-Workspace-User-Id': String(parsed.id) };
    }
  } catch {
    // ignore storage/parse errors
  }
  return {};
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...getActiveWorkspaceHeader(path),
    ...((init?.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  });

  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/setup' && path !== '/auth/register') {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(WORKSPACE_USER_KEY);
    window.dispatchEvent(new Event('coreipam:unauthorized'));
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore json parse error
    }
    throw new Error(message);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body !== undefined ? JSON.stringify(body) : undefined }),
  del: <T = void>(path: string) => request<T>(path, { method: 'DELETE' }),
  download: async (path: string, fallbackFilename: string): Promise<void> => {
    const token = localStorage.getItem(TOKEN_KEY);
    const headers: Record<string, string> = {
      ...getActiveWorkspaceHeader(path),
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}${path}`, { headers });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(WORKSPACE_USER_KEY);
      window.dispatchEvent(new Event('coreipam:unauthorized'));
    }
    if (!res.ok) {
      let message = `Download failed (${res.status})`;
      try {
        const body = await res.json();
        if (body?.detail) message = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      } catch {
        // ignore
      }
      throw new Error(message);
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || fallbackFilename;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
};
