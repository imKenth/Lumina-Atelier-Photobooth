import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { Aperture, Lock, Maximize2, Minimize2 } from 'lucide-react';
import { STUDIO_BRAND } from '../data/sampleData.js';
import { useBoothSession } from '../features/booth/BoothSessionContext.jsx';
import { useConfirmDialog } from '../hooks/useConfirmDialog.js';
import {
  countCapturedPhotos,
  leaveBoothMessage,
} from '../services/confirmationMessages.js';
import { dbBridge } from '../services/databaseBridge.js';
import {
  fetchSystemInfo,
  subscribeFullscreenChange,
  toggleAppFullscreen,
} from '../services/electronBridge.js';

export default function CustomerLayout() {
  const navigate = useNavigate();
  const { capturedSlots, finalExportedImage, selectedEventId, businessSettings } = useBoothSession();
  const { confirm, dialog } = useConfirmDialog();
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [headerEventName, setHeaderEventName] = useState(
    STUDIO_BRAND.activeEvent.name
  );

  useEffect(() => {
    fetchSystemInfo()
      .then((info) => setIsFullScreen(Boolean(info.isFullScreen)))
      .catch(() => {});
    return subscribeFullscreenChange((next) => setIsFullScreen(next));
  }, []);

  useEffect(() => {
    let active = true;
    if (!dbBridge.isAvailable()) {
      setHeaderEventName(
        businessSettings?.eventName || STUDIO_BRAND.activeEvent.name
      );
      return () => {
        active = false;
      };
    }

    dbBridge
      .listBoothEvents()
      .then((events) => {
        if (!active) return;
        const eventList = Array.isArray(events) ? events : [];
        const selectedEvent = selectedEventId
          ? eventList.find((event) => String(event.id) === String(selectedEventId))
          : null;
        const activeEvent =
          selectedEvent ||
          eventList.find((event) => event.status === 'Active') ||
          eventList.find((event) => event.status === 'Upcoming') ||
          eventList[0];
        setHeaderEventName(
          activeEvent?.eventName ||
            businessSettings?.eventName ||
            STUDIO_BRAND.activeEvent.name
        );
      })
      .catch(() => {
        if (active) {
          setHeaderEventName(
            businessSettings?.eventName || STUDIO_BRAND.activeEvent.name
          );
        }
      });

    return () => {
      active = false;
    };
  }, [selectedEventId, businessSettings?.eventName]);

  const handleToggleFullscreen = async () => {
    try {
      const next = await toggleAppFullscreen();
      setIsFullScreen(Boolean(next));
    } catch {
      // Ignore fullscreen toggle errors on unsupported environments
    }
  };

  const handleAdminNavigation = async () => {
    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount > 0 || finalExportedImage) {
      const confirmed = await confirm({
        title: 'Leave the photobooth?',
        message: leaveBoothMessage(photoCount),
        details: 'Opening Admin closes this booth session. The next customer will start fresh.',
        confirmLabel: 'Open Admin',
        cancelLabel: 'Stay Here',
        tone: 'warning',
      });
      if (!confirmed) return;
    }
    navigate('/admin/login');
  };

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-[#064E3B] via-[#053E2F] to-[#022C22] text-white">
      {/* Touchscreen Kiosk Top Bar. Customer step navigation is intentionally
          absent: customers can only advance with the workflow buttons. */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/15 px-6 py-3.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-[#C9A227]/60">
            <Aperture className="h-5 w-5 text-[#D4AF37]" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">
              {STUDIO_BRAND.name}
            </p>
            <p className="text-xs text-emerald-200/80">
              {headerEventName || STUDIO_BRAND.activeEvent.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-white transition hover:bg-white/20"
            title="Toggle fullscreen mode"
          >
            {isFullScreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            <span className="hidden sm:inline">{isFullScreen ? 'Exit Full' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={handleAdminNavigation}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#C9A227]/40 bg-[#C9A227]/15 px-3 py-2 text-xs font-medium text-[#FEF3C7] transition hover:bg-[#C9A227]/25"
          >
            <Lock className="h-3.5 w-3.5" />
            Admin
          </button>
        </div>
      </header>

      {/* Main Customer Stage */}
      <main className="flex flex-1 flex-col">
        <Outlet />
      </main>

      {dialog}
    </div>
  );
}
