import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BookUser,
  Calendar,
  Edit2,
  History,
  Mail,
  MapPin,
  Phone,
  Plus,
  Printer,
  Search,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Modal,
  PageHeader,
} from '../../components/ui/UiComponents.jsx';
import { dbBridge } from '../../services/databaseBridge.js';

const EMPTY_FORM = { name: '', email: '', phone: '', address: '', notes: '' };

export default function CustomersPage() {
  const { confirm, dialog } = useConfirmDialog();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [historyData, setHistoryData] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      if (!dbBridge.isAvailable()) {
        setCustomers([]);
        return;
      }
      setCustomers(await dbBridge.listCustomers(includeArchived));
    } catch (err) {
      toast.error(err.message || 'Failed to load customers.');
    } finally {
      setLoading(false);
    }
  }, [includeArchived]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return customers.filter((customer) =>
      [customer.name, customer.email, customer.phone, customer.address]
        .some((value) => String(value || '').toLowerCase().includes(query))
    );
  }, [customers, search]);

  const openCreate = () => {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (customer) => {
    setEditingCustomer(customer);
    setForm({
      name: customer.name || '',
      email: customer.email || '',
      phone: customer.phone || '',
      address: customer.address || '',
      notes: customer.notes || '',
    });
    setModalOpen(true);
  };

  const openHistory = async (customerId) => {
    setHistoryLoading(true);
    setHistoryData(null);
    try {
      setHistoryData(await dbBridge.getCustomerHistory(customerId));
    } catch (err) {
      toast.error(err.message || 'Could not load customer history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (!form.name.trim()) {
      toast.error('Customer name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editingCustomer) {
        await dbBridge.updateCustomer({ id: editingCustomer.id, ...form });
        toast.success(`Updated customer "${form.name.trim()}".`);
      } else {
        await dbBridge.createCustomer(form);
        toast.success(`Registered customer "${form.name.trim()}".`);
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      toast.error(err.message || 'Could not save customer.');
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (customer) => {
    const archived = Boolean(customer.archivedAt);
    const confirmed = await confirm({
      title: archived ? 'Restore this customer?' : 'Archive this customer?',
      message: archived
        ? `${customer.name} will be returned to the active customer list.`
        : `${customer.name} will be hidden from the active customer list. Their events, sessions, photos, and print history will remain available.`,
      confirmLabel: archived ? 'Restore Customer' : 'Archive Customer',
      cancelLabel: 'Cancel',
      tone: 'warning',
    });
    if (!confirmed) return;
    try {
      await dbBridge.archiveCustomer({ id: customer.id, archived: !archived });
      toast.success(archived ? 'Customer restored.' : 'Customer archived.');
      await loadCustomers();
    } catch (err) {
      toast.error(err.message || 'Could not update customer archive status.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        subtitle={`${customers.length} ${includeArchived ? 'customer' : 'active customer'} record(s)`}
        actions={<Button size="sm" onClick={openCreate}><Plus className="h-4 w-4" /> Add Customer</Button>}
      />

      <Card className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, email, phone, or address..."
          className="min-w-[220px] flex-1 bg-transparent text-sm focus:outline-none"
        />
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} />
          Include archived
        </label>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading customers...</Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={BookUser}
            title="No customers found"
            description="Add a customer to keep event and photo session history together."
            action={<Button size="sm" onClick={openCreate}><Plus className="h-4 w-4" /> Add Customer</Button>}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Contact / Address</th>
                  <th className="px-5 py-3">Events</th>
                  <th className="px-5 py-3">Sessions</th>
                  <th className="px-5 py-3">Registered</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((customer) => (
                  <tr key={customer.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-[#0F172A]">{customer.name}</p>
                      {customer.archivedAt && <Badge variant="slate">Archived</Badge>}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {customer.email && <p className="flex items-center gap-1.5"><Mail className="h-3 w-3" />{customer.email}</p>}
                      {customer.phone && <p className="flex items-center gap-1.5"><Phone className="h-3 w-3" />{customer.phone}</p>}
                      {customer.address && <p className="flex items-center gap-1.5"><MapPin className="h-3 w-3" />{customer.address}</p>}
                      {!customer.email && !customer.phone && !customer.address && '—'}
                    </td>
                    <td className="px-5 py-3.5">{customer.eventsCount || 0}</td>
                    <td className="px-5 py-3.5">{customer.sessionsCount || 0}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">{new Date(customer.createdAt).toLocaleDateString()}</td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex gap-1.5">
                        <Button variant="outline" size="sm" onClick={() => openHistory(customer.id)}><History className="h-3.5 w-3.5" /> History</Button>
                        <Button variant="outline" size="sm" onClick={() => openEdit(customer)}><Edit2 className="h-3.5 w-3.5" /> Edit</Button>
                        <Button variant="outline" size="sm" onClick={() => toggleArchive(customer)}><Archive className="h-3.5 w-3.5" /> {customer.archivedAt ? 'Restore' : 'Archive'}</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingCustomer ? 'Edit Customer' : 'Add Customer'}>
        <form onSubmit={handleSave} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Full name *</label>
            <input required maxLength={140} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
              <input type="email" maxLength={160} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
              <input maxLength={40} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Address</label>
            <input maxLength={300} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <textarea rows={3} maxLength={1000} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Customer'}</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={historyLoading || Boolean(historyData)}
        onClose={() => setHistoryData(null)}
        title={`Customer History${historyData ? ` · ${historyData.name}` : ''}`}
        maxWidth="max-w-3xl"
      >
        {historyLoading ? (
          <p className="p-4 text-center text-xs text-slate-500">Loading customer history...</p>
        ) : historyData && (
          <div className="space-y-5 text-xs">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Events</p><p className="mt-1 text-lg font-bold text-[#064E3B]">{historyData.events?.length || 0}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Photo sessions</p><p className="mt-1 text-lg font-bold text-[#064E3B]">{historyData.summary?.sessions || 0}</p></div>
              <div className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase text-slate-500">Completed print copies</p><p className="mt-1 text-lg font-bold text-[#064E3B]">{historyData.summary?.copiesPrinted || 0}</p></div>
            </div>
            {historyData.notes && <div className="rounded-xl border border-slate-200 p-3"><strong>Notes: </strong>{historyData.notes}</div>}
            <section>
              <h3 className="mb-2 flex items-center gap-2 font-bold text-[#064E3B]"><Calendar className="h-4 w-4" /> Events</h3>
              {!historyData.events?.length ? <p className="text-slate-400">No events recorded.</p> : (
                <div className="space-y-2">{historyData.events.map((event) => <div key={event.id} className="flex items-center justify-between rounded-lg bg-slate-50 p-2"><span><strong>{event.eventName}</strong> · {new Date(event.eventDate).toLocaleDateString()}</span><Badge variant={event.status === 'Active' ? 'emerald' : 'slate'}>{event.status}</Badge></div>)}</div>
              )}
            </section>
            <section>
              <h3 className="mb-2 flex items-center gap-2 font-bold text-[#064E3B]"><UserRound className="h-4 w-4" /> Photo Sessions</h3>
              {!historyData.sessions?.length ? <p className="text-slate-400">No sessions recorded.</p> : (
                <div className="space-y-2">{historyData.sessions.map((session) => <div key={session.id} className="rounded-lg bg-slate-50 p-2"><div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{session.sessionCode}</strong> · {session.event?.eventName || 'No event'} · {session.template?.name || 'Template'}</span><Badge variant={session.sessionStatus === 'Completed' ? 'emerald' : 'gold'}>{session.sessionStatus}</Badge></div><p className="mt-1 text-slate-500">{session.photos?.length || 0} photo(s) · {session.printJobs?.length || 0} print job(s) · {new Date(session.startedAt).toLocaleString()}</p>{session.printJobs?.map((job) => <p key={job.id} className="mt-1 flex items-center gap-1.5 text-slate-600"><Printer className="h-3 w-3" />{job.jobCode} · {job.printerName} · {job.status} · {job.copies} copy/copies{job.errorMessage ? ` · ${job.errorMessage}` : ''}</p>)}</div>)}</div>
              )}
            </section>
          </div>
        )}
      </Modal>
      {dialog}
    </div>
  );
}
