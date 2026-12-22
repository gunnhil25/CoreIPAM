import React, { useState } from 'react';
import { Lock, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export const LoginPage: React.FC = () => {
  const { needsSetup, login, setup } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (needsSetup) {
        await setup({
          username,
          password,
          email: email || undefined,
          full_name: fullName || undefined,
        });
      } else {
        await login(username, password);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg)] text-[var(--fg)]">
      <div className="w-full max-w-sm rounded-2xl border bg-[var(--surface)] shadow-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-indigo-500 flex items-center justify-center text-white font-bold text-sm shadow-sm">
            IP
          </div>
          <div>
            <h1 className="text-base font-semibold leading-none tracking-tight">CoreIPAM</h1>
            <p className="text-xs text-[var(--fg-muted)] mt-1">
              {needsSetup ? 'Create initial admin account' : 'Sign in to continue'}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-[var(--fg-muted)]">Username</span>
            <input
              required
              autoFocus
              minLength={needsSetup ? 3 : 1}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={needsSetup ? 'admin' : 'Enter username'}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
            />
          </label>

          {needsSetup && (
            <>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Full Name (optional)</span>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Homelab Admin"
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
                />
              </label>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Email (optional)</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@home.lan"
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="text-[var(--fg-muted)]">Password</span>
            <input
              required
              type="password"
              minLength={needsSetup ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={needsSetup ? 'Minimum 8 characters' : 'Enter password'}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50 transition-colors"
          >
            {needsSetup ? <UserPlus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {submitting
              ? needsSetup
                ? 'Creating account...'
                : 'Signing in...'
              : needsSetup
                ? 'Create Admin Account'
                : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
