import { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Eye, Play, Printer, Search } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge, Button, Card, EmptyState, Modal, PageHeader } from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

const SESSION_STATUSES = ['Active', 'Completed', 'Abandoned'];

export default function SessionsPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [customerId, setCustomerId] = useState('');
  const [eventId, setEventId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selected, setSelected] = useState(null);
  const [photoPreviews, setPhotoPreviews] = useState([]);
  const [loadingPreviews, setLoadingPreviews] = useState(false);
  const [resumingSessionId, setResumingSessionId] = useState(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      if (!dbBridge.isAvailable()) {
        setSessions([]);
        return;
      }
      const [rows, customerRows, eventRows] = await Promise.all([
        dbBridge.listSessions({
          limit: 1000,
          search,
          status,
          customerId,
          eventId,
          startDate,
          endDate,
        }),
        dbBridge.listCustomers(),
        dbBridge.listEvents(),
      ]);
      setSessions(rows);
      setCustomers(customerRows);
      setEvents(eventRows);
    } catch (err) {
      toast.error(err.message || 'Failed to load photo sessions.');
    } finally {
      setLoading(false);
    }
  }, [search, status, customerId, eventId, startDate, endDate]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const visibleSessions = useMemo(() => sessions, [sessions]);
  const interruptedCount = useMemo(
    () => visibleSessions.filter((session) => session.interrupted).length,
    [visibleSessions]
  );

  const openDetails = async (session) => {
    setSelected(session);
    setPhotoPreviews([]);
    setLoadingPreviews(true);
    try {
      const previews = await Promise.all(
        (session.photos || []).map(async (photo) => {
          const [original, edited] = await Promise.all([
            dbBridge.readImage(photo.originalPath),
            photo.editedPath ? dbBridge.readImage(photo.editedPath) : Promise.resolve(null),
          ]);
          return { ...photo, originalDataUrl: original?.dataUrl || null, editedDataUrl: edited?.dataUrl || null };
        })
      );
      setPhotoPreviews(previews);
    } catch (err) {
      toast.error(err.message || 'Could not load stored photos.');
    } finally {
      setLoadingPreviews(false);
    }
  };

  const handleResumeSession = async () => {
    if (!selected?.interrupted || resumingSessionId) return;
    setResumingSessionId(selected.id);
    try {
      const recovery = await dbBridge.resumeSession(selected.id);
      setSelected(null);
      navigate('/booth/camera', { state: { resumeSession: recovery } });
    } catch (error) {
      toast.error(error.message || 'This interrupted session could not be resumed.');
    } finally {
      setResumingSessionId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Photo Sessions" subtitle={`${visibleSessions.length} session(s) matching the current filters`} />
      {interruptedCount > 0 && (
        <Card className="border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          {interruptedCount} active session(s) were left from a previous app run or have been inactive for at least 24 hours. Their captured photos are preserved; review the session details before resuming.
        </Card>
      )}
      <Card className="flex flex-wrap items-center gap-3 p-3.5">
        <div className="flex min-w-[220px] flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search session, customer, event, or template..." className="w-full bg-transparent text-xs focus:outline-none" />
        </div>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          <option value="all">All statuses</option>
          {SESSION_STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select value={customerId} onChange={(event) => setCustomerId(event.target.value)} className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          <option value="">All customers</option>
          {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
        </select>
        <select value={eventId} onChange={(event) => setEventId(event.target.value)} className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          <option value="">All events</option>
          {events.map((event) => <option key={event.id} value={event.id}>{event.eventName}</option>)}
        </select>
        <input aria-label="Sessions from date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs" />
        <input aria-label="Sessions to date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="rounded-xl border border-slate-200 px-2.5 py-2 text-xs" />
        <Button variant="outline" size="sm" onClick={loadSessions} disabled={loading}>Refresh</Button>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading photo sessions...</Card>
      ) : !visibleSessions.length ? (
        <Card><EmptyState icon={Camera} title="No photo sessions found" description="Captured sessions will appear here with their photos, selected template, and print history." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Session</th><th className="px-4 py-3">Customer / Event</th><th className="px-4 py-3">Template</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Photos</th><th className="px-4 py-3">Print Jobs</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleSessions.map((session) => (
                  <tr key={session.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3 font-mono font-semibold text-[#064E3B]">{session.sessionCode}</td>
                    <td className="px-4 py-3"><p className="font-semibold">{session.customer?.name || 'Walk-in'}</p><p className="text-slate-400">{session.event?.eventName || 'No event'}</p></td>
                    <td className="px-4 py-3">{session.template?.name || 'Template'}</td>
                    <td className="px-4 py-3">{new Date(session.startedAt).toLocaleString()}</td>
                    <td className="px-4 py-3">{session.photos?.length ?? session.totalPhotos}</td>
                    <td className="px-4 py-3">{session.printJobs?.length || 0}</td>
                    <td className="px-4 py-3"><Badge variant={session.sessionStatus === 'Completed' ? 'emerald' : 'gold'}>{session.interrupted ? 'Interrupted · Active' : session.sessionStatus}</Badge></td>
                    <td className="px-4 py-3 text-right"><Button variant="outline" size="sm" onClick={() => openDetails(session)}><Eye className="h-3.5 w-3.5" /> View</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title={`Session · ${selected?.sessionCode || ''}`} maxWidth="max-w-4xl">
        {selected && (
          <div className="space-y-5">
            <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-400">Customer</p><p className="font-semibold">{selected.customer?.name || 'Walk-in'}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-400">Event</p><p className="font-semibold">{selected.event?.eventName || 'No event'}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-400">Template</p><p className="font-semibold">{selected.template?.name || 'Template'}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-slate-400">Started</p><p className="font-semibold">{new Date(selected.startedAt).toLocaleString()}</p></div>
            </div>
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B]"><Camera className="h-4 w-4" /> Captured photos and compositions</h3>
              {loadingPreviews ? <p className="py-4 text-center text-xs text-slate-500">Loading photos...</p> : photoPreviews.length === 0 ? <p className="text-xs text-slate-400">No photo records are associated with this session.</p> : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {photoPreviews.map((photo) => (
                    <div key={photo.id} className="space-y-2 rounded-xl border border-slate-100 p-2">
                      <p className="text-[11px] font-semibold text-slate-600">Shot #{photo.photoOrder + 1} · {photo.imageFormat || 'Image'}</p>
                      {photo.originalDataUrl ? <img src={photo.originalDataUrl} alt={`Original shot ${photo.photoOrder + 1}`} className="max-h-60 w-full rounded-lg bg-slate-50 object-contain" /> : <p className="rounded-lg bg-slate-50 p-5 text-center text-xs text-rose-600">Original image missing</p>}
                      {photo.editedDataUrl && <div><p className="mb-1 text-[10px] font-semibold uppercase text-slate-400">Composition</p><img src={photo.editedDataUrl} alt={`Edited composition ${photo.photoOrder + 1}`} className="max-h-60 w-full rounded-lg bg-slate-50 object-contain" /></div>}
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-[#064E3B]"><Printer className="h-4 w-4" /> Print jobs</h3>
              {!selected.printJobs?.length ? <p className="text-xs text-slate-400">No print jobs for this session.</p> : (
                <div className="space-y-2">{selected.printJobs.map((job) => <div key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-xs"><span><strong>{job.jobCode}</strong> · {job.printerName} · {job.paperSize} · {job.copies} copy/copies · {job.imageFormat || '—'}</span><Badge variant={job.status === 'Completed' ? 'emerald' : job.status === 'Failed' ? 'rose' : 'gold'}>{job.status}</Badge>{job.errorMessage && <p className="w-full text-rose-600">{job.errorMessage}</p>}</div>)}</div>
              )}
            </section>
            {selected.interrupted && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="max-w-xl text-xs text-amber-900">
                  Resume reopens this same active session and restores only validated original photos. Missing or damaged files will block recovery.
                </p>
                <Button
                  onClick={handleResumeSession}
                  disabled={resumingSessionId === selected.id}
                >
                  <Play className="h-4 w-4" />
                  {resumingSessionId === selected.id ? 'Validating photos…' : 'Resume session'}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
