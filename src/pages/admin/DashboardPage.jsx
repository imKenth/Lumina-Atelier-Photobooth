import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BookUser,
  Calendar,
  Camera,
  Images,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  StatCard,
} from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

function dateKey(date) {
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function rangeForPreset(preset) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'today') return { startDate: dateKey(start), endDate: dateKey(start) };
  if (preset === 'thisWeek') {
    const weekday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - weekday);
  } else if (preset === 'thisMonth') {
    start.setDate(1);
  } else if (preset === 'thisYear') {
    start.setMonth(0, 1);
  } else {
    return {};
  }
  return { startDate: dateKey(start), endDate: dateKey(now) };
}

function RecentList({ title, icon: Icon, rows, empty, renderRow, onViewAll }) {
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-[#059669]" />
          <h2 className="text-sm font-bold text-[#064E3B]">{title}</h2>
        </div>
        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="cursor-pointer text-xs font-semibold text-[#059669] hover:underline"
          >
            View all →
          </button>
        )}
      </div>
      {!rows?.length ? (
        <EmptyState icon={Icon} title={empty} />
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between gap-3 py-2.5">
              {renderRow(row)}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [preset, setPreset] = useState('thisMonth');
  const [startDate, setStartDate] = useState(() => rangeForPreset('thisMonth').startDate);
  const [endDate, setEndDate] = useState(() => rangeForPreset('thisMonth').endDate);
  const [filter, setFilter] = useState(() => rangeForPreset('thisMonth'));

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    try {
      if (!dbBridge.isAvailable()) {
        setMetrics(null);
        return;
      }
      setMetrics(await dbBridge.getDashboardMetrics(filter));
    } catch (err) {
      toast.error(err.message || 'Failed to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  const selectPreset = (value) => {
    setPreset(value);
    if (value !== 'custom') {
      const range = rangeForPreset(value);
      setStartDate(range.startDate);
      setEndDate(range.endDate);
      setFilter(range);
    }
  };

  const applyCustomRange = () => {
    if (startDate && endDate && startDate > endDate) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    setFilter({ startDate, endDate });
  };

  const stats = metrics || {};
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Overview"
        subtitle="Operational activity from the studio database"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={loadMetrics} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/admin/events')}>
              <Calendar className="h-4 w-4" /> Manage Events
            </Button>
            <Button variant="gold" size="sm" onClick={() => navigate('/booth')}>
              <Camera className="h-4 w-4" /> Launch Photobooth
            </Button>
          </div>
        }
      />

      <Card className="flex flex-wrap items-center gap-3 p-3.5">
        <label className="text-xs font-semibold text-slate-600" htmlFor="dashboard-range">
          Date range
        </label>
        <select
          id="dashboard-range"
          value={preset}
          onChange={(event) => selectPreset(event.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
        >
          <option value="today">Today</option>
          <option value="thisWeek">This week</option>
          <option value="thisMonth">This month</option>
          <option value="thisYear">This year</option>
          <option value="custom">Custom</option>
        </select>
        {preset === 'custom' && (
          <>
            <input
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
            />
            <input
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
            />
            <Button size="sm" onClick={applyCustomRange}>Apply</Button>
          </>
        )}
      </Card>

      {loading && !metrics ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading dashboard data...</Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Total Customers" value={(stats.totalCustomers || 0).toLocaleString()} icon={BookUser} accent="emerald" />
          <StatCard label="Total Events" value={(stats.totalEvents || 0).toLocaleString()} icon={Calendar} accent="gold" />
          <StatCard label="Photo Sessions" value={(stats.totalSessions || 0).toLocaleString()} icon={Camera} accent="emerald" />
          <StatCard label="Photos Captured" value={(stats.totalPhotos || 0).toLocaleString()} icon={Images} accent="gold" />
          <StatCard label="Completed Print Jobs" value={(stats.completedPrintJobs || 0).toLocaleString()} sub={`${(stats.totalCopiesPrinted || 0).toLocaleString()} completed copies`} icon={Printer} accent="emerald" />
          <StatCard label="Failed Print Jobs" value={(stats.failedPrintJobs || 0).toLocaleString()} sub={`${(stats.totalPrintJobs || 0).toLocaleString()} print jobs in range`} icon={Printer} accent="gold" />
        </div>
      )}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-bold text-[#064E3B]">Quick Actions</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'New Event', desc: 'Configure event details', icon: Calendar, to: '/admin/events' },
            { label: 'Manage Templates', desc: 'Edit photo layouts', icon: Images, to: '/admin/templates' },
            { label: 'Add Customer', desc: 'Register customer details', icon: BookUser, to: '/admin/customers' },
            { label: 'View Reports', desc: 'Operational reports', icon: BarChart3, to: '/admin/reports' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => navigate(item.to)}
                className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-left transition hover:border-[#059669]/30 hover:bg-emerald-50/70"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#064E3B] text-white">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-[#0F172A]">{item.label}</span>
                  <span className="block truncate text-[11px] text-slate-500">{item.desc}</span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <RecentList
          title="Recent Customers"
          icon={BookUser}
          rows={stats.recentCustomers}
          empty="No customers in this date range"
          onViewAll={() => navigate('/admin/customers')}
          renderRow={(row) => (
            <div>
              <p className="text-xs font-semibold text-[#0F172A]">{row.name}</p>
              <p className="text-[11px] text-slate-400">{row.email || row.phone || 'No contact details'}</p>
            </div>
          )}
        />
        <RecentList
          title="Recent Events"
          icon={Calendar}
          rows={stats.recentEvents}
          empty="No events in this date range"
          onViewAll={() => navigate('/admin/events')}
          renderRow={(row) => (
            <>
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">{row.eventName}</p>
                <p className="text-[11px] text-slate-400">{row.customer?.name || 'No customer'} · {row._count?.sessions || 0} session(s)</p>
              </div>
              <Badge variant={row.status === 'Active' ? 'emerald' : 'gold'}>{row.status}</Badge>
            </>
          )}
        />
        <RecentList
          title="Recent Photo Sessions"
          icon={Camera}
          rows={stats.recentSessions}
          empty="No photo sessions in this date range"
          onViewAll={() => navigate('/admin/sessions')}
          renderRow={(row) => (
            <>
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">{row.sessionCode} · {row.template?.name || 'Template'}</p>
                <p className="text-[11px] text-slate-400">{row.customer?.name || 'Walk-in'} · {row.event?.eventName || 'No event'} · {row.totalPhotos} photo(s)</p>
              </div>
              <Badge variant={row.sessionStatus === 'Completed' ? 'emerald' : 'gold'}>{row.sessionStatus}</Badge>
            </>
          )}
        />
        <RecentList
          title="Recent Print Jobs"
          icon={Printer}
          rows={stats.recentPrintJobs}
          empty="No print jobs in this date range"
          onViewAll={() => navigate('/admin/print-history')}
          renderRow={(row) => (
            <>
              <div>
                <p className="text-xs font-semibold text-[#0F172A]">{row.jobCode} · {row.printerName}</p>
                <p className="text-[11px] text-slate-400">{row.session?.customer?.name || 'Walk-in'} · {row.copies} copy/copies · {row.paperSize}</p>
              </div>
              <Badge variant={row.status === 'Completed' ? 'emerald' : row.status === 'Failed' ? 'rose' : 'gold'}>{row.status}</Badge>
            </>
          )}
        />
      </div>
    </div>
  );
}
