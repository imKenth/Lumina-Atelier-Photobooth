import {
  Camera,
  Check,
  ChevronDown,
  Laptop,
  RefreshCw,
  Usb,
} from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { useCamera } from '../../features/camera/CameraContext.jsx';

export function CameraSelector({ className = '', variant = 'dark', disabled = false }) {
  const {
    devices,
    selectedDeviceId,
    selectCamera,
    refreshDevices,
    isLoading,
    isCameraActive,
  } = useCamera();
  const [isOpen, setIsOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const selectedDevice = devices.find((d) => d.deviceId === selectedDeviceId) || devices[0];

  const handleManualRefresh = async (e) => {
    e.stopPropagation();
    setIsRefreshing(true);
    const updated = await refreshDevices();
    setIsRefreshing(false);
    toast.info(`Detected ${updated.length} camera(s).`);
  };

  const getDeviceIcon = (type) => {
    switch (type) {
      case 'builtin':
        return <Laptop className="h-4 w-4 text-emerald-400" />;
      case 'usb':
        return <Usb className="h-4 w-4 text-[#D4AF37]" />;
      default:
        return <Camera className="h-4 w-4 text-slate-400" />;
    }
  };

  const isDark = variant === 'dark';

  return (
    <div className={`relative inline-block text-left ${className}`}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          disabled={disabled}
          className={`flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
            isDark
              ? 'border-white/15 bg-black/25 text-white hover:border-[#D4AF37]/50 hover:bg-black/40'
              : 'border-slate-200 bg-white text-slate-800 hover:border-emerald-500 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2 truncate max-w-[220px]">
            {selectedDevice ? getDeviceIcon(selectedDevice.type) : <Camera className="h-4 w-4 text-slate-400" />}
            <span className="truncate">
              {selectedDevice ? selectedDevice.displayName : 'No Camera Detected'}
            </span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>

        <button
          type="button"
          onClick={handleManualRefresh}
          title="Refresh camera device list"
          disabled={disabled || isRefreshing || isLoading}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border transition ${
            isDark
              ? 'border-white/15 bg-black/25 text-white hover:bg-white/10'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          } disabled:opacity-50`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-[#D4AF37]' : ''}`} />
        </button>
      </div>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div
            className={`absolute right-0 z-50 mt-1.5 w-72 rounded-2xl border p-2 shadow-2xl backdrop-blur-md ${
              isDark
                ? 'border-white/20 bg-slate-900/95 text-white'
                : 'border-slate-200 bg-white text-slate-800'
            }`}
          >
            <div className="mb-1.5 flex items-center justify-between px-2 py-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              <span>Select Active Camera</span>
              <span>{devices.length} Found</span>
            </div>

            {devices.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400">
                No video input devices found. Plug in a USB webcam or enable camera permissions.
              </div>
            ) : (
              <div className="space-y-1">
                {devices.map((dev) => {
                  const isSelected = dev.deviceId === selectedDeviceId;
                  return (
                    <button
                      key={dev.deviceId || dev.displayName}
                      type="button"
                      onClick={async () => {
                        const stream = await selectCamera(dev.deviceId);
                        setIsOpen(false);
                        if (stream || !isCameraActive) {
                          toast.success(`Selected ${dev.displayName}`);
                        }
                      }}
                      disabled={disabled}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        isSelected
                          ? isDark
                            ? 'bg-emerald-950/60 text-[#FEF3C7] ring-1 ring-[#D4AF37]/50'
                            : 'bg-emerald-50 text-[#064E3B] ring-1 ring-emerald-600/30'
                          : isDark
                          ? 'hover:bg-white/10 text-slate-200'
                          : 'hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate pr-2">
                        {getDeviceIcon(dev.type)}
                        <div className="truncate">
                          <p className="truncate font-semibold">{dev.displayName}</p>
                          <span
                            className={`inline-block rounded-full px-1.5 py-0.2 text-[9px] font-medium ${
                              dev.type === 'builtin'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-[#D4AF37]/20 text-[#FEF3C7]'
                            }`}
                          >
                            {dev.typeLabel}
                          </span>
                        </div>
                      </div>
                      {isSelected && <Check className="h-4 w-4 shrink-0 text-[#D4AF37]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
