import React, { useState, useRef, useEffect, useCallback } from 'react';

/**
 * ReceiptCapture - two ways to get a receipt image into the OCR scanner:
 *  1. Upload Photo: click to browse or drag & drop an image file.
 *  2. Use Camera:   live camera preview (getUserMedia) with capture / retake / switch camera.
 *     Where live camera access is unavailable (insecure http origin, no camera, old browser) it
 *     falls back to the device's native camera picker (<input capture="environment">).
 *
 * Props:
 *  - onImage(file: File)  called with the chosen or captured image
 *  - previewUrl           data URL of the image currently being scanned (optional)
 *  - fileName             name shown under the preview (optional)
 *  - disabled             true while OCR is running
 *  - onError(message)     validation / camera errors
 */
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/gif'];
const MAX_BYTES = 8 * 1024 * 1024;

function cameraErrorMessage(err) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera permission was denied. Allow camera access in your browser settings, or use Upload Photo.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. Use Upload Photo instead.';
    case 'NotReadableError':
      return 'The camera is being used by another app. Close it and try again.';
    default:
      return 'Could not start the camera. Use Upload Photo instead.';
  }
}

export default function ReceiptCapture({ onImage, previewUrl = null, fileName = '', disabled = false, onError = () => {} }) {
  const [mode, setMode] = useState('choose'); // choose | camera | captured
  const [isDragging, setIsDragging] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [devices, setDevices] = useState([]);
  const [deviceIndex, setDeviceIndex] = useState(0);
  const [capturedUrl, setCapturedUrl] = useState(null);
  const [capturedFile, setCapturedFile] = useState(null);

  const videoRef = useRef(null);
  const modeRef = useRef('choose');
  modeRef.current = mode;
  const streamRef = useRef(null);
  const uploadInputRef = useRef(null);
  const nativeCameraInputRef = useRef(null);

  const liveCameraSupported = typeof navigator !== 'undefined'
    && Boolean(navigator.mediaDevices?.getUserMedia)
    && (typeof window === 'undefined' || window.isSecureContext !== false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  // Always release the camera when leaving the page
  useEffect(() => stopCamera, [stopCamera]);

  // Attach the stream once the <video> element is on screen (it mounts after mode switches to 'camera')
  useEffect(() => {
    const video = videoRef.current;
    if (mode === 'camera' && video && streamRef.current && video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
      video.play().catch(() => {});
    }
  }, [mode, cameraStarting]);

  // Free the captured image's object URL when it is replaced
  useEffect(() => () => { if (capturedUrl) URL.revokeObjectURL(capturedUrl); }, [capturedUrl]);

  const acceptFile = (file) => {
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      onError('Please choose a PNG, JPG, WebP, BMP or GIF image of the receipt.');
      return;
    }
    if (file.size > MAX_BYTES) {
      onError('Receipt image must be under 8MB.');
      return;
    }
    onImage(file);
  };

  const startCamera = async (index = deviceIndex) => {
    setCameraError('');
    if (!liveCameraSupported) {
      // Phones / insecure origins: hand over to the native camera app
      nativeCameraInputRef.current?.click();
      return;
    }
    stopCamera();
    setCameraStarting(true);
    setMode('camera');
    try {
      const deviceId = devices[index]?.deviceId;
      const constraints = {
        audio: false,
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
      };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (firstErr) {
        if (firstErr?.name === 'NotAllowedError' || firstErr?.name === 'SecurityError') throw firstErr;
        // A camera that was just released can be briefly unavailable: retry once with any camera
        await new Promise((resolve) => setTimeout(resolve, 400));
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      streamRef.current = stream;
      // The camera can drop out (unplugged, taken by another app, phone tab backgrounded)
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (streamRef.current !== stream) return;
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (modeRef.current === 'camera') {
          const message = 'The camera stopped (it may have been disconnected or used by another app). Try again or use Upload Photo.';
          setMode('choose');
          setCameraError(message);
          onError(message);
        }
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      // Device labels are only available after permission is granted
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      const activeId = stream.getVideoTracks()[0]?.getSettings?.().deviceId;
      const activeIndex = cams.findIndex((c) => c.deviceId === activeId);
      if (activeIndex >= 0) setDeviceIndex(activeIndex);
    } catch (err) {
      stopCamera();
      setMode('choose');
      const message = cameraErrorMessage(err);
      setCameraError(message);
      onError(message);
    } finally {
      setCameraStarting(false);
    }
  };

  const switchCamera = () => {
    if (devices.length < 2) return;
    const next = (deviceIndex + 1) % devices.length;
    setDeviceIndex(next);
    startCamera(next);
  };

  const closeCamera = () => {
    stopCamera();
    setMode('choose');
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) {
        onError('Could not capture the photo. Please try again.');
        return;
      }
      const file = new File([blob], `receipt-camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setCapturedFile(file);
      setCapturedUrl(URL.createObjectURL(blob));
      // The camera stays on while the photo is reviewed so Retake is instant
      setMode('captured');
    }, 'image/jpeg', 0.92);
  };

  const retake = () => {
    setCapturedFile(null);
    setCapturedUrl(null);
    if (streamRef.current?.active) setMode('camera');
    else startCamera();
  };

  const discardCapture = () => {
    stopCamera();
    setCapturedFile(null);
    setCapturedUrl(null);
    setMode('choose');
  };

  const useCapturedPhoto = () => {
    stopCamera();
    if (capturedFile) acceptFile(capturedFile);
    setCapturedFile(null);
    setCapturedUrl(null);
    setMode('choose');
  };

  const optionCardStyle = (active) => ({
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.25rem',
    padding: '1.75rem 1.25rem',
    borderRadius: '20px',
    background: active ? 'rgba(139, 92, 246, 0.16)' : 'rgba(7, 21, 46, 0.6)',
    border: `2px dashed ${active ? '#8b5cf6' : 'rgba(139, 92, 246, 0.45)'}`,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.6 : 1,
    transition: 'all 0.2s ease',
    textAlign: 'center',
    color: '#ffffff',
    width: '100%',
    font: 'inherit'
  });

  const pillButton = (variant = 'ghost') => ({
    padding: '0.6rem 1.1rem',
    borderRadius: '9999px',
    fontSize: '0.88rem',
    fontWeight: 700,
    cursor: 'pointer',
    border: variant === 'primary' ? '1px solid rgba(255,255,255,0.25)' : '1px solid rgba(255,255,255,0.18)',
    background: variant === 'primary' ? 'linear-gradient(135deg, #8b5cf6, #6d28d9)' : 'rgba(255,255,255,0.08)',
    color: '#ffffff',
    boxShadow: variant === 'primary' ? '0 6px 18px rgba(139, 92, 246, 0.45)' : 'none'
  });

  return (
    <div className="receipt-capture">
      {/* Hidden inputs */}
      <input
        ref={uploadInputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(',')}
        style={{ display: 'none' }}
        onChange={(e) => { acceptFile(e.target.files?.[0]); e.target.value = ''; }}
        aria-label="Upload receipt image"
      />
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={(e) => { acceptFile(e.target.files?.[0]); e.target.value = ''; }}
        aria-label="Take receipt photo with camera"
      />

      {mode === 'choose' && (
        <div className="receipt-capture-options">
          {/* Option 1: Upload / drag & drop */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => uploadInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); if (!disabled) setIsDragging(true); }}
            onDragEnter={(e) => { e.preventDefault(); if (!disabled) setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (!disabled) acceptFile(e.dataTransfer.files?.[0]);
            }}
            style={optionCardStyle(isDragging)}
          >
            <span style={{ fontSize: '2.3rem', marginBottom: '0.35rem' }}>{isDragging ? '📥' : '🖼️'}</span>
            <span style={{ fontSize: '1.05rem', fontWeight: 700 }}>Upload Photo</span>
            <span style={{ fontSize: '0.8rem', color: '#93c5fd' }}>
              {isDragging ? 'Drop the image to scan it' : 'Click to browse or drag & drop a PNG / JPG (max 8MB)'}
            </span>
          </button>

          {/* Option 2: Live camera */}
          <button
            type="button"
            disabled={disabled || cameraStarting}
            onClick={() => startCamera()}
            style={optionCardStyle(false)}
          >
            <span style={{ fontSize: '2.3rem', marginBottom: '0.35rem' }}>📷</span>
            <span style={{ fontSize: '1.05rem', fontWeight: 700 }}>{cameraStarting ? 'Starting camera…' : 'Use Camera'}</span>
            <span style={{ fontSize: '0.8rem', color: '#93c5fd' }}>
              {liveCameraSupported ? 'Take a live photo of the bill with your webcam or phone camera' : 'Opens your phone camera to photograph the bill'}
            </span>
          </button>
        </div>
      )}

      {/* Live camera view */}
      {mode === 'camera' && (
        <div style={{ borderRadius: '20px', overflow: 'hidden', border: '1px solid rgba(139, 92, 246, 0.5)', background: '#020617' }}>
          <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', maxHeight: '60vh', background: '#000' }}>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
            />
            {/* Framing guide */}
            <div aria-hidden="true" style={{
              position: 'absolute',
              inset: '8% 18%',
              border: '2px solid rgba(255, 255, 255, 0.75)',
              borderRadius: '14px',
              boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.35)',
              pointerEvents: 'none'
            }} />
            <div style={{
              position: 'absolute', top: '0.75rem', left: 0, right: 0, textAlign: 'center',
              fontSize: '0.8rem', fontWeight: 600, color: '#e2e8f0', textShadow: '0 1px 4px rgba(0,0,0,0.8)'
            }}>
              {cameraStarting ? 'Starting camera…' : 'Fit the whole bill inside the frame, flat and well lit'}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.6rem', padding: '0.9rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={closeCamera} style={pillButton()}>Cancel</button>
            <button type="button" onClick={capturePhoto} disabled={cameraStarting} style={pillButton('primary')} aria-label="Capture photo">
              📸 Capture
            </button>
            {devices.length > 1 && (
              <button type="button" onClick={switchCamera} style={pillButton()} title={devices[(deviceIndex + 1) % devices.length]?.label || 'Next camera'}>
                🔄 Switch Camera
              </button>
            )}
          </div>
        </div>
      )}

      {/* Captured photo review */}
      {mode === 'captured' && capturedUrl && (
        <div style={{ borderRadius: '20px', overflow: 'hidden', border: '1px solid rgba(139, 92, 246, 0.5)', background: '#020617' }}>
          <img src={capturedUrl} alt="Captured receipt" style={{ width: '100%', maxHeight: '60vh', objectFit: 'contain', display: 'block', background: '#000' }} />
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', padding: '0.9rem', flexWrap: 'wrap' }}>
            <button type="button" onClick={discardCapture} style={pillButton()}>Cancel</button>
            <button type="button" onClick={retake} style={pillButton()}>↺ Retake</button>
            <button type="button" onClick={useCapturedPhoto} style={pillButton('primary')}>✓ Use Photo &amp; Scan</button>
          </div>
        </div>
      )}

      {cameraError && mode === 'choose' && (
        <div style={{ marginTop: '0.75rem', fontSize: '0.82rem', color: '#fca5a5' }}>⚠️ {cameraError}</div>
      )}

      {/* Image currently being scanned */}
      {previewUrl && mode === 'choose' && (
        <div style={{
          marginTop: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.75rem',
          padding: '0.6rem 0.75rem', borderRadius: '14px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)'
        }}>
          <img src={previewUrl} alt="Receipt being scanned" style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.2)' }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {fileName || 'Receipt photo'}
            </div>
            <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Scanned with Tesseract.js OCR. Upload or capture again to replace it.</div>
          </div>
        </div>
      )}

      <style>{`
        .receipt-capture-options {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0.9rem;
        }
        .receipt-capture-options button:not(:disabled):hover {
          border-color: #8b5cf6 !important;
          background: rgba(139, 92, 246, 0.1) !important;
        }
        @media (max-width: 600px) {
          .receipt-capture-options { grid-template-columns: 1fr; }
        }
      `}</style>
    </div>
  );
}
