import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Printer,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  PageHeader,
} from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

const STATUS_VARIANT = {
  Completed: 'emerald',
  Failed: 'rose',
  Printing: 'gold',
  Queued: 'gold',
  Cancelled: 'slate',
};

const STATUS_OPTIONS = ['Completed', 'Failed', 'Printing', 'Queued', 'Cancelled'];

function dateKey(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function PrintHistoryPage() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [detailJob, setDetailJob] = useState(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      if (dbBridge.isAvailable()) {
        const list = await dbBridge.listPrintJobs();
        setJobs(Array.isArray(list) ? list : []);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load print history.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return jobs.filter((job) => {
      const customerName = job.session?.customer?.name || '';
      const eventName = job.session?.event?.eventName || '';
      const matchSearch =
        !query ||
        (job.jobCode || '').toLowerCase().includes(query) ||
        (job.printerName || '').toLowerCase().includes(query) ||
        (job.session?.sessionCode || '').toLowerCase().includes(query) ||
        customerName.toLowerCase().includes(query) ||
        eventName.toLowerCase().includes(query);

      const matchStatus = statusFilter === 'all' || job.status === statusFilter;
      const referenceDate = dateKey(job.completedAt || job.createdAt);
      const matchStart = !startDate || (referenceDate && referenceDate >= startDate);
      const matchEnd = !endDate || (referenceDate && referenceDate <= endDate);
      return matchSearch && matchStatus && matchStart && matchEnd;
    });
  }, [jobs, search, statusFilter, startDate, endDate]);

  const summary = useMemo(() => {
    const completed = jobs.filter((job) => job.status === 'Completed');
    return {
      completedCopies: completed.reduce((sum, job) => sum + Number(job.copies || 1), 0),
      failed: jobs.filter((job) => job.status === 'Failed').length,
      filtered: filtered.length,
    };
  }, [jobs, filtered.length]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Print History"
        subtitle={`${summary.completedCopies} completed copies • ${summary.failed} failed job(s)`}
        actions={
          <Button variant="outline" size="sm" onClick={loadJobs} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        }
      />

      <Card className="flex flex-wrap items-center gap-3 p-3.5">
        <div className="flex min-w-[240px] flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search job, session, customer, event, or printer..."
            className="w-full bg-transparent text-sm text-[#0F172A] placeholder-slate-400 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#0F172A] focus:outline-none"
        >
          <option value="all">All Statuses</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={startDate}
          max={endDate || undefined}
          onChange={(event) => setStartDate(event.target.value)}
          title="Filter from date"
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
        />
        <input
          type="date"
          value={endDate}
          min={startDate || undefined}
          onChange={(event) => setEndDate(event.target.value)}
          title="Filter to date"
          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
        />
        {(search || statusFilter !== 'all' || startDate || endDate) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSearch('');
              setStatusFilter('all');
              setStartDate('');
              setEndDate('');
            }}
          >
            Reset
          </Button>
        )}
        <span className="text-[11px] text-slate-400">
          {summary.filtered} of {jobs.length} job(s)
        </span>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading print jobs...</Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Printer}
            title="No print jobs found"
            description="Completed, queued, cancelled, and failed print jobs appear here with customer and event context."
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1180px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Job / Date</th>
                  <th className="px-4 py-3">Customer / Event</th>
                  <th className="px-4 py-3">Session / Template</th>
                  <th className="px-4 py-3">Printer</th>
                  <th className="px-4 py-3">Image / Print Settings</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Completed</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3.5">
                      <p className="font-mono text-xs font-semibold text-[#064E3B]">{job.jobCode}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {formatDateTime(job.createdAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-[#0F172A]">
                        {job.session?.customer?.name || 'Walk-in Guest'}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {job.session?.event?.eventName || 'No event'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-[#0F172A]">
                        {job.session?.sessionCode || `SES-${job.sessionId}`}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {job.session?.template?.name || 'Template'}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">{job.printerName}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <p>{job.imageFormat || '—'}</p>
                      <p className="text-[11px] text-slate-400">
                        {job.paperSize} • {job.orientation} • <strong>{job.copies}x</strong>
                      </p>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge variant={STATUS_VARIANT[job.status] || 'slate'}>
                        {job.status === 'Completed' && <CheckCircle2 className="mr-1 inline h-3 w-3" />}
                        {job.status === 'Failed' && <AlertCircle className="mr-1 inline h-3 w-3" />}
                        {job.status}
                      </Badge>
                      {job.errorMessage && (
                        <p className="mt-1 max-w-[220px] truncate text-[11px] text-rose-600" title={job.errorMessage}>
                          {job.errorMessage}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {formatDateTime(job.completedAt)}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button variant="outline" size="sm" onClick={() => setDetailJob(job)}>
                        <Eye className="h-3.5 w-3.5" /> Open
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(detailJob)}
        onClose={() => setDetailJob(null)}
        title={`Print Job • ${detailJob?.jobCode || ''}`}
        maxWidth="max-w-2xl"
      >
        {detailJob && (
          <div className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">Status</p>
                <div className="mt-1.5">
                  <Badge variant={STATUS_VARIANT[detailJob.status] || 'slate'}>
                    {detailJob.status}
                  </Badge>
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">Copies</p>
                <p className="mt-1 text-lg font-bold text-[#0F172A]">{detailJob.copies}</p>
                <p className="text-[10px] text-slate-400">
                  {detailJob.paperSize} • {detailJob.orientation}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  <User className="h-3 w-3" /> Customer
                </p>
                <p className="font-semibold text-[#0F172A]">
                  {detailJob.session?.customer?.name || 'Walk-in Guest'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {detailJob.session?.customer?.email ||
                    detailJob.session?.customer?.phone ||
                    'No contact details'}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  <Calendar className="h-3 w-3" /> Session / Event
                </p>
                <p className="font-semibold text-[#0F172A]">
                  {detailJob.session?.sessionCode || `SES-${detailJob.sessionId}`}
                </p>
                <p className="text-[11px] text-slate-500">
                  {detailJob.session?.template?.name || 'Template'} •{' '}
                  {detailJob.session?.event?.eventName || 'No event'}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <p className="mb-2 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                Printer &amp; Image
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <p>
                  <span className="text-slate-400">Printer:</span>{' '}
                  <strong className="text-[#0F172A]">{detailJob.printerName}</strong>
                </p>
                <p>
                  <span className="text-slate-400">Image format:</span>{' '}
                  <strong className="text-[#0F172A]">{detailJob.imageFormat || '—'}</strong>
                </p>
                <p>
                  <span className="text-slate-400">Color:</span>{' '}
                  <strong className="text-[#0F172A]">{detailJob.color ? 'Yes' : 'No'}</strong>
                </p>
                <p>
                  <span className="text-slate-400">Borderless:</span>{' '}
                  <strong className="text-[#0F172A]">{detailJob.borderless ? 'Yes' : 'No'}</strong>
                </p>
              </div>
              <p className="mt-2 break-all font-mono text-[10px] text-slate-500">
                {detailJob.compositionPath || 'No saved composition path'}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  <Clock className="h-3 w-3" /> Created
                </p>
                <p className="text-slate-700">{formatDateTime(detailJob.createdAt)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  <CheckCircle2 className="h-3 w-3" /> Completed
                </p>
                <p className="text-slate-700">{formatDateTime(detailJob.completedAt)}</p>
              </div>
            </div>

            {detailJob.errorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-700">
                <p className="text-[10px] font-semibold tracking-wide uppercase">Error</p>
                <p className="mt-1 whitespace-pre-wrap">{detailJob.errorMessage}</p>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button variant="outline" onClick={() => setDetailJob(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
