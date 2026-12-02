import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Calendar,
  Edit2,
  Eye,
  MapPin,
  Plus,
  Printer,
  Search,
  Trash2,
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
  Active: 'emerald',
  Upcoming: 'gold',
  Completed: 'slate',
  Archived: 'slate',
};

const EMPTY_FORM = {
  eventName: '',
  eventType: 'Wedding',
  eventDate: new Date().toISOString().slice(0, 10),
  location: '',
  footerPhotoPath: null,
  description: '',
  status: 'Upcoming',
  customerId: '',
  newCustomerName: '',
  newCustomerEmail: '',
  newCustomerPhone: '',
  newCustomerAddress: '',
};

export default function EventsPage() {
  const [events, setEvents] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [detailEvent, setDetailEvent] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [footerPhotoPreview, setFooterPhotoPreview] = useState('');
  const [isUploadingFooterPhoto, setIsUploadingFooterPhoto] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      if (dbBridge.isAvailable()) {
        const [list, customerList] = await Promise.all([
          dbBridge.listEvents(),
          dbBridge.listCustomers().catch(() => []),
        ]);
        setEvents(list);
        setCustomers(customerList);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load events from database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const filtered = events.filter((ev) => {
    const q = search.toLowerCase();
    return (
      ev.eventName.toLowerCase().includes(q) ||
      (ev.eventType || '').toLowerCase().includes(q) ||
      (ev.location || '').toLowerCase().includes(q)
    );
  }).filter((ev) => statusFilter === 'all' || ev.status === statusFilter);

  const openCreate = () => {
    setEditingEvent(null);
    setForm(EMPTY_FORM);
    setFooterPhotoPreview('');
    setModalOpen(true);
  };

  const openEdit = async (eventItem) => {
    setEditingEvent(eventItem);
    setForm({
      eventName: eventItem.eventName,
      eventType: eventItem.eventType || 'Wedding',
      eventDate: eventItem.eventDate
        ? new Date(eventItem.eventDate).toISOString().slice(0, 10)
        : '',
      location: eventItem.location || '',
      footerPhotoPath: eventItem.footerPhotoPath || null,
      description: eventItem.description || '',
      status: eventItem.status || 'Upcoming',
      customerId: eventItem.customerId ? String(eventItem.customerId) : '',
      newCustomerName: '',
      newCustomerEmail: '',
      newCustomerPhone: '',
      newCustomerAddress: '',
    });
    setFooterPhotoPreview('');
    setModalOpen(true);
    if (eventItem.footerPhotoPath) {
      try {
        const image = await dbBridge.readImage(eventItem.footerPhotoPath);
        if (image?.exists && image.dataUrl) setFooterPhotoPreview(image.dataUrl);
        else toast.error('The saved event footer photo could not be found.');
      } catch (err) {
        toast.error(err.message || 'Could not load the event footer photo.');
      }
    }
  };

  const openDetails = async (eventItem) => {
    setDetailLoading(true);
    setDetailEvent({ ...eventItem, sessions: [], summary: null });
    try {
      const details = await dbBridge.getEventDetails(eventItem.id);
      setDetailEvent(details);
    } catch (err) {
      toast.error(err.message || 'Could not load event details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleFooterPhotoChange = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Choose a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Event footer photos must be smaller than 10 MB.');
      return;
    }

    setIsUploadingFooterPhoto(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Could not read the selected image.'));
        reader.readAsDataURL(file);
      });
      await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          if (!image.naturalWidth || !image.naturalHeight) {
            reject(new Error('The selected image has invalid dimensions.'));
          } else if (image.naturalWidth * image.naturalHeight > 25_000_000) {
            reject(new Error('Event footer photos cannot exceed 25 megapixels.'));
          } else {
            resolve();
          }
        };
        image.onerror = () => reject(new Error('The selected file is not a readable image.'));
        image.src = dataUrl;
      });
      const saved = await dbBridge.saveEventFooterPhoto({ dataUrl });
      const preview = await dbBridge.readImage(saved.relativePath);
      if (!preview?.exists || !preview.dataUrl) {
        throw new Error('The saved event footer photo could not be reopened.');
      }
      setForm((current) => ({ ...current, footerPhotoPath: saved.relativePath }));
      setFooterPhotoPreview(preview.dataUrl);
      toast.success('Event footer photo uploaded.');
    } catch (err) {
      toast.error(err.message || 'Could not upload the event footer photo.');
    } finally {
      setIsUploadingFooterPhoto(false);
    }
  };

  const removeFooterPhoto = () => {
    setForm((current) => ({ ...current, footerPhotoPath: null }));
    setFooterPhotoPreview('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.eventName.trim()) {
      toast.error('Event name is required.');
      return;
    }

    try {
      if (isUploadingFooterPhoto) return;
      const { newCustomerName, newCustomerEmail, newCustomerPhone, newCustomerAddress, ...eventForm } = form;
      const payload = {
        ...eventForm,
        customerId: form.customerId && form.customerId !== '__new__' ? Number(form.customerId) : null,
        newCustomer:
          form.customerId === '__new__'
            ? {
                name: newCustomerName,
                email: newCustomerEmail,
                phone: newCustomerPhone,
                address: newCustomerAddress,
              }
            : null,
      };
      if (editingEvent) {
        await dbBridge.updateEvent({ id: editingEvent.id, ...payload });
        toast.success(`Updated "${form.eventName}".`);
      } else {
        await dbBridge.createEvent(payload);
        toast.success(`Created event "${form.eventName}".`);
      }
      setModalOpen(false);
      await loadEvents();
    } catch (err) {
      toast.error(err.message || 'Could not save event.');
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      const result = await dbBridge.deleteEvent(deleteId);
      if (result?.archived) {
        toast.success('Event archived because linked sessions must keep their history.');
      } else {
        toast.success('Event deleted from SQLite.');
      }
      setDeleteId(null);
      await loadEvents();
    } catch (err) {
      toast.error(err.message || 'Could not delete event.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Events"
        subtitle="Manage event schedules, venues, and active photobooth sessions"
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Create Event
          </Button>
        }
      />

      <Card className="flex flex-wrap items-center gap-3 px-4 py-3">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search events by name, type, or venue..."
          className="w-full bg-transparent text-sm text-[#0F172A] placeholder-slate-400 focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          aria-label="Filter events by status"
        >
          <option value="all">All statuses</option>
          {['Upcoming', 'Active', 'Completed', 'Archived'].map((status) => (
            <option key={status} value={status}>{status}</option>
          ))}
        </select>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-xs text-slate-500">Loading events from SQLite...</Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Calendar}
            title="No events found"
            description="Create an event to organize photobooth sessions and print analytics."
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Create Event
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((ev) => (
            <Card key={ev.id} className="flex flex-col justify-between p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Badge variant={STATUS_VARIANT[ev.status] || 'slate'}>{ev.status}</Badge>
                    <h3 className="mt-2 text-base font-bold text-[#064E3B]">{ev.eventName}</h3>
                    <p className="text-xs text-slate-500">{ev.eventType}</p>
                    {ev.customer?.name && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <User className="h-3 w-3" /> {ev.customer.name}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => openDetails(ev)}
                      className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#064E3B]"
                      title="View details"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(ev)}
                      className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-[#064E3B]"
                      title="Edit event"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteId(ev.id)}
                      className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete event"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-[#C9A227]" />
                    {ev.eventDate ? new Date(ev.eventDate).toLocaleDateString() : 'TBD'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#059669]" />
                    {ev.location || 'No venue specified'}
                  </span>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-slate-400">
                  Sessions: <strong className="text-[#0F172A]">{ev._count?.sessions ?? 0}</strong>
                </span>
                <span className="font-mono text-[11px] text-slate-400">ID #{ev.id}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingEvent ? 'Edit Event' : 'Create New Event'}
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Event Name *</label>
            <input
              type="text"
              value={form.eventName}
              onChange={(e) => setForm({ ...form, eventName: e.target.value })}
              placeholder="e.g. Aria & Mateo's Wedding"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Event Type</label>
              <select
                value={form.eventType}
                onChange={(e) => setForm({ ...form, eventType: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
              >
                <option>Wedding</option>
                <option>Birthday</option>
                <option>Graduation</option>
                <option>Corporate</option>
                <option>Anniversary</option>
                <option>Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
              >
                <option value="Active">Active</option>
                <option value="Upcoming">Upcoming</option>
                <option value="Completed">Completed</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Event Date</label>
              <input
                type="date"
                value={form.eventDate}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Location</label>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="Venue / Ballroom"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Host Customer (Optional)
            </label>
            <select
              value={form.customerId}
              onChange={(event) => setForm({ ...form, customerId: event.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
            >
              <option value="">No customer assigned</option>
              {!editingEvent && <option value="__new__">Create new customer…</option>}
              {customers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.phone ? ` • ${customer.phone}` : ''}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-400">
              Links this event to the customer's history.
            </p>
          </div>
          {form.customerId === '__new__' && (
            <div className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
              <p className="text-xs font-bold text-[#064E3B]">New customer details</p>
              <input
                required
                maxLength={140}
                value={form.newCustomerName || ''}
                onChange={(event) => setForm({ ...form, newCustomerName: event.target.value })}
                placeholder="Full name"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#059669] focus:outline-none"
              />
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  maxLength={160}
                  value={form.newCustomerEmail || ''}
                  onChange={(event) => setForm({ ...form, newCustomerEmail: event.target.value })}
                  placeholder="Email"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#059669] focus:outline-none"
                />
                <input
                  maxLength={40}
                  value={form.newCustomerPhone || ''}
                  onChange={(event) => setForm({ ...form, newCustomerPhone: event.target.value })}
                  placeholder="Phone"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#059669] focus:outline-none"
                />
              </div>
              <input
                maxLength={300}
                value={form.newCustomerAddress || ''}
                onChange={(event) => setForm({ ...form, newCustomerAddress: event.target.value })}
                placeholder="Address (optional)"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-[#059669] focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Event Footer Photo (Optional)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {footerPhotoPreview ? (
                <img
                  src={footerPhotoPreview}
                  alt="Event footer photo preview"
                  className="h-20 w-28 rounded-lg border border-slate-200 bg-white object-contain"
                />
              ) : (
                <div className="flex h-20 w-28 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">
                  No image selected
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  {isUploadingFooterPhoto
                    ? 'Uploading...'
                    : form.footerPhotoPath
                      ? 'Replace photo'
                      : 'Upload photo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    disabled={isUploadingFooterPhoto}
                    onChange={handleFooterPhotoChange}
                  />
                </label>
                {form.footerPhotoPath && (
                  <button
                    type="button"
                    onClick={removeFooterPhoto}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              PNG, JPEG, or WebP; up to 10 MB. Existing photo slots are unchanged.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Event notes"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-[#059669] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editingEvent ? 'Save Changes' : 'Create Event'}</Button>
          </div>
        </form>
      </Modal>

      {/* Event Details Modal */}
      <Modal
        open={Boolean(detailEvent)}
        onClose={() => setDetailEvent(null)}
        title={detailEvent?.eventName || 'Event Details'}
        maxWidth="max-w-2xl"
      >
        {detailLoading ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading event history...</p>
        ) : (
          detailEvent && (
            <div className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">Type</span>
                  <span className="font-semibold">{detailEvent.eventType}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">Status</span>
                  <Badge variant={STATUS_VARIANT[detailEvent.status] || 'slate'}>
                    {detailEvent.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">Date</span>
                  <span className="font-semibold">
                    {detailEvent.eventDate
                      ? new Date(detailEvent.eventDate).toLocaleDateString()
                      : 'TBD'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">Venue</span>
                  <span className="font-semibold">{detailEvent.location || '—'}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 sm:col-span-2">
                  <span className="text-slate-500">Host Customer</span>
                  <span className="font-semibold">
                    {detailEvent.customer
                      ? `${detailEvent.customer.name}${
                          detailEvent.customer.phone ? ` • ${detailEvent.customer.phone}` : ''
                        }`
                      : 'No customer assigned'}
                  </span>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-emerald-50 p-3">
                  <p className="text-[10px] font-semibold text-emerald-700/70 uppercase">Sessions</p>
                  <p className="mt-1 text-lg font-bold text-[#064E3B]">
                    {detailEvent.summary?.sessions ?? detailEvent._count?.sessions ?? 0}
                  </p>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <p className="text-[10px] font-semibold text-emerald-700/70 uppercase">Print Jobs</p>
                  <p className="mt-1 text-lg font-bold text-[#064E3B]">
                    {detailEvent.summary?.printJobs || 0}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase">Completed Copies</p>
                  <p className="mt-1 text-lg font-bold text-[#0F172A]">
                    {detailEvent.summary?.copiesPrinted ?? 0}
                  </p>
                </div>
              </div>

              {detailEvent.description && (
                <div>
                  <p className="mb-1 text-[10px] font-semibold text-slate-500 uppercase">Notes</p>
                  <p className="rounded-xl bg-slate-50 p-3 text-slate-700">{detailEvent.description}</p>
                </div>
              )}

              <div>
                <p className="mb-2 text-[10px] font-semibold text-slate-500 uppercase">
                  Linked Sessions ({detailEvent.sessions?.length || 0})
                </p>
                {!detailEvent.sessions?.length ? (
                  <p className="rounded-xl bg-slate-50 p-3 text-slate-400">
                    No photo sessions are linked to this event yet.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-1.5 overflow-y-auto">
                    {detailEvent.sessions.map((session) => (
                      <div
                        key={session.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2"
                      >
                        <div>
                          <p className="font-mono font-semibold text-[#064E3B]">
                            {session.sessionCode}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {session.customer?.name || 'Walk-in Guest'} •{' '}
                            {session.template?.name || 'Template'} •{' '}
                            {new Date(session.startedAt).toLocaleString()}
                          </p>
                          {session.printJobs?.map((job) => (
                            <p key={job.id} className="mt-1 text-[10px] text-slate-500">
                              {job.jobCode} · {job.printerName} · {job.status} · {job.copies} copy/copies
                            </p>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-slate-500">
                            {session.photos?.length || 0} photo(s) • {session.printJobs?.length || 0} print job(s)
                          </span>
                          <Badge
                            variant={session.sessionStatus === 'Completed' ? 'emerald' : 'gold'}
                          >
                            {session.sessionStatus}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </Modal>

      {/* Delete Confirm Modal */}
      <Modal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        title="Delete Event"
        maxWidth="max-w-sm"
      >
        <p className="text-sm text-slate-600">
          Events with linked photo sessions are archived so session history keeps its event
          attribution. Unused events are permanently removed.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDeleteId(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete}>
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
