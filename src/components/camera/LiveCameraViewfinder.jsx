import {
  AlertTriangle,
  Camera,
  FlipHorizontal,
  RefreshCw,
  VideoOff,
} from 'lucide-react';
import { forwardRef, useEffect, useRef } from 'react';
import { useCamera } from '../../features/camera/CameraContext.jsx';

export const LiveCameraViewfinder = forwardRef(function LiveCameraViewfinder(
  { showGrid = true, countdownValue = null, onVideoReady = null, className = '' },
  ref
) {
  const {
    activeStream,
    cameraError,
    isLoading,
    isMirror,
    toggleMirror,
    permissionStatus,
    activeDevice,
    resolution,
    startStream,
    selectedDeviceId,
  } = useCamera();

  const internalVideoRef = useRef(null);
  const videoEl = ref ? ref.current || internalVideoRef.current : internalVideoRef.current;

  // Bind active stream to HTML5 video element
  useEffect(() => {
    const el = (ref && ref.current) ? ref.current : internalVideoRef.current;
    if (el) {
      if (activeStream) {
        el.srcObject = activeStream;
        el.play().catch((err) => {
          console.warn('Autoplay prevented or interrupted:', err);
        });
      } else {
        el.srcObject = null;
      }
    }
    return () => {
      if (el?.srcObject === activeStream) el.srcObject = null;
    };
  }, [activeStream, ref]);

  return (
    <div
      className={`relative flex min-h-[380px] w-full flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-[#C9A227]/40 bg-black shadow-2xl ${className}`}
    >
      {/* Live Video Element */}
      <video
        ref={(el) => {
          internalVideoRef.current = el;
          if (typeof ref === 'function') {
            ref(el);
          } else if (ref) {
            ref.current = el;
          }
        }}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={() => {
          if (onVideoReady) onVideoReady();
        }}
        className={`h-full w-full object-cover transition-transform duration-200 ${
          isMirror ? '-scale-x-100' : 'scale-x-100'
        } ${activeStream && !cameraError ? 'block' : 'hidden'}`}
      />

      {/* Mirror Toggle Floating Button */}
      {activeStream && !cameraError && (
        <button
          type="button"
          onClick={toggleMirror}
          title={isMirror ? 'Disable mirror view' : 'Enable mirror view'}
          className={`absolute top-4 right-4 z-20 flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold backdrop-blur-md transition ${
            isMirror
              ? 'bg-[#D4AF37]/80 text-[#022C22] hover:bg-[#D4AF37]'
              : 'bg-black/50 text-white hover:bg-black/70'
          }`}
        >
          <FlipHorizontal className="h-3.5 w-3.5" />
          <span>Mirror</span>
        </button>
      )}

      {/* Resolution Badge */}
      {resolution.width > 0 && activeStream && !cameraError && (
        <div className="absolute bottom-4 left-4 z-20 rounded-md bg-black/60 px-2.5 py-1 text-[10px] font-mono font-medium text-emerald-300 backdrop-blur-xs">
          {resolution.width} × {resolution.height}
        </div>
      )}

      {/* Rule of Thirds Grid Overlay */}
      {showGrid && activeStream && !cameraError && (
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 z-10">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="border border-white/10" />
          ))}
        </div>
      )}

      {/* Gold Studio Corner Reticles */}
      {activeStream && !cameraError && (
        <>
          <div className="pointer-events-none absolute top-4 left-4 h-8 w-8 rounded-tl-xl border-t-2 border-l-2 border-[#D4AF37]/80 z-10" />
          <div className="pointer-events-none absolute top-4 right-4 h-8 w-8 rounded-tr-xl border-t-2 border-r-2 border-[#D4AF37]/80 z-10" />
          <div className="pointer-events-none absolute bottom-4 left-4 h-8 w-8 rounded-bl-xl border-b-2 border-l-2 border-[#D4AF37]/80 z-10" />
          <div className="pointer-events-none absolute bottom-4 right-4 h-8 w-8 rounded-br-xl border-b-2 border-r-2 border-[#D4AF37]/80 z-10" />
        </>
      )}

      {/* Live Countdown Overlay */}
      {countdownValue !== null && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/35 backdrop-blur-[2px]">
          <div className="animate-pulse flex h-36 w-36 items-center justify-center rounded-full border-4 border-[#D4AF37] bg-black/60 text-6xl font-bold text-white shadow-2xl">
            {countdownValue}
          </div>
          <p className="mt-4 text-sm font-semibold tracking-wider text-[#FEF3C7] uppercase drop-shadow-md">
            Look directly at the lens!
          </p>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/80 p-6 text-center text-white">
          <RefreshCw className="h-10 w-10 animate-spin text-[#D4AF37]" />
          <p className="mt-3 text-sm font-semibold">Connecting to camera stream...</p>
          <p className="text-xs text-slate-400">Negotiating video formats and resolution</p>
        </div>
      )}

      {/* Error / Fallback State */}
      {cameraError && !isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/40">
            {permissionStatus === 'denied' ? (
              <VideoOff className="h-8 w-8" />
            ) : (
              <AlertTriangle className="h-8 w-8" />
            )}
          </div>
          <h3 className="mt-4 text-lg font-bold text-white">
            {permissionStatus === 'denied' ? 'Camera Access Denied' : 'Camera Unavailable'}
          </h3>
          <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-300">
            {cameraError}
          </p>

          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => startStream(selectedDeviceId)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#022C22] transition hover:brightness-105"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Camera
            </button>
          </div>
        </div>
      )}

      {/* Empty / Initial State if no stream and no error */}
      {!activeStream && !cameraError && !isLoading && (
        <div className="flex flex-col items-center justify-center p-6 text-center text-slate-400">
          <Camera className="h-12 w-12 text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-300">Camera preview inactive</p>
          <p className="text-xs text-slate-500">Tap below or select a camera to start</p>
        </div>
      )}
    </div>
  );
});
