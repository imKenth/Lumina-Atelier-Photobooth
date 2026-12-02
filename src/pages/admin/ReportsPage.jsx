import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BarChart3, Download, Printer, RefreshCw } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader } from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

function ReportTable({ title, columns, rows, emptyMessage }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-sm font-bold text-[#064E3B]">{title}</h2>
      </div>
      {!rows?.length ? (
        <EmptyState title={emptyMessage} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="bg-slate-50/70 text-[10px] font-semibold text-slate-500 uppercase">
              <tr>
                {columns.map((column) => <th key={column.label} className="px-4 py-2.5">{column.label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, index) => (
                <tr key={row.id ?? row.jobCode ?? index} className="align-top">
                  {columns.map((column) => (
                    <td key={column.label} className="px-4 py-3 text-slate-700">
                      {column.render ? column.render(row) : (row[column.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function ReportsPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [appliedFilter, setAppliedFilter] = useState({});

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      if (!dbBridge.isAvailable()) {
        setReport(null);
        return;
      }
      setReport(await dbBridge.getReports(appliedFilter));
    } catch (err) {
      toast.error(err.message || 'Failed to load operational reports.');
    } finally {
      setLoading(false);
    }
  }, [appliedFilter]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const applyFilter = () => {
    if (startDate && endDate && startDate > endDate) {
      toast.error('Start date cannot be after end date.');
      return;
    }
    setAppliedFilter({ startDate, endDate });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const result = await dbBridge.exportReportCsv(appliedFilter);
      if (result?.canceled) return;
      toast.success(`Operational report exported to ${result.path}`);
    } catch (err) {
      toast.error(err.message || 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  const summary = report?.summary || {};
  return (
    <div className="space-y-5">
      <PageHeader
        title="Operational Reports"
        subtitle="Customer, event, photo session, and print activity from SQLite"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={loadReports} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
            <Button size="sm" onClick={exportCsv} disabled={exporting || !report}>
              <Download className="h-4 w-4" /> {exporting ? 'Exporting...' : 'Export CSV'}
            </Button>
          </div>
        }
      />

      <Card className="flex flex-wrap items-end gap-3 p-3.5">
        <div>
          <label htmlFor="report-start" className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">From</label>
          <input id="report-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs" />
        </div>
        <div>
          <label htmlFor="report-end" className="mb-1 block text-[10px] font-semibold uppercase text-slate-500">To</label>
          <input id="report-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs" />
        </div>
        <Button size="sm" onClick={applyFilter}>Apply date range</Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setStartDate('');
            setEndDate('');
            setAppliedFilter({});
          }}
        >
          All dates
        </Button>
        <span className="ml-auto text-[11px] text-slate-400">
          {report?.range?.filtered
            ? `${report.range.startDate || 'Beginning'} — ${report.range.endDate || 'Today'}`
            : 'All dates'}
        </span>
      </Card>

      {loading && !report ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading operational reports...</Card>
      ) : !report ? (
        <Card><EmptyState icon={BarChart3} title="Reports are unavailable" description="Open this page in the Lumina desktop app to load database reports." /></Card>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Customers', summary.totalCustomers],
              ['Events', summary.totalEvents],
              ['Photo Sessions', summary.totalSessions],
              ['Photos Captured', summary.totalPhotos],
              ['Print Jobs', summary.totalPrintJobs],
              ['Completed Prints', summary.completedPrintJobs],
              ['Failed Prints', summary.failedPrintJobs],
              ['Completed Copies', summary.completedCopies],
            ].map(([label, value]) => (
              <Card key={label} className="p-4">
                <p className="text-[11px] font-semibold uppercase text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-bold text-[#064E3B]">{Number(value || 0).toLocaleString()}</p>
              </Card>
            ))}
          </div>

          <ReportTable
            title="Customer Report"
            emptyMessage="No customers in this date range"
            rows={report.customers}
            columns={[
              { label: 'Customer', key: 'name' },
              { label: 'Phone', key: 'phone' },
              { label: 'Email', key: 'email' },
              { label: 'Address', key: 'address' },
              { label: 'Events', key: 'eventCount' },
              { label: 'Photo Sessions', key: 'sessionCount' },
              { label: 'Registered', render: (row) => formatDate(row.createdAt) },
            ]}
          />
          <ReportTable
            title="Event Report"
            emptyMessage="No events in this date range"
            rows={report.events}
            columns={[
              { label: 'Event', key: 'eventName' },
              { label: 'Type', key: 'eventType' },
              { label: 'Customer', key: 'customerName' },
              { label: 'Date', render: (row) => formatDate(row.eventDate) },
              { label: 'Location', key: 'location' },
              { label: 'Status', key: 'status' },
              { label: 'Sessions', key: 'sessionCount' },
            ]}
          />
          <ReportTable
            title="Photo Session Report"
            emptyMessage="No photo sessions in this date range"
            rows={report.sessions}
            columns={[
              { label: 'Session ID', key: 'sessionCode' },
              { label: 'Customer', key: 'customerName' },
              { label: 'Event', key: 'eventName' },
              { label: 'Template', key: 'templateName' },
              { label: 'Session Date', render: (row) => formatDate(row.sessionDate) },
              { label: 'Photos', key: 'photoCount' },
              { label: 'Status', key: 'status' },
            ]}
          />
          <ReportTable
            title="Print History Report"
            emptyMessage="No print jobs in this date range"
            rows={report.printJobs}
            columns={[
              { label: 'Job ID', key: 'jobCode' },
              { label: 'Customer', key: 'customerName' },
              { label: 'Event', key: 'eventName' },
              { label: 'Session', key: 'sessionCode' },
              { label: 'Printer', key: 'printerName' },
              { label: 'Format / Paper', render: (row) => `${row.imageFormat || '—'} · ${row.paperSize || '—'}` },
              { label: 'Copies', key: 'copies' },
              { label: 'Date', render: (row) => formatDate(row.createdAt) },
              { label: 'Status / Error', render: (row) => <span className={row.status === 'Failed' ? 'text-rose-600' : ''}>{row.status}{row.errorMessage ? `: ${row.errorMessage}` : ''}</span> },
            ]}
          />
          <ReportTable
            title="Printer Usage"
            emptyMessage="No printer usage in this date range"
            rows={report.printsByPrinter}
            columns={[
              { label: 'Printer', key: 'printerName' },
              { label: 'Jobs', key: 'jobs' },
              { label: 'Completed Jobs', key: 'completedJobs' },
              { label: 'Completed Copies', key: 'copies' },
            ]}
          />
          <ReportTable
            title="Print Activity by Date"
            emptyMessage="No print activity in this date range"
            rows={report.printDates}
            columns={[
              { label: 'Date', key: 'date' },
              { label: 'Total Jobs', key: 'jobs' },
              { label: 'Completed Jobs', key: 'completedJobs' },
              { label: 'Failed Jobs', key: 'failedJobs' },
              { label: 'Completed Copies', key: 'copies' },
            ]}
          />
        </>
      )}
    </div>
  );
}
