import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { classifyCameraDevice } from '../../services/cameraService.js';

const CameraContext = createContext(null);

const STORAGE_KEY_SELECTED_CAMERA = 'photobooth_selected_camera_id';
const STORAGE_KEY_CAMERA_MIRROR = 'photobooth_camera_mirror';

export function CameraProvider({ children }) {
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => {
    return localStorage.getItem(STORAGE_KEY_SELECTED_CAMERA) || '';
  });
  const [activeStream, setActiveStream] = useState(null);
  const [permissionStatus, setPermissionStatus] = useState('prompt'); // 'prompt' | 'granted' | 'denied'
  const [cameraError, setCameraError] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMirror, setIsMirror] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY_CAMERA_MIRROR);
    return saved !== null ? saved === 'true' : true;
  });
  const [resolution, setResolution] = useState({ width: 0, height: 0 });

  const activeStreamRef = useRef(null);

  // Stop active camera stream tracks
  const stopStream = useCallback(() => {
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      activeStreamRef.current = null;
    }
    setActiveStream(null);
    setResolution({ width: 0, height: 0 });
  }, []);

  // Enumerate all video input devices and categorize them
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setCameraError('MediaDevices API is not supported in this environment.');
      return [];
    }

    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');

      const classified = videoDevices.map((dev, idx) =>
        classifyCameraDevice(dev, idx, videoDevices.length)
      );

      setDevices(classified);
      return classified;
    } catch (err) {
      console.error('Failed to enumerate devices:', err);
      return [];
    }
  }, []);

  // Start media stream for a specific deviceId
  const startStream = useCallback(
    async (targetDeviceId) => {
      stopStream();
      setCameraError(null);
      setIsLoading(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access (getUserMedia) is not supported in this runtime.');
        setIsLoading(false);
        return null;
      }

      // Constraints: prefer 1080p high quality, fallback to 720p
      const videoConstraints = {
        width: { ideal: 1920, min: 640 },
        height: { ideal: 1080, min: 480 },
        frameRate: { ideal: 30, min: 15 },
      };

      if (targetDeviceId) {
        videoConstraints.deviceId = { exact: targetDeviceId };
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        activeStreamRef.current = stream;
        setActiveStream(stream);
        setPermissionStatus('granted');

        // Extract active track settings
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          const settings = videoTrack.getSettings();
          if (settings.width && settings.height) {
            setResolution({ width: settings.width, height: settings.height });
          }

          // Listen for track ending (e.g. camera unplugged)
          videoTrack.onended = () => {
            setCameraError('Camera was disconnected or unmounted.');
            stopStream();
            // Automatically refresh device list and try fallback
            refreshDevices().then((updated) => {
              if (updated.length > 0) {
                const fallback = updated[0];
                toast.warning(`Camera disconnected. Switching to ${fallback.displayName}...`);
                selectCamera(fallback.deviceId);
              } else {
                toast.error('All cameras disconnected. Please connect a USB or built-in webcam.');
              }
            });
          };
        }

        // Re-enumerate devices now that permissions have been granted (labels will be populated)
        await refreshDevices();
        setIsLoading(false);
        return stream;
      } catch (err) {
        console.error('getUserMedia error:', err);
        setIsLoading(false);

        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setPermissionStatus('denied');
          setCameraError('Camera permission denied. Please allow camera permissions in Windows settings.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setCameraError('No camera found on this device. Please connect a USB webcam.');
        } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
          setCameraError('Camera is in use by another application. Please close other software using the camera.');
        } else if (err.name === 'OverconstrainedError') {
          // If exact deviceId or resolution failed, attempt relaxed constraints
          console.warn('Overconstrained error, attempting fallback to any default camera...');
          try {
            const fallbackStream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
            activeStreamRef.current = fallbackStream;
            setActiveStream(fallbackStream);
            setPermissionStatus('granted');
            setIsLoading(false);
            return fallbackStream;
          } catch (fallbackErr) {
            setCameraError(`Camera error: ${fallbackErr.message || 'Could not start camera.'}`);
          }
        } else {
          setCameraError(`Camera error: ${err.message || 'Failed to start video stream.'}`);
        }

        return null;
      }
    },
    [refreshDevices, stopStream]
  );

  // Switch to a chosen camera by deviceId
  const selectCamera = useCallback(
    async (deviceId) => {
      setSelectedDeviceId(deviceId);
      localStorage.setItem(STORAGE_KEY_SELECTED_CAMERA, deviceId);
      await startStream(deviceId);
    },
    [startStream]
  );

  // Toggle mirror view
  const toggleMirror = useCallback(() => {
    setIsMirror((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY_CAMERA_MIRROR, String(next));
      return next;
    });
  }, []);

  // Initial load: enumerate and start active or default camera
  useEffect(() => {
    let isMounted = true;

    async function init() {
      const currentList = await refreshDevices();
      if (!isMounted) return;

      let targetId = selectedDeviceId;

      // If saved ID doesn't exist in the current device list, pick the first valid one
      if (!targetId || !currentList.some((d) => d.deviceId === targetId)) {
        if (currentList.length > 0) {
          targetId = currentList[0].deviceId;
          setSelectedDeviceId(targetId);
          localStorage.setItem(STORAGE_KEY_SELECTED_CAMERA, targetId);
        }
      }

      await startStream(targetId || undefined);
    }

    init();

    // Listen to OS-level hardware plug / unplug events
    const handleDeviceChange = async () => {
      console.log('devicechange event triggered by mediaDevices');
      const updated = await refreshDevices();

      // Check if current camera is still plugged in
      const currentExists = updated.some((d) => d.deviceId === activeStreamRef.current?.getVideoTracks()[0]?.getSettings().deviceId);
      if (!currentExists && updated.length > 0) {
        toast.warning('Active camera disconnected. Automatically switching to available camera.');
        selectCamera(updated[0].deviceId);
      } else if (!currentExists && updated.length === 0) {
        toast.error('Camera disconnected. No available camera detected.');
        stopStream();
      }
    };

    if (navigator.mediaDevices) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    }

    return () => {
      isMounted = false;
      if (navigator.mediaDevices) {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
      stopStream();
    };
  }, []); // Run on mount

  const activeDevice = devices.find((d) => d.deviceId === selectedDeviceId) || devices[0] || null;

  return (
    <CameraContext.Provider
      value={{
        devices,
        selectedDeviceId,
        activeDevice,
        activeStream,
        permissionStatus,
        cameraError,
        isLoading,
        isMirror,
        resolution,
        selectCamera,
        refreshDevices,
        startStream,
        stopStream,
        toggleMirror,
      }}
    >
      {children}
    </CameraContext.Provider>
  );
}

export function useCamera() {
  const ctx = useContext(CameraContext);
  if (!ctx) {
    throw new Error('useCamera must be used within a CameraProvider');
  }
  return ctx;
}
