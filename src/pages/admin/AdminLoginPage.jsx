import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aperture, Eye, EyeOff, Lock, Shield, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_BRAND } from '../../data/sampleData.js';
import { dbBridge } from '../../services/databaseBridge.js';

export default function AdminLoginPage() {
  const navigate = useNavigate();
  const [checkingSetup, setCheckingSetup] = useState(true);
  const [needsInitialSetup, setNeedsInitialSetup] = useState(false);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;
    async function checkAdmin() {
      try {
        if (dbBridge.isAvailable()) {
          const [sessionRes, adminRes] = await Promise.all([
            dbBridge.getSession(),
            dbBridge.hasAdmin(),
          ]);
          if (!mounted) return;
          if (sessionRes?.authenticated) {
            navigate('/admin/dashboard', { replace: true });
            return;
          }
          setNeedsInitialSetup(!adminRes?.hasAdmin);
        }
      } catch (err) {
        console.warn('Auth check failed:', err);
      } finally {
        if (mounted) setCheckingSetup(false);
      }
    }
    checkAdmin();
    return () => {
      mounted = false;
    };
  }, [navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');

    if (!username.trim() || !password.trim()) {
      setError('Please enter your username and password.');
      return;
    }

    setLoading(true);
    try {
      if (!dbBridge.isAvailable()) {
        toast.error('SQLite authentication requires the Electron desktop runtime.');
        setLoading(false);
        return;
      }

      const res = await dbBridge.login({ username: username.trim(), password });
      if (res?.success) {
        toast.success(`Welcome back, ${res.user?.name || 'Studio Admin'}.`);
        navigate('/admin/dashboard');
      } else {
        setError(res?.error || 'Invalid username or password.');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleInitialSetup = async (e) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await dbBridge.setupAdmin({
        name: name.trim(),
        username: username.trim(),
        password,
      });
      if (res?.success) {
        toast.success('Administrator account created in SQLite!');
        navigate('/admin/dashboard');
      } else {
        setError(res?.error || 'Could not create administrator account.');
      }
    } catch (err) {
      setError(err.message || 'Setup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#064E3B] via-[#053E2F] to-[#022C22] p-6">
      <div className="w-full max-w-md">
        <div className="rounded-3xl border border-white/15 bg-white p-8 shadow-2xl">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#064E3B] text-white shadow-md ring-2 ring-[#C9A227]/40">
              {needsInitialSetup ? (
                <UserPlus className="h-7 w-7 text-[#D4AF37]" />
              ) : (
                <Aperture className="h-7 w-7 text-[#D4AF37]" />
              )}
            </div>
            <h1 className="mt-4 text-xl font-bold text-[#064E3B]">{STUDIO_BRAND.name}</h1>
            <p className="mt-1 text-xs text-slate-500">
              {needsInitialSetup
                ? 'Initial Setup • Create Administrator Account'
                : 'Admin Portal • Authorized Studio Staff Only'}
            </p>
          </div>

          {checkingSetup ? (
            <div className="py-10 text-center text-xs font-semibold text-slate-500">
              Checking studio database...
            </div>
          ) : needsInitialSetup ? (
            <form onSubmit={handleInitialSetup} className="mt-6 space-y-4">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Administrator Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Studio Manager"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. studioadmin"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Password (min 6 characters)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 pr-11 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Confirm Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#064E3B] py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#065F46] disabled:opacity-60"
              >
                <Shield className="h-4 w-4" />
                {loading ? 'Creating Account...' : 'Create Admin Account'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              {error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Username
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  autoComplete="username"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 pr-11 text-sm text-[#0F172A] placeholder-slate-400 focus:border-[#059669] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#064E3B] py-3 text-sm font-bold text-white shadow-md transition hover:bg-[#065F46] disabled:opacity-60"
              >
                <Lock className="h-4 w-4" />
                {loading ? 'Signing in...' : 'Sign In to Dashboard'}
              </button>
            </form>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Shield className="h-3.5 w-3.5 text-[#059669]" />
              Bcrypt + SQLite Auth
            </span>
            <button
              type="button"
              onClick={() => navigate('/booth')}
              className="cursor-pointer font-medium text-[#059669] hover:underline"
            >
              ← Return to Booth
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
