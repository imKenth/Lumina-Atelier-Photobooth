import { useEffect, useState } from 'react';
import { Link, Navigate, Outlet } from 'react-router-dom';
import { dbBridge } from '../../services/databaseBridge.js';

export function ProtectedAdminRoute({ children }) {
  // 'checking' | 'authed' | 'unauthed' | 'desktop-required'
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    let active = true;
    async function checkAuth() {
      if (!dbBridge.isAvailable()) {
        // Browser previews must never grant administrator access. Administrative
        // authentication requires the Electron desktop runtime.
        if (active) setStatus('desktop-required');
        return;
      }
      try {
        const res = await dbBridge.getSession();
        if (active) {
          setStatus(res?.authenticated ? 'authed' : 'unauthed');
        }
      } catch {
        if (active) setStatus('unauthed');
      }
    }
    checkAuth();
    return () => {
      active = false;
    };
  }, []);

  if (status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8F7] text-sm font-semibold text-[#064E3B]">
        Verifying studio session...
      </div>
    );
  }

  if (status === 'desktop-required') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F8F7] p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h1 className="text-lg font-bold text-[#064E3B]">Desktop application required</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Administrator access is only available in the Lumina Atelier Photobooth desktop
            application. Open the installed app to sign in.
          </p>
          <Link
            to="/booth"
            className="mt-5 inline-flex items-center justify-center rounded-xl bg-[#064E3B] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#053E2F]"
          >
            Return to photobooth
          </Link>
        </div>
      </div>
    );
  }

  if (status === 'unauthed') {
    return <Navigate to="/admin/login" replace />;
  }

  return children || <Outlet />;
}
