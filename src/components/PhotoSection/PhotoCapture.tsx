// src/components/PhotoSection/PhotoCapture.tsx
import React, { useState, Suspense, lazy } from 'react';
import {
  Camera,
  Upload,
  RotateCw,
  X,
  AlertCircle,
  RefreshCw,
  FileText,
  ArrowRight,
  ArrowDown,
  ExternalLink,
} from 'lucide-react';
import { useCamera } from '@/hooks/useCamera';
import { preferencesService } from '@/services/preferencesService';

const ImageCropperModal = lazy(() =>
  import('@/components/ImageEditor/ImageCropperModal').then((m) => ({
    default: m.ImageCropperModal,
  }))
);

interface PhotoCaptureProps {
  onPhotoProcessed: (imageBase64: string) => Promise<void>;
  isProcessing: boolean;
  processingProgress: number;
  processingStage?: string;
  processingStatusMessage?: string;
  processingElapsedSeconds?: number;
  onCancelProcessing?: () => void;
  recognitionError?: string | null;
  onClearError?: () => void;
  onManualEntryWithPhoto?: (photoUrl: string) => void;
  isReadOnlyViewer?: boolean;
}

function getStageBadgeLabel(stage?: string): string {
  switch (stage) {
    case 'preparing':
      return 'Preparing image';
    case 'validating':
      return 'Validating image';
    case 'connecting':
      return 'Connecting to AI';
    case 'analyzing':
      return 'Analyzing material';
    case 'extracting':
      return 'Extracting details';
    case 'validating_extracted':
      return 'Validating details';
    case 'preparing_review':
      return 'Preparing review';
    case 'complete':
      return 'Completed';
    default:
      return 'Processing';
  }
}

