import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Grid3X3,
  Info,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { CameraSelector } from '../../components/camera/CameraSelector.jsx';
import { LiveCameraViewfinder } from '../../components/camera/LiveCameraViewfinder.jsx';
import { PhotoStripPreview } from '../../components/customer/PhotoStripPreview.jsx';
import { useBoothSession } from '../../features/booth/BoothSessionContext.jsx';
import { useCamera } from '../../features/camera/CameraContext.jsx';
import { captureFrameFromVideo } from '../../services/cameraService.js';
import { dbBridge } from '../../services/databaseBridge.js';
import {
  countCapturedPhotos,
  photoLossMessage,
  templateChangeNoticeMessage,
} from '../../services/confirmationMessages.js';
import { useConfirmDialog } from '../../hooks/useConfirmDialog.js';
import {
  areRequiredPhotoSlotsComplete,
  isCapturedPhotoSlot,
  reconcileCapturedSlots,
} from '../../services/templateLayout.js';

const TIMER_OPTIONS = [3, 5, 10];

export default function CameraBoothPage() {
  const navigate = useNavigate();
  const {
    selectedTemplate,
    countdownSeconds,
    setCountdownSeconds,
    capturedSlots,
    setCapturedSlots,
    editorConfig,
    ensureDbSession,
  } = useBoothSession();

  const {
    activeStream,
    isMirror,
    activateCamera,
    deactivateCamera,
  } = useCamera();
  const { confirm, dialog } = useConfirmDialog();

  const [showGrid, setShowGrid] = useState(true);
  const [countdownValue, setCountdownValue] = useState(null);
  const [sequenceState, setSequenceState] = useState('idle');
  const [flashEffect, setFlashEffect] = useState(false);

  const videoRef = useRef(null);
  const sequenceTokenRef = useRef(0);
  const sequenceStateRef = useRef('idle');

  const totalShots = selectedTemplate.shots;
  const currentSlots = reconcileCapturedSlots(capturedSlots, selectedTemplate);
  const completedCount = currentSlots.filter(isCapturedPhotoSlot).length;
  const isSequenceActive = sequenceState === 'countdown' || sequenceState === 'capturing';
  const isStripComplete = areRequiredPhotoSlotsComplete(capturedSlots, selectedTemplate);

  const updateSequenceState = useCallback((nextState) => {
    sequenceStateRef.current = nextState;
    setSequenceState(nextState);
  }, []);

  useEffect(() => {
    activateCamera();
    return () => {
      sequenceTokenRef.current += 1;
      sequenceStateRef.current = 'cancelled';
      deactivateCamera();
    };
  }, [activateCamera, deactivateCamera]);

  const takeRealPhoto = useCallback(() => {
    const currentSlots = reconcileCapturedSlots(capturedSlots, selectedTemplate);
    const slotIndex = currentSlots.findIndex((slot) => !slot);

    if (slotIndex === -1) {
      toast.info('All photo slots for this template are already filled.');
      return { success: false, hasMore: false };
    }

    const nextCount = slotIndex + 1;
    const videoEl = videoRef.current;
    try {
      const photo = captureFrameFromVideo(videoEl, { mirror: isMirror, stream: activeStream });
      const captured = {
        shotNumber: nextCount,
        dataUrl: photo.dataUrl,
        width: photo.width,
        height: photo.height,
        timestamp: photo.timestamp,
      };

      setCapturedSlots((prev) => {
        const next = reconcileCapturedSlots(prev, selectedTemplate);
        next[slotIndex] = captured;
        return next;
      });
      setFlashEffect(true);
      setTimeout(() => setFlashEffect(false), 200);
      toast.success(`Photo ${nextCount} of ${totalShots} captured!`);

      if (dbBridge.isAvailable()) {
        ensureDbSession(selectedTemplate)
          .then((dbSession) => {
            if (!dbSession?.id) return;
            return dbBridge.saveSessionPhoto({
              sessionId: dbSession.id,
              photoOrder: slotIndex,
              dataUrl: photo.dataUrl,
            });
          })
          .catch((err) => console.warn('Failed to persist photo to DB:', err));
      }

      const remainingSlots = currentSlots.filter((slot) => !slot).length - 1;
      return { success: true, hasMore: remainingSlots > 0 };
    } catch (err) {
      console.error('Frame capture error:', err);
      toast.error(err instanceof Error ? `Capture failed: ${err.message}` : 'Capture failed. Check the camera and retry.');
      return { success: false, hasMore: false };
    }
  }, [
    activeStream,
    capturedSlots,
    ensureDbSession,
    isMirror,
    selectedTemplate,
    setCapturedSlots,
    totalShots,
  ]);

  // The token makes pending countdown work inert after cancellation or navigation.
  useEffect(() => {
    if (sequenceState !== 'countdown' || countdownValue === null) return undefined;

    if (countdownValue <= 0) {
      const sequenceToken = sequenceTokenRef.current;
      updateSequenceState('capturing');
      const result = takeRealPhoto();
      if (sequenceToken !== sequenceTokenRef.current) return undefined;

      if (!result.success) {
        setCountdownValue(null);
        updateSequenceState('failed');
      } else if (result.hasMore) {
        updateSequenceState('countdown');
        setCountdownValue(countdownSeconds);
      } else {
        setCountdownValue(null);
        updateSequenceState('completed');
      }
      return undefined;
    }

    const timer = setTimeout(() => {
      setCountdownValue((v) => (v !== null ? v - 1 : null));
    }, 1000);

    return () => clearTimeout(timer);
  }, [countdownValue, countdownSeconds, sequenceState, takeRealPhoto, updateSequenceState]);

  const handleStartCaptureSequence = () => {
    if (sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    if (completedCount >= totalShots) {
      toast.info('All photo slots are filled. Tap Retake to start over or Continue to edit.');
      return;
    }

    sequenceTokenRef.current += 1;
    updateSequenceState('countdown');
    setCountdownValue(countdownSeconds);
  };

  const handleCancelCaptureSequence = () => {
    if (sequenceStateRef.current !== 'countdown' && sequenceStateRef.current !== 'capturing') return;
    sequenceTokenRef.current += 1;
    setCountdownValue(null);
    updateSequenceState('cancelled');
    toast.info('Capture cancelled. Successfully captured photos were kept.');
  };

  const handleRetakeSingle = async (index) => {
    if (sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    if (!capturedSlots[index]) return;
    const sequenceToken = sequenceTokenRef.current;

    const confirmed = await confirm({
      title: `Retake photo #${index + 1}?`,
      message: photoLossMessage(1, `retake photo #${index + 1}`),
      details: 'The other photos will stay in their original slots.',
      confirmLabel: 'Clear & Retake',
      cancelLabel: 'Keep Photo',
      tone: 'warning',
    });
    if (!confirmed || sequenceToken !== sequenceTokenRef.current ||
        sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;

    // Keep the slot in place so every photo retains its original order.
    setCapturedSlots((prev) => {
      const next = reconcileCapturedSlots(prev, selectedTemplate);
      next[index] = null;
      return next;
    });
    toast.info(`Photo #${index + 1} cleared. Ready to retake this slot.`);
  };

  const handleRetakeAll = async () => {
    if (sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    const photoCount = countCapturedPhotos(capturedSlots);
    if (photoCount <= 0) return;
    const sequenceToken = sequenceTokenRef.current;

    const confirmed = await confirm({
      title: 'Retake all photos?',
      message: photoLossMessage(photoCount, 'retake all photos'),
      details: 'Every slot will be emptied before the next capture.',
      confirmLabel: 'Clear All Photos',
      cancelLabel: 'Keep Photos',
      tone: 'warning',
    });
    if (!confirmed || sequenceToken !== sequenceTokenRef.current ||
        sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;

    setCountdownValue(null);
    updateSequenceState('idle');
    setCapturedSlots([]);
    toast.info('All photos reset. Ready for a fresh session.');
  };

  const handleChangeTemplate = async () => {
    if (sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    const photoCount = countCapturedPhotos(capturedSlots);
    const sequenceToken = sequenceTokenRef.current;
    if (photoCount > 0) {
      const confirmed = await confirm({
        title: 'Change template?',
        message: templateChangeNoticeMessage(),
        details: 'You will choose the new layout on the next screen before anything is cleared.',
        confirmLabel: 'Choose Template',
        cancelLabel: 'Keep Photos',
        tone: 'warning',
      });
      if (!confirmed || sequenceToken !== sequenceTokenRef.current ||
          sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    }
    navigate('/booth/templates');
  };

  const handleContinue = () => {
    if (sequenceStateRef.current === 'countdown' || sequenceStateRef.current === 'capturing') return;
    if (!isStripComplete) {
      toast.warning(`Capture all ${totalShots} required photos before proceeding to the editor.`);
      return;
    }
    // Bound capturedSlots to strictly match template.shots
    if (capturedSlots.length > totalShots) {
      setCapturedSlots((prev) => prev.slice(0, totalShots));
    }
    navigate('/booth/editor');
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-6 py-6 lg:grid-cols-12 relative">
      {/* Visual Shutter Flash Effect */}
      {flashEffect && (
        <div className="fixed inset-0 z-50 bg-white opacity-95 transition-opacity duration-200 pointer-events-none" />
      )}

      {/* Left: Camera Preview Viewfinder Area */}
      <div className="flex flex-col justify-between gap-4 lg:col-span-8">
        {/* Top Controls Bar with Dual Camera Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3">
          <div className="flex items-center gap-3">
            <CameraSelector variant="dark" disabled={isSequenceActive} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Countdown Selector */}
            <div className="flex items-center gap-1 rounded-xl bg-black/25 p-1">
              <Timer className="ml-2 h-3.5 w-3.5 text-[#D4AF37]" />
              {TIMER_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setCountdownSeconds(sec)}
                  disabled={isSequenceActive}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    countdownSeconds === sec
                      ? 'bg-[#D4AF37] text-[#022C22]'
                      : 'text-white/80 hover:bg-white/10'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            {/* Grid Toggle */}
            <button
              type="button"
              onClick={() => setShowGrid((prev) => !prev)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                showGrid
                  ? 'bg-white text-[#064E3B]'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              Grid
            </button>
          </div>
        </div>

        {/* Live Camera Viewfinder Component */}
        <LiveCameraViewfinder
          ref={videoRef}
          showGrid={showGrid}
          countdownValue={countdownValue}
          className="aspect-[4/3] md:aspect-auto"
        />

        {/* Touch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleChangeTemplate}
            disabled={isSequenceActive}
            className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
            Change Template
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleRetakeAll}
              disabled={completedCount === 0 || isSequenceActive}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-5 py-3.5 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="h-4 w-4" />
              Retake All
            </button>

            <button
              type="button"
              onClick={handleStartCaptureSequence}
              disabled={isSequenceActive || completedCount >= totalShots}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-gradient-to-r from-[#D4AF37] to-[#B8901E] px-7 py-3.5 text-base font-bold text-[#022C22] shadow-xl transition hover:brightness-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Camera className="h-5 w-5" />
              {completedCount >= totalShots
                ? 'All Photos Captured!'
                : isSequenceActive
                  ? `Capturing Shot ${completedCount + 1} of ${totalShots}`
                  : `Capture Strip (${completedCount}/${totalShots})`}
            </button>

            {isSequenceActive && (
              <button
                type="button"
                onClick={handleCancelCaptureSequence}
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-rose-300/40 bg-rose-950/50 px-4 py-3.5 text-sm font-semibold text-rose-100 transition hover:bg-rose-900/70"
              >
                <X className="h-4 w-4" />
                Cancel
              </button>
            )}

            <button
              type="button"
              onClick={handleContinue}
              disabled={!isStripComplete || isSequenceActive}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white px-6 py-3.5 text-sm font-bold text-[#064E3B] shadow-lg transition hover:bg-emerald-50 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Right: Instructions & Real Captured Strip Preview */}
      <aside className="flex flex-col gap-5 lg:col-span-4">
        {/* Instructions */}
        <div className="rounded-2xl border border-white/15 bg-white/10 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#FEF3C7]">
            <Info className="h-4 w-4 text-[#D4AF37]" />
            Camera &amp; Posing Tips
          </div>
          <ol className="mt-3 space-y-2 text-xs text-emerald-100/85">
            <li className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D4AF37] font-bold text-[#022C22]">
                1
              </span>
              Use the dropdown above to switch between Laptop &amp; USB webcam.
            </li>
            <li className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D4AF37] font-bold text-[#022C22]">
                2
              </span>
              Position everyone centered inside the studio corners.
            </li>
            <li className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D4AF37] font-bold text-[#022C22]">
                3
              </span>
              Tap any individual photo on the right to retake just that frame!
            </li>
          </ol>
        </div>

        {/* Real Live Strip Preview */}
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-white/15 bg-black/20 p-5">
          <div className="mb-3 flex items-center justify-between w-full px-2">
            <span className="text-xs font-semibold tracking-wider text-emerald-200 uppercase">
              Current Strip
            </span>
            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              {completedCount} / {totalShots} Shots
            </span>
          </div>

          <PhotoStripPreview
            template={selectedTemplate}
            capturedSlots={capturedSlots}
            editorConfig={editorConfig}
            compact
          />

          {/* Quick single-shot retake pill buttons */}
          {completedCount > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 justify-center">
              {capturedSlots.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleRetakeSingle(idx)}
                  disabled={isSequenceActive || !isCapturedPhotoSlot(capturedSlots[idx])}
                  className="cursor-pointer rounded-lg bg-black/40 border border-white/10 px-2 py-1 text-[10px] text-white hover:bg-rose-900/40 hover:text-rose-200 transition disabled:cursor-not-allowed disabled:opacity-40"
                  title={`Retake shot #${idx + 1}`}
                >
                  Retake #{idx + 1} ✕
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {dialog}
    </div>
  );
}
