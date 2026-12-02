import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { dbBridge } from '../../services/databaseBridge.js';

export function ProtectedAdminRoute({ children }) {
  const [status, setStatus] = useState('checking'); // 'checking' | 'authed' | 'unauthed'

  useEffect(() => {
    let active = true;
    async function checkAuth() {
      if (!dbBridge.isAvailable()) {
        // Browser preview fallback
        if (active) setStatus('authed');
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

  if (status === 'unauthed') {
    return <Navigate to="/admin/login" replace />;
  }

  return children || <Outlet />;
}