function formatElapsed(seconds: number = 0): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s < 10 ? '0' : ''}${s} elapsed`;
}

function isRetryMessage(msg?: string): boolean {
  if (!msg) return false;
  const l = msg.toLowerCase();
  return l.includes('retrying') || l.includes('interruption') || l.includes('connection');
}

export const PhotoCapture: React.FC<PhotoCaptureProps> = ({
  onPhotoProcessed,
  isProcessing,
  processingProgress,
  processingStage,
  processingStatusMessage,
  processingElapsedSeconds,
  onCancelProcessing,
  recognitionError,
  onClearError,
  onManualEntryWithPhoto,
}) => {
  const {
    videoRef,
    canvasRef,
    fileInputRef,
    nativeCameraInputRef,
    isCapturing,
    flashActive,
    cameraError,
    startCamera,
    stopCamera,
    capturePhoto,
    toggleFacingMode,
    triggerNativeCamera,
    triggerFileUpload,
    handleFileChange,
    clearCameraError,
  } = useCamera();

  const [preview, setPreview] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Image Cropper modal state
  const [rawImageForCrop, setRawImageForCrop] = useState<string | null>(null);
  const [isCropperOpen, setIsCropperOpen] = useState<boolean>(false);

  const isGenuineMobile =
    typeof navigator !== 'undefined' &&
    /android|iphone|ipad|ipod/i.test(navigator.userAgent || '') &&
    ((navigator.maxTouchPoints || 0) > 0 || (typeof window !== 'undefined' && 'ontouchstart' in window));

  const handleTakePhoto = () => {
    const preferNative = preferencesService.getPreferences().cameraPreference === 'native';

    // On mobile phones with native preference (or unavailable getUserMedia), launch mobile camera app directly.
    // On desktop/laptop, ALWAYS open the live webcam viewfinder via startCamera() — never hijack to file upload.
    if (isGenuineMobile && preferNative) {
      triggerNativeCamera();
    } else {
      startCamera();
    }
  };

  const handleCapture = async () => {
    try {
      const base64 = await capturePhoto();
      stopCamera();
      const { enableCropper } = preferencesService.getPreferences();
      if (enableCropper) {
        setRawImageForCrop(base64);
        setIsCropperOpen(true);
      } else {
        setPreview(base64);
        await onPhotoProcessed(base64);
      }
    } catch (e) {
      console.error('Capture failed:', e);
    }
  };

  const handleUploadedFile = async (base64: string) => {
    stopCamera();
    clearCameraError();
    setUploadError(null);

    if (base64.startsWith('data:application/pdf')) {
      setPreview(base64);
      await onPhotoProcessed(base64);
      return;
    }

    const { enableCropper } = preferencesService.getPreferences();
    if (enableCropper) {
      setRawImageForCrop(base64);
      setIsCropperOpen(true);
    } else {
      setPreview(base64);
      await onPhotoProcessed(base64);
    }
  };

  const handleFileError = (err: string) => {
    setUploadError(err);
    setPreview(null);
  };

  const handleCropConfirmed = async (croppedBase64: string) => {
    setIsCropperOpen(false);
    setRawImageForCrop(null);
    setPreview(croppedBase64);
    await onPhotoProcessed(croppedBase64);
  };

  const handleCropCancelled = () => {
    setIsCropperOpen(false);
    setRawImageForCrop(null);
  };

  return (
    <section style={{ width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Hidden canvas for taking video frames */}
      <canvas ref={canvasRef} style={{ display: 'none' }} />

      {/* Hidden file input for gallery/upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,application/pdf"
        tabIndex={-1}
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
          opacity: 0,
          pointerEvents: 'none',
        }}
        onChange={(e) => handleFileChange(e, handleUploadedFile, handleFileError)}
      />

      {/* Hidden native camera capture input for reliable mobile photo snapping */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
          opacity: 0,
          pointerEvents: 'none',
        }}
        onChange={(e) => handleFileChange(e, handleUploadedFile, handleFileError)}
      />

      {/* Interactive Image Cropper & Orientation Editor Modal (Lazy Loaded) */}
      {rawImageForCrop && isCropperOpen && (
        <Suspense fallback={null}>
          <ImageCropperModal
            isOpen={isCropperOpen}
            imageBase64={rawImageForCrop}
            onConfirm={handleCropConfirmed}
            onCancel={handleCropCancelled}
          />
        </Suspense>
      )}

      {/* Streamlined Capture Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
        <h1 style={{ margin: 0 }}>CAPTURE MATERIAL</h1>

        {isCapturing && (
          <button
            type="button"
            onClick={stopCamera}
            className="btn-icon"
            title="Close camera"
            aria-label="Close camera"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Camera Live Viewfinder Area */}
      {isCapturing && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '320px',
            borderRadius: '2px',
            overflow: 'hidden',
            backgroundColor: '#0F172A',
            border: '2px solid var(--color-border)',
            boxShadow: 'var(--shadow-hard-sm)',
          }}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />

          {flashActive && <div className="camera-flash-overlay" />}

          <div
            style={{
              position: 'absolute',
              inset: '20px',
              border: '2px dashed rgba(217, 249, 157, 0.85)',
              borderRadius: '2px',
              pointerEvents: 'none',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'center',
              paddingTop: '10px',
            }}
          >
            <span
              style={{
                background: '#1E293B',
                color: '#FFFFFF',
                fontSize: '11px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '2px',
                textTransform: 'uppercase',
              }}
            >
              Align material or invoice within frame
            </span>
          </div>

          <div
            style={{
              position: 'absolute',
              bottom: '16px',
              left: 0,
              right: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '20px',
              zIndex: 10,
            }}
          >
            <button
              type="button"
              onClick={toggleFacingMode}
              className="btn-icon"
              style={{ background: '#FFFFFF', color: '#1E293B' }}
              title="Flip camera"
              aria-label="Flip camera"
            >
              <RotateCw size={16} />
            </button>

            <button
              type="button"
              onClick={handleCapture}
              disabled={isProcessing}
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                background: '#FFFFFF',
                border: '3px solid #1E293B',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '3px 3px 0 #1E293B',
              }}
              aria-label="Take picture"
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  background: 'var(--accent-lime)',
                  border: '2px solid #1E293B',
                }}
              />
            </button>

            <button
              type="button"
              onClick={stopCamera}
              className="btn-icon"
              style={{ background: 'var(--accent-danger)', color: 'var(--accent-danger-text)' }}
              title="Cancel"
              aria-label="Cancel"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* 1. EXTRACTION PROGRESS PANEL */}
      {isProcessing && (
        <div
          data-testid="extraction-container"
          className="bento-featured-shadow"
          style={{
            width: '100%',
            minHeight: '300px',
            padding: '22px 20px',
            background: '#FFFFFF',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '14px',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
            {preview && (
              <div
                style={{
                  width: '60px',
                  height: '60px',
                  borderRadius: '2px',
                  overflow: 'hidden',
                  border: '2px solid var(--color-border)',
                  background: '#FFFFFF',
                  marginBottom: '10px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {preview.startsWith('data:application/pdf') ? (
                  <FileText size={26} strokeWidth={2.2} color="#1E293B" />
                ) : (
                  <img src={preview} alt="Material thumbnail" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                )}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <RefreshCw size={16} color="#1E293B" className="animate-spin" />
              <h3 style={{ fontSize: '16px', margin: 0 }}>Recognizing Material</h3>
            </div>

            <span className="badge badge-lavender">{getStageBadgeLabel(processingStage)}</span>
          </div>

          <div style={{ width: '100%', boxSizing: 'border-box' }}>
            <div
              style={{
                width: '100%',
                height: '16px',
                backgroundColor: '#F8FAFC',
                borderRadius: '2px',
                border: '2px solid var(--color-border)',
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              <div
                style={{
                  width: `${Math.max(5, Math.min(100, processingProgress))}%`,
                  height: '100%',
                  backgroundColor: 'var(--accent-lime)',
                  borderRight: '2px solid var(--color-border)',
                  transition: 'width 0.35s ease-out',
                }}
              />
            </div>

            <div
              className="tabular-nums"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '8px',
                fontSize: '12px',
                color: 'var(--text-secondary)',
                fontWeight: 700,
              }}
            >
              <span style={{ color: 'var(--text-primary)' }}>{processingProgress}%</span>
              <span>{formatElapsed(processingElapsedSeconds)}</span>
            </div>
          </div>

          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
            <p
              style={{
                fontSize: '12px',
                lineHeight: 1.45,
                textAlign: 'center',
                color: isRetryMessage(processingStatusMessage) ? '#B45309' : 'var(--text-secondary)',
                fontWeight: isRetryMessage(processingStatusMessage) ? 700 : 500,
                margin: 0,
              }}
            >
              {processingStatusMessage || 'Identifying material and specifications...'}
            </p>

            {onCancelProcessing && (
              <button
                type="button"
                onClick={onCancelProcessing}
                className="btn btn-secondary btn-sm"
                style={{ height: '34px', fontSize: '11px' }}
              >
                Cancel Extraction
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. RECOGNITION FAILURE ERROR PANEL */}
      {recognitionError && !isProcessing && (
        <div
          data-testid="recognition-error-panel"
          className="bento-featured-shadow"
          style={{
            width: '100%',
            padding: '18px',
            background: '#FFFFFF',
            border: '2px solid var(--color-border)',
            borderRadius: '2px',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
            {preview && (
              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '2px',
                  overflow: 'hidden',
                  border: '2px solid var(--color-border)',
                  background: 'var(--bg-surface-subtle)',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {preview.startsWith('data:application/pdf') ? (
                  <FileText size={24} strokeWidth={2.2} color="#1E293B" />
                ) : (
                  <img src={preview} alt="Material thumbnail" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                )}
              </div>
            )}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
                <AlertCircle size={17} color="#991B1B" strokeWidth={2.2} />
                <h4 style={{ fontSize: '15px', margin: 0 }}>Recognition Incomplete</h4>
              </div>
              <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0 }}>
                Your photo is preserved. Retry or enter details manually.
              </p>
            </div>
          </div>

          <div
            style={{
              background: 'var(--accent-danger)',
              border: '2px solid var(--color-border)',
              borderRadius: '2px',
              padding: '10px 12px',
              marginBottom: '14px',
              fontSize: '12px',
              color: 'var(--accent-danger-text)',
              lineHeight: 1.4,
            }}
          >
            <strong>Status:</strong> {recognitionError}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => {
                  onClearError?.();
                  if (preview) onPhotoProcessed(preview);
                }}
                className="btn btn-primary"
                style={{ flex: 1, minWidth: '150px', height: '42px' }}
              >
                <RefreshCw size={14} />
                <span>Retry</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (preview && onManualEntryWithPhoto) {
                    onManualEntryWithPhoto(preview);
                  }
                }}
                className="btn btn-secondary"
                style={{ flex: 1, minWidth: '150px', height: '42px' }}
              >
                <FileText size={14} />
                <span>Manual Entry</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClearError?.();
                setPreview(null);
                handleTakePhoto();
              }}
              className="btn btn-outline btn-sm"
              style={{ width: '100%', height: '36px', fontSize: '12px' }}
            >
              <Camera size={14} />
              <span>Take Another Photo</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. CAPTURED / UPLOADED PREVIEW */}
      {preview && !isCapturing && !isProcessing && !recognitionError && (
        <div
          className="bento-featured-shadow"
          style={{
            position: 'relative',
            width: '100%',
            borderRadius: '2px',
            overflow: 'hidden',
            background: '#FFFFFF',
            border: '2px solid var(--color-border)',
          }}
        >
          {preview.startsWith('data:application/pdf') ? (
            <div
              style={{
                padding: '28px 18px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--accent-sky)',
                gap: '10px',
              }}
            >
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '2px',
                  background: 'var(--accent-lime)',
                  border: '2px solid var(--color-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FileText size={24} strokeWidth={2.2} color="#1E293B" />
              </div>
              <div style={{ textAlign: 'center' }}>
                <h4 style={{ margin: 0, fontSize: '15px' }}>PDF Invoice Attached</h4>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-secondary)' }}>
                  Ready for AI material and line-item extraction
                </p>
              </div>
            </div>
          ) : (
            <img
              src={preview}
              alt="Material preview"
              style={{ width: '100%', maxHeight: '240px', objectFit: 'contain', display: 'block', background: '#F8FAFC' }}
            />
          )}

          <div
            style={{
              padding: '12px',
              background: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              borderTop: '2px solid var(--color-border)',
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                handleTakePhoto();
              }}
              className="btn btn-secondary"
              style={{ flex: 1, minWidth: '120px' }}
            >
              <Camera size={14} />
              <span>Retake</span>
            </button>

            <button
              type="button"
              onClick={() => onPhotoProcessed(preview)}
              className="btn btn-primary"
              style={{ flex: 1, minWidth: '150px' }}
            >
              <ArrowRight size={14} strokeWidth={2.3} />
              <span>Extract Details</span>
            </button>
          </div>
        </div>
      )}

      {/* Initial Action Buttons when camera is inactive and no preview */}
      {!isCapturing && !preview && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {(cameraError === 'IFRAME_BLOCKED' || cameraError === 'PERMISSION_DENIED' || cameraError === 'NO_CAMERA_API') && (
            <div
              style={{
                background: 'var(--accent-lavender-soft)',
                border: '2px solid var(--color-border)',
                padding: '14px',
                borderRadius: '2px',
                color: 'var(--text-primary)',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13px' }}>
                  <Camera size={16} color="#1E293B" />
                  <span>
                    {cameraError === 'IFRAME_BLOCKED'
                      ? 'Open App in Full Tab for Camera'
                      : cameraError === 'NO_CAMERA_API'
                      ? 'Camera Requires Secure Browser Tab'
                      : 'Allow Camera Permission'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearCameraError}
                  className="btn-icon"
                  style={{ width: '26px', height: '26px' }}
                  aria-label="Dismiss"
                >
                  <X size={13} />
                </button>
              </div>
              <p style={{ margin: '0 0 10px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                {cameraError === 'IFRAME_BLOCKED'
                  ? 'Browser security disables webcam access inside embedded preview frames. Open in a full browser tab to launch your camera directly.'
                  : cameraError === 'NO_CAMERA_API'
                  ? 'Live webcam streaming requires an HTTPS top-level browser tab.'
                  : 'Camera permission was blocked. Click the camera icon in your browser address bar to allow access, then retry.'}
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {cameraError === 'IFRAME_BLOCKED' && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary btn-sm"
                    style={{ height: '38px' }}
                  >
                    <ExternalLink size={13} /> Open Camera in Full Tab
                  </a>
                )}
                <button type="button" onClick={startCamera} className={cameraError === 'IFRAME_BLOCKED' ? 'btn btn-secondary btn-sm' : 'btn btn-primary btn-sm'} style={{ height: '38px' }}>
                  <RefreshCw size={13} /> Retry Camera
                </button>
                {isGenuineMobile && (
                  <button type="button" onClick={triggerNativeCamera} className="btn btn-secondary btn-sm" style={{ height: '38px' }}>
                    <Camera size={13} /> Phone Camera App
                  </button>
                )}
              </div>
            </div>
          )}

          {cameraError === 'DEVICE_BUSY' && (
            <div
              style={{
                background: 'var(--accent-amber)',
                border: '2px solid var(--color-border)',
                padding: '14px',
                borderRadius: '2px',
                color: 'var(--text-primary)',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                <AlertCircle size={16} color="#1E293B" />
                <span>Camera Is In Use</span>
              </div>
              <p style={{ margin: '0 0 10px', lineHeight: 1.5 }}>
                Another application is using your webcam. Close it and tap Retry Camera.
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" onClick={startCamera} className="btn btn-primary btn-sm" style={{ height: '38px' }}>
                  <RefreshCw size={13} /> Retry Camera
                </button>
              </div>
            </div>
          )}

          {cameraError === 'NO_DEVICE' && (
            <div
              style={{
                background: 'var(--accent-danger)',
                border: '2px solid var(--color-border)',
                padding: '14px',
                borderRadius: '2px',
                color: 'var(--accent-danger-text)',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13px', marginBottom: '6px' }}>
                <AlertCircle size={16} color="#991B1B" />
                <span>No Camera Found</span>
              </div>
              <p style={{ margin: '0 0 10px', lineHeight: 1.5 }}>
                No camera hardware was detected on this device. Use Upload Photo below to select an image or PDF.
              </p>
              <button type="button" onClick={triggerFileUpload} className="btn btn-primary btn-sm" style={{ height: '38px' }}>
                <Upload size={13} /> Upload Photo File
              </button>
            </div>
          )}

          {cameraError &&
            cameraError !== 'PERMISSION_DENIED' &&
            cameraError !== 'IFRAME_BLOCKED' &&
            cameraError !== 'NO_CAMERA_API' &&
            cameraError !== 'DEVICE_BUSY' &&
            cameraError !== 'NO_DEVICE' && (
              <div
                style={{
                  background: 'var(--accent-danger)',
                  border: '2px solid var(--color-border)',
                  padding: '12px',
                  borderRadius: '2px',
                  color: 'var(--accent-danger-text)',
                  fontSize: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                  <AlertCircle size={15} />
                  <span style={{ fontWeight: 700 }}>{cameraError}</span>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" onClick={startCamera} className="btn btn-secondary btn-sm" style={{ height: '36px' }}>
                    <RefreshCw size={13} /> Retry Camera
                  </button>
                </div>
              </div>
            )}

          {uploadError && (
            <div
              style={{
                background: 'var(--accent-danger)',
                border: '2px solid var(--color-border)',
                padding: '10px 12px',
                borderRadius: '2px',
                color: 'var(--accent-danger-text)',
                fontSize: '12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
                <AlertCircle size={16} color="#991B1B" style={{ flexShrink: 0 }} />
                <span>{uploadError}</span>
              </div>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="btn-icon"
                style={{ width: '28px', height: '28px', flexShrink: 0 }}
                title="Dismiss"
                aria-label="Dismiss"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Side-by-side Primary CTA Buttons: TAKE PHOTO → & UPLOAD PHOTO ↓ */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '12px',
              width: '100%',
              maxWidth: '520px',
              marginTop: '4px',
            }}
          >
            <button
              type="button"
              onClick={handleTakePhoto}
              disabled={isProcessing}
              title="Take photo"
              className="btn btn-primary"
              style={{
                flex: '1 1 170px',
                minHeight: '46px',
                height: '46px',
                fontSize: '13px',
                padding: '0 16px',
              }}
              aria-label="Take photo"
            >
              <Camera size={15} strokeWidth={2.3} />
              <span>TAKE PHOTO</span>
              <ArrowRight size={14} strokeWidth={2.5} />
            </button>

            <button
              type="button"
              onClick={triggerFileUpload}
              disabled={isProcessing}
              title="Upload photo"
              className="btn btn-secondary"
              style={{
                flex: '1 1 170px',
                minHeight: '46px',
                height: '46px',
                fontSize: '13px',
                padding: '0 16px',
              }}
              aria-label="Upload photo"
            >
              <Upload size={15} strokeWidth={2.3} />
              <span>UPLOAD PHOTO</span>
              <ArrowDown size={14} strokeWidth={2.5} />
            </button>
          </div>

          <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)' }}>
            Supports JPG, PNG, WebP photos and PDF invoices
          </p>
        </div>
      )}
    </section>
  );
};
