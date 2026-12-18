// src/hooks/useCamera.ts
import { useState, useRef, useCallback, useEffect } from 'react';

export const useCamera = () => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [isCapturing, setIsCapturing] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [flashActive, setFlashActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [canUseLiveWebcam, setCanUseLiveWebcam] = useState<boolean>(() => {
    try {
      const policy = (document as any).permissionsPolicy || (document as any).featurePolicy;
      if (policy && typeof policy.allowsFeature === 'function' && !policy.allowsFeature('camera')) {
        return false;
      }
    } catch {
      // Ignore policy check errors
    }
    return true;
  });

  useEffect(() => {
    let active = true;
    try {
      const policy = (document as any).permissionsPolicy || (document as any).featurePolicy;
      if (policy && typeof policy.allowsFeature === 'function' && !policy.allowsFeature('camera')) {
        setCanUseLiveWebcam(false);
        return;
      }
    } catch {
      // Ignore
    }

    if (typeof navigator !== 'undefined' && navigator.permissions && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (!active) return;
          if (status.state === 'denied') {
            setCanUseLiveWebcam(false);
          } else {
            setCanUseLiveWebcam(true);
          }
          status.onchange = () => {
            if (!active) return;
            setCanUseLiveWebcam(status.state !== 'denied');
          };
        })
        .catch(() => {
          // Ignore browsers that do not support permissions.query({ name: 'camera' })
        });
    }
    return () => {
      active = false;
    };
  }, []);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    stopTracks();
    setIsCapturing(false);
  }, [stopTracks]);

  const triggerNativeCamera = useCallback(() => {
    setCameraError(null);
    nativeCameraInputRef.current?.click();
  }, []);

  const triggerFileUpload = useCallback(() => {
    setCameraError(null);
    fileInputRef.current?.click();
  }, []);

  const clearCameraError = useCallback(() => {
    setCameraError(null);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);

    const hasMediaDevices =
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function';

    if (!hasMediaDevices) {
      setCanUseLiveWebcam(false);
      setCameraError('NO_CAMERA_API');
      return;
    }

    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;

    try {
      stopTracks();

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch (constraintErr: any) {
        console.warn('Ideal constraints failed, attempting basic video constraint:', constraintErr);
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      setCanUseLiveWebcam(true);
      setHasPermission(true);
      setIsCapturing(true);
    } catch (err: any) {
      console.warn('Camera stream error:', err);
      stopTracks();
      setHasPermission(false);
      setIsCapturing(false);

      const errName = err?.name || '';
      const errMsg = err?.message || '';
      const isDenied =
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError' ||
        errMsg.toLowerCase().includes('permission denied') ||
        errMsg.toLowerCase().includes('permissions policy');

      if (isDenied && isInIframe) {
        setCanUseLiveWebcam(false);
        setCameraError('IFRAME_BLOCKED');
      } else if (isDenied) {
        setCameraError('PERMISSION_DENIED');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError('NO_DEVICE');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError('DEVICE_BUSY');
      } else {
        setCameraError(errMsg || 'Camera permission denied or camera not available');
      }
    }
  }, [facingMode, stopTracks]);

  // Attach active MediaStream once <video ref={videoRef} /> is mounted by isCapturing=true
  useEffect(() => {
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    if (!isCapturing || !videoEl || !stream) return;

    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    videoEl.play().catch((playErr) => {
      console.warn('Video play error:', playErr);
    });
  }, [isCapturing]);

  const toggleFacingMode = useCallback(() => {
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  }, []);

  // Re-start camera when facing mode changes if already capturing
  useEffect(() => {
    if (isCapturing) {
      startCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  // Clean up tracks on unmount
  useEffect(() => {
    return () => {
      stopTracks();
    };
  }, [stopTracks]);

  const capturePhoto = useCallback((): Promise<string> => {
    return new Promise((resolve, reject) => {
      if (!videoRef.current || !canvasRef.current) {
        reject(new Error('Video or canvas ref not ready'));
        return;
      }

      setFlashActive(true);
      setTimeout(() => setFlashActive(false), 200);

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not get canvas context'));
        return;
      }

      ctx.drawImage(video, 0, 0, width, height);
      const base64 = canvas.toDataURL('image/jpeg', 0.9);

      stopCamera();
      resolve(base64);
    });
  }, [stopCamera]);

  const handleFileChange = useCallback(
    (
      e: React.ChangeEvent<HTMLInputElement>,
      onFileReady: (base64: string) => void,
      onError?: (err: string) => void
    ) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // 1. Validate file size (10MB limit)
      const MAX_SIZE = 10 * 1024 * 1024;
      if (file.size > MAX_SIZE) {
        e.target.value = '';
        const msg = `File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds the 10MB limit. Please upload a smaller file.`;
        if (onError) onError(msg);
        else setCameraError(msg);
        return;
      }

      // 2. Validate file type (any image/* or PDF)
      const fileExt = file.name.split('.').pop()?.toLowerCase();
      const isPdf = file.type === 'application/pdf' || fileExt === 'pdf';
      const isImgExt = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'heif', 'avif'].includes(
        fileExt || ''
      );
      const isImgMime = file.type.startsWith('image/');

      if (!isPdf && !isImgMime && !isImgExt) {
        e.target.value = '';
        const msg = `Unsupported file type (${file.type || fileExt || 'unknown'}). Supported formats: JPG, PNG, WebP, and PDF invoices.`;
        if (onError) onError(msg);
        else setCameraError(msg);
        return;
      }

      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        if (!result) return;

        if (isPdf) {
          onFileReady(result);
          return;
        }

        // Auto-optimize images to max 1600px & JPEG 0.85 so payloads are fast & crisp
        const img = new Image();
        img.onload = () => {
          const maxDim = 1600;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            onFileReady(canvas.toDataURL('image/jpeg', 0.85));
            return;
          }
          onFileReady(result);
        };
        img.onerror = () => {
          onFileReady(result);
        };
        img.src = result;
      };
      reader.onerror = () => {
        const msg = 'Failed to read the selected file. Please try another file.';
        if (onError) onError(msg);
        else setCameraError(msg);
      };
      reader.readAsDataURL(file);
      // Reset input value so same file can be selected again
      e.target.value = '';
    },
    []
  );

  return {
    videoRef,
    canvasRef,
    fileInputRef,
    nativeCameraInputRef,
    isCapturing,
    facingMode,
    hasPermission,
    flashActive,
    cameraError,
    canUseLiveWebcam,
    startCamera,
    stopCamera,
    capturePhoto,
    toggleFacingMode,
    triggerNativeCamera,
    triggerFileUpload,
    handleFileChange,
    clearCameraError,
  };
};
