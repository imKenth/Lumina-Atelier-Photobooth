import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Aperture,
  BarChart3,
  BookUser,
  Camera,
  Calendar,
  ChevronLeft,
  FileText,
  GalleryHorizontal,
  Images,
  LayoutDashboard,
  LogOut,
  Printer,
  Settings,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_BRAND } from '../data/sampleData.js';
import { dbBridge } from '../services/databaseBridge.js';

const NAV_SECTIONS = [
  {
    label: 'Overview',
    items: [
      { to: '/admin/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
      { to: '/admin/events', icon: Calendar, label: 'Events' },
    ],
  },
  {
    label: 'Studio',
    items: [
      { to: '/admin/templates', icon: GalleryHorizontal, label: 'Templates' },
      { to: '/admin/sessions', icon: Camera, label: 'Photo Sessions' },
      { to: '/admin/gallery', icon: Images, label: 'Photo Gallery' },
      { to: '/admin/print-history', icon: Printer, label: 'Print History' },
    ],
  },
  {
    label: 'Business',
    items: [
      { to: '/admin/customers', icon: BookUser, label: 'Customers' },
      { to: '/admin/reports', icon: BarChart3, label: 'Reports' },
    ],
  },
  {
    label: 'System',
    items: [
      { to: '/admin/settings', icon: Settings, label: 'Settings' },
    ],
  },
];

export default function AdminLayout() {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [studio, setStudio] = useState({
    businessName: STUDIO_BRAND.name || 'Lumina Atelier',
    activeEventName: STUDIO_BRAND.activeEvent?.name || '',
  });

  useEffect(() => {
    let cancelled = false;
    async function loadStudio() {
      if (!dbBridge.isAvailable()) return;
      try {
        const [settings, events] = await Promise.all([
          dbBridge.getSettings().catch(() => null),
          dbBridge.listEvents().catch(() => []),
        ]);
        if (cancelled) return;
        const activeEvent =
          events.find((eventItem) => eventItem.status === 'Active') ||
          events.find((eventItem) => eventItem.status === 'Upcoming') ||
          events[0];
        setStudio({
          businessName: settings?.businessName || STUDIO_BRAND.name || 'Lumina Atelier',
          activeEventName: activeEvent?.eventName || settings?.eventName || '',
        });
      } catch {
        // keep static brand fallback
      }
    }
    loadStudio();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await dbBridge.logout();
      toast.success('Logged out of admin dashboard.');
      navigate('/admin/login');
    } catch (err) {
      toast.error(err.message || 'Could not close the admin session.');
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F6F8F7] text-[#0F172A]">
      {/* Sidebar */}
      <aside
        className={`flex shrink-0 flex-col border-r border-emerald-950/10 bg-white transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-62'
        }`}
        style={{ width: collapsed ? '4rem' : '15.5rem' }}
      >
        {/* Sidebar Header */}
        <div className="flex items-center gap-3 border-b border-emerald-950/10 px-4 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#064E3B] text-white ring-1 ring-[#C9A227]/40">
            <Aperture className="h-5 w-5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-[#064E3B]">
                {studio.businessName}
              </p>
              <p className="truncate text-[11px] text-slate-500">Admin Dashboard</p>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3">
          {NAV_SECTIONS.map((section) => (
            <div key={section.label} className="mb-2">
              {!collapsed && (
                <p className="mb-1 px-2 text-[10px] font-bold tracking-widest text-slate-400 uppercase">
                  {section.label}
                </p>
              )}
              {section.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-2.5 py-2.5 text-sm font-medium transition ${
                        isActive
                          ? 'bg-emerald-50 text-[#064E3B]'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-[#064E3B]'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-[#064E3B]' : 'text-slate-400'
                          }`}
                        />
                        {!collapsed && <span>{item.label}</span>}
                        {!collapsed && isActive && (
                          <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#C9A227]" />
                        )}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="border-t border-emerald-950/10 px-2 py-3 space-y-1">
          <button
            type="button"
            onClick={() => navigate('/booth')}
            title={collapsed ? 'Go to Photobooth' : undefined}
            className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-emerald-50 hover:text-[#064E3B]"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#C9A227]" />
            {!collapsed && <span>Customer Booth</span>}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? 'Logout' : undefined}
            className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-emerald-950/10 bg-white/90 px-6 py-3.5 backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-500 transition hover:bg-slate-50 hover:text-[#064E3B]"
            aria-label="Toggle sidebar"
          >
            <ChevronLeft
              className={`h-4 w-4 transition-transform duration-200 ${
                collapsed ? 'rotate-180' : ''
              }`}
            />
          </button>

          <div className="flex items-center gap-3">
            <span className="hidden text-xs font-medium text-slate-500 sm:inline">
              Active Event:
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/25 bg-emerald-50 px-3 py-1 text-xs font-semibold text-[#064E3B]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#059669]" />
              {studio.activeEventName || 'No active event'}
            </span>
            <span className="hidden items-center gap-1.5 rounded-full border border-[#C9A227]/30 bg-[#FEF9E7] px-3 py-1 text-xs font-semibold text-[#926B07] sm:inline-flex">
              <FileText className="h-3 w-3" />
              Admin
            </span>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 overflow-auto px-6 py-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
