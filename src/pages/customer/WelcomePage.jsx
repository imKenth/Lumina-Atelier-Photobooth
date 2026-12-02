import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Aperture,
  ArrowRight,
  Calendar,
  Camera,
  Loader2,
  MapPin,
  Printer,
  Sparkles,
  User,
} from 'lucide-react';
import { toast } from 'sonner';
import { STUDIO_BRAND } from '../../data/sampleData.js';
import { useBoothSession } from '../../features/booth/BoothSessionContext.jsx';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import { dbBridge } from '../../services/databaseBridge.js';
import {
  countCapturedPhotos,
  sessionResetMessage,
} from '../../services/confirmationMessages.js';

export default function WelcomePage() {
  const navigate = useNavigate();
  const {
    resetSession,
    capturedSlots,
    finalExportedImage,
    selectedCustomerId,
    setSelectedCustomerId,
    selectedEventId,
    setSelectedEventId,
    businessSettings,
    syncEventForComposition,
  } = useBoothSession();
  const { confirm, dialog } = useConfirmDialog();
  const [guestName, setGuestName] = useState('');
  const [guestContact, setGuestContact] = useState('');
  const [starting, setStarting] = useState(false);
  const [boothEvents, setBoothEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (!dbBridge.isAvailable()) return () => { active = false; };

    setEventsLoading(true);
    dbBridge
      .listBoothEvents()
      .then((events) => {
        if (!active) return;
        const selectable = Array.isArray(events) ? events : [];
        setBoothEvents(selectable);
        const event =
          selectable.find((item) => String(item.id) === selectedEventId) ||
          selectable.find((item) => item.status === 'Active') ||
          selectable.find((item) => item.status === 'Upcoming') ||
          selectable[0] ||
          null;
        const nextEventId = event ? String(event.id) : '';
        if (nextEventId !== selectedEventId) setSelectedEventId(nextEventId);
        syncEventForComposition(event);
      })
      .catch((error) => {
        if (active) {
          syncEventForComposition(null);
          toast.error(error.message || 'Could not load available events.');
        }
      })
      .finally(() => {
        if (active) setEventsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedEventId, setSelectedEventId, syncEventForComposition]);

  const selectedEvent = boothEvents.find((event) => String(event.id) === selectedEventId);

  const handleStart = async () => {
    const name = guestName.trim();
    const contact = guestContact.trim();
    if (!name && contact) {
      toast.error('Enter the guest name along with a phone or email.');
      return;
    }
    if (selectedEventId && !boothEvents.some((event) => String(event.id) === selectedEventId)) {
      toast.error('The selected event is no longer available. Choose another event.');
      return;
    }

    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0 || finalExportedImage) {
      const confirmed = await confirm({
        title: 'Start a new booth session?',
        message: sessionResetMessage(photoCount),
        details: 'Any unprinted edits and the current composition will also be cleared.',
        confirmLabel: 'Start New Session',
        cancelLabel: 'Cancel',
        tone: 'warning',
      });
      if (!confirmed) return;
    }

    setStarting(true);
    let customerId = null;
    if (name && dbBridge.isAvailable()) {
      try {
        const isEmail = contact.includes('@');
        const customer = await dbBridge.findOrCreateCustomer({
          name,
          ...(isEmail ? { email: contact } : contact ? { phone: contact } : {}),
        });
        customerId = customer?.id || null;
      } catch (err) {
        toast.error(err.message || 'Could not save the guest details.');
        setStarting(false);
        return;
      }
    }

    resetSession();
    if (customerId) setSelectedCustomerId(customerId);
    setStarting(false);
    navigate('/booth/templates');
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-6 py-10">
      <div className="grid w-full items-center gap-10 lg:grid-cols-12">
        {/* Left Hero Branding */}
        <div className="space-y-6 text-center lg:col-span-7 lg:text-left">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#C9A227]/40 bg-[#C9A227]/15 px-4 py-1.5 text-xs font-semibold tracking-wider text-[#FEF3C7] uppercase">
            <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
            {selectedEvent?.eventType ||
              businessSettings?.eventType ||
              STUDIO_BRAND.activeEvent.type}
          </div>

          <div className="space-y-3">
            <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
              {selectedEvent?.eventName ||
                businessSettings?.eventName ||
                STUDIO_BRAND.activeEvent.name}
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-emerald-100/85 lg:mx-0 mx-auto">
              Step into the frame, pick your signature layout, and take home a crisp,
              studio-lit keepsake in seconds.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 text-sm text-emerald-100/85 lg:justify-start">
            <span className="inline-flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#D4AF37]" />
              {selectedEvent?.eventDate
                ? new Date(selectedEvent.eventDate).toLocaleDateString()
                : businessSettings?.eventDate || STUDIO_BRAND.activeEvent.date}
            </span>
            <span className="inline-flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#D4AF37]" />
              {selectedEvent?.location ||
                businessSettings?.eventLocation ||
                STUDIO_BRAND.activeEvent.location}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-2 lg:justify-start">
            <button
              type="button"
              onClick={handleStart}
              disabled={starting}
              className="group inline-flex cursor-pointer items-center gap-3 rounded-2xl bg-gradient-to-r from-[#D4AF37] to-[#B8901E] px-9 py-5 text-lg font-bold text-[#022C22] shadow-xl shadow-black/25 transition hover:brightness-105 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
            >
              {starting ? <Loader2 className="h-6 w-6 animate-spin" /> : <Camera className="h-6 w-6" />}
              {starting ? 'Preparing Session...' : 'Tap to Start Photobooth'}
              {!starting && (
                <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              )}
            </button>
          </div>

          <div className="mx-auto mt-4 max-w-md rounded-2xl border border-white/15 bg-black/20 p-4 text-left lg:mx-0">
            {boothEvents.length > 0 && (
              <div className="mb-3">
                <label
                  htmlFor="booth-event"
                  className="mb-1 block text-xs font-bold tracking-wider text-[#FEF3C7] uppercase"
                >
                  Event
                </label>
                <select
                  id="booth-event"
                  value={selectedEventId}
                  onChange={(event) => setSelectedEventId(event.target.value)}
                  disabled={eventsLoading || starting}
                  className="w-full rounded-xl border border-white/15 bg-[#064E3B] px-3 py-2 text-sm text-white focus:border-[#D4AF37] focus:outline-none"
                >
                  <option value="">Use active event</option>
                  {boothEvents.map((event) => (
                    <option key={event.id} value={String(event.id)}>
                      {event.eventName} — {event.eventType}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-emerald-100/60">
                  The selected event’s footer photo and details will appear in the composition.
                </p>
              </div>
            )}
            <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[#FEF3C7] uppercase">
              <User className="h-3.5 w-3.5 text-[#D4AF37]" />
              Session Guest
              {selectedCustomerId && (
                <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                  Linked
                </span>
              )}
            </div>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                placeholder="Guest name (optional)"
                maxLength={140}
                className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder-emerald-100/50 focus:border-[#D4AF37] focus:outline-none"
              />
              <input
                type="text"
                value={guestContact}
                onChange={(event) => setGuestContact(event.target.value)}
                placeholder="Phone or email (optional)"
                maxLength={160}
                className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white placeholder-emerald-100/50 focus:border-[#D4AF37] focus:outline-none"
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-emerald-100/60">
              Leave blank for a walk-in guest. Contact details link this session to the
              customer history automatically.
            </p>
          </div>
        </div>

        {/* Right Studio Keepsake Preview Card */}
        <div className="lg:col-span-5">
          <div className="rounded-3xl border border-white/15 bg-white/10 p-7 shadow-2xl backdrop-blur-md">
            <div className="flex flex-col items-center text-center">
              <div className="animate-pulse-ring flex h-20 w-20 items-center justify-center rounded-2xl bg-white text-[#064E3B] shadow-lg ring-4 ring-[#C9A227]/40">
                <Aperture className="h-10 w-10 text-[#064E3B]" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-white">
                {businessSettings?.businessName || STUDIO_BRAND.name}
              </h2>
              <p className="mt-1 text-xs text-emerald-200/80">{STUDIO_BRAND.tagline}</p>
            </div>

            <div className="mt-7 space-y-3">
              {[
                {
                  icon: Sparkles,
                  step: 'Step 1 • Pick a Template',
                  detail: 'Choose 2×2 grids, 3-photo or 4-photo luxury strips',
                },
                {
                  icon: Camera,
                  step: 'Step 2 • Pose & Countdown',
                  detail: '3s, 5s, or 10s countdown with instant retake options',
                },
                {
                  icon: Printer,
                  step: 'Step 3 • Customize & Print',
                  detail: 'Apply studio filters, frames, and print on demand',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-black/20 p-3.5"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#C9A227]/20 text-[#FEF3C7]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{item.step}</p>
                      <p className="text-xs text-emerald-100/75">{item.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {dialog}
    </div>
  );
}
