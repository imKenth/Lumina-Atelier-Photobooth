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
const CAMERA_INITIALIZATION_TIMEOUT_MS = 15000;

function stopMediaStream(stream) {
  stream?.getTracks().forEach((track) => {
    track.onended = null;
    try {
      track.stop();
    } catch {
      // Tracks can already be stopped by the browser.
    }
  });
}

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
  const cameraActiveRef = useRef(false);
  const streamRequestRef = useRef(0);
  const selectedDeviceIdRef = useRef(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;

  const stopActiveStream = useCallback(() => {
    stopMediaStream(activeStreamRef.current);
    activeStreamRef.current = null;
    setActiveStream(null);
    setResolution({ width: 0, height: 0 });
  }, []);

  const stopStream = useCallback(() => {
    streamRequestRef.current += 1;
    stopActiveStream();
  }, [stopActiveStream]);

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
      const requestId = ++streamRequestRef.current;
      stopActiveStream();
      setCameraError(null);
      setIsLoading(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access (getUserMedia) is not supported in this runtime.');
        setIsLoading(false);
        return null;
      }

      const videoConstraints = {
        width: { ideal: 1920, min: 640 },
        height: { ideal: 1080, min: 480 },
        frameRate: { ideal: 30, min: 15 },
      };

      if (targetDeviceId) {
        videoConstraints.deviceId = { exact: targetDeviceId };
      }

      const getStreamWithTimeout = async (constraints) => {
        let timeoutId;
        const request = navigator.mediaDevices.getUserMedia(constraints);
        request.then(
          (stream) => {
            if (requestId !== streamRequestRef.current || !cameraActiveRef.current) {
              stopMediaStream(stream);
            }
          },
          () => {}
        );
        const timeout = new Promise((_, reject) => {
          timeoutId = setTimeout(() => {
            const error = new Error('Camera initialization timed out.');
            error.name = 'CameraTimeoutError';
            reject(error);
          }, CAMERA_INITIALIZATION_TIMEOUT_MS);
        });

        try {
          return await Promise.race([request, timeout]);
        } finally {
          clearTimeout(timeoutId);
        }
      };

      try {
        let stream;
        try {
          stream = await getStreamWithTimeout({
            video: videoConstraints,
            audio: false,
          });
        } catch (error) {
          if (error.name !== 'OverconstrainedError') throw error;
          stream = await getStreamWithTimeout({
            video: targetDeviceId ? { deviceId: { exact: targetDeviceId } } : true,
            audio: false,
          });
        }

        if (requestId !== streamRequestRef.current || !cameraActiveRef.current) {
          stopMediaStream(stream);
          return null;
        }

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

          // A disconnected camera can only trigger recovery for the current stream.
          videoTrack.onended = () => {
            if (
              !cameraActiveRef.current ||
              activeStreamRef.current !== stream ||
              requestId !== streamRequestRef.current
            ) return;
            setCameraError('Camera was disconnected or unmounted.');
            stopActiveStream();
            refreshDevices().then((updated) => {
              if (cameraActiveRef.current && updated.length > 0) {
                const fallback = updated[0];
                toast.warning(`Camera disconnected. Switching to ${fallback.displayName}...`);
                selectCamera(fallback.deviceId);
              } else if (cameraActiveRef.current) {
                toast.error('All cameras disconnected. Please connect a USB or built-in webcam.');
              }
            });
          };
        }

        // Re-enumerate devices now that permissions have been granted (labels will be populated)
        await refreshDevices();
        if (requestId !== streamRequestRef.current) return null;
        setIsLoading(false);
        return stream;
      } catch (err) {
        if (requestId !== streamRequestRef.current) return null;
        if (err.name === 'CameraTimeoutError') {
          streamRequestRef.current += 1;
          setCameraError('Camera initialization timed out. Check the camera connection and retry.');
          setIsLoading(false);
          return null;
        }

        console.error('getUserMedia error:', err);
        setIsLoading(false);
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setPermissionStatus('denied');
          setCameraError('Camera permission denied. Please allow camera permissions in Windows settings.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setCameraError('No camera found on this device. Please connect a USB webcam.');
        } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
          setCameraError('Camera is in use by another application. Please close other software using the camera.');
        } else {
          setCameraError(`Camera error: ${err.message || 'Failed to start video stream.'}`);
        }

        stopActiveStream();
        return null;
      }
    },
    [refreshDevices, stopActiveStream]
  );

  // Switch to a chosen camera by deviceId
  const selectCamera = useCallback(
    async (deviceId) => {
      setSelectedDeviceId(deviceId);
      localStorage.setItem(STORAGE_KEY_SELECTED_CAMERA, deviceId);
      if (!cameraActiveRef.current) return null;
      return startStream(deviceId);
    },
    [startStream]
  );

  const activateCamera = useCallback(async () => {
    cameraActiveRef.current = true;
    setCameraError(null);
    setIsLoading(true);
    const currentList = await refreshDevices();
    if (!cameraActiveRef.current) return null;

    let targetDevice = currentList.find(
      (device) => device.deviceId === selectedDeviceIdRef.current
    );
    if (!targetDevice) {
      targetDevice = currentList[0];
      const targetId = targetDevice?.deviceId || '';
      setSelectedDeviceId(targetId);
      if (targetId) localStorage.setItem(STORAGE_KEY_SELECTED_CAMERA, targetId);
    }

    if (!targetDevice) {
      setCameraError('No camera detected. Connect a built-in or USB webcam, then retry.');
      setIsLoading(false);
      return null;
    }

    return startStream(targetDevice.deviceId || undefined);
  }, [refreshDevices, startStream]);

  const deactivateCamera = useCallback(() => {
    cameraActiveRef.current = false;
    stopStream();
    setIsLoading(false);
  }, [stopStream]);

  // Toggle mirror view
  const toggleMirror = useCallback(() => {
    setIsMirror((prev) => {
      const next = !prev;
      localStorage.setItem(STORAGE_KEY_CAMERA_MIRROR, String(next));
      return next;
    });
  }, []);

  // Keep the device list current without opening the camera outside the capture screen.
  useEffect(() => {
    refreshDevices().finally(() => {
      if (!cameraActiveRef.current) setIsLoading(false);
    });

    // Listen to OS-level hardware plug / unplug events
    const handleDeviceChange = async () => {
      const updated = await refreshDevices();
      if (!cameraActiveRef.current) return;

      const currentDeviceId = activeStreamRef.current
        ?.getVideoTracks()[0]
        ?.getSettings?.().deviceId;
      const currentExists = currentDeviceId && updated.some((device) => device.deviceId === currentDeviceId);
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
      if (navigator.mediaDevices) {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
      cameraActiveRef.current = false;
      stopStream();
    };
  }, [refreshDevices, selectCamera, stopStream]);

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
        activateCamera,
        deactivateCamera,
        isCameraActive: cameraActiveRef.current,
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
