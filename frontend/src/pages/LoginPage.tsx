import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Monitor, Moon, Sun, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ThemeMode, useTheme } from '../context/ThemeContext';

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'System', icon: Monitor },
];

export const LoginPage: React.FC = () => {
  const { needsSetup, allowRegistration, login, setup, register } = useAuth();
  const { theme, setTheme } = useTheme();
  const [registerMode, setRegisterMode] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [seedDemo, setSeedDemo] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isCreatingAccount = needsSetup || (allowRegistration && registerMode);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (isCreatingAccount && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      if (needsSetup) {
        await setup({
          username: username.trim(),
          password,
          email: email.trim() || undefined,
          full_name: fullName.trim() || undefined,
        });
      } else if (allowRegistration && registerMode) {
        await register({
          username: username.trim(),
          password,
          email: email.trim() || undefined,
          full_name: fullName.trim() || undefined,
          seed_mode: seedDemo ? 'demo' : 'clean',
        });
      } else {
        await login(username.trim(), password);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 bg-[var(--bg)] text-[var(--fg)]">
      <div
        role="group"
        aria-label="Theme mode"
        className="absolute top-4 right-4 inline-flex items-center gap-0.5 p-1 rounded-xl border bg-[var(--surface)] shadow-sm"
      >
        {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => {
          const active = theme === mode;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => setTheme(mode)}
              aria-pressed={active}
              title={`Theme: ${label}`}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-2)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="w-full max-w-sm rounded-2xl border bg-[var(--surface)] shadow-2xl p-6 space-y-5 modal-panel-enter">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="CoreIPAM" className="w-9 h-9 rounded-xl shadow-sm shrink-0" />
          <div>
            <h1 className="text-base font-semibold leading-none tracking-tight">CoreIPAM</h1>
            <p className="text-xs text-[var(--fg-muted)] mt-1">
              {needsSetup
                ? 'Create initial admin account'
                : registerMode && allowRegistration
                ? 'Create your isolated CoreIPAM account'
                : 'Sign in to your homelab IPAM'}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-[var(--fg-muted)]">Username</span>
            <input
              required
              autoFocus
              minLength={isCreatingAccount ? 3 : 1}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={needsSetup ? 'admin' : 'Enter username'}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>

          {isCreatingAccount && (
            <>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Full Name (optional)</span>
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Homelab User"
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[var(--fg-muted)]">Email (optional)</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="user@home.lan"
                  className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="text-[var(--fg-muted)]">Password</span>
            <div className="relative mt-1">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                minLength={isCreatingAccount ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isCreatingAccount ? 'Minimum 8 characters' : 'Enter password'}
                className="w-full px-3 py-2 pr-9 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)] hover:text-[var(--fg)]"
                tabIndex={-1}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </label>

          {isCreatingAccount && (
            <label className="block">
              <span className="text-[var(--fg-muted)]">Confirm Password</span>
              <input
                required
                type={showPassword ? 'text' : 'password'}
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat password"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          )}

          {!needsSetup && allowRegistration && registerMode && (
            <label className="flex items-center gap-2 pt-0.5 cursor-pointer text-[var(--fg-muted)]">
              <input
                type="checkbox"
                checked={seedDemo}
                onChange={(e) => setSeedDemo(e.target.checked)}
              />
              <span>Preload sample homelab data in my workspace</span>
            </label>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.99] disabled:opacity-50 transition-all"
          >
            {isCreatingAccount ? <UserPlus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {submitting
              ? isCreatingAccount
                ? 'Creating account...'
                : 'Signing in...'
              : needsSetup
              ? 'Create Admin Account'
              : registerMode && allowRegistration
              ? 'Create Account'
              : 'Sign In'}
          </button>
        </form>

        {!needsSetup && allowRegistration && (
          <div className="pt-2 border-t text-center text-xs text-[var(--fg-muted)]">
            {registerMode ? (
              <button
                type="button"
                onClick={() => {
                  setRegisterMode(false);
                  setError('');
                }}
                className="text-[var(--accent-fg)] hover:underline font-medium"
              >
                Already have an account? Sign in
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setRegisterMode(true);
                  setError('');
                }}
                className="text-[var(--accent-fg)] hover:underline font-medium"
              >
                Don&apos;t have an account? Create one
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
