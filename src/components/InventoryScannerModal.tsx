import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { InventoryAsset } from '../types/inventory';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { CargoPhysicalCheckModal, WorkerOption } from './CargoPhysicalCheckModal';
import {
  Scan, QrCode, Camera, MapPin, CheckCircle2, AlertTriangle,
  Box, Scale, Search, X, Check, ArrowRight,
  ClipboardCheck, UserCheck, Lock, VideoOff, RefreshCw, Image as ImageIcon, ShieldCheck, Clock,
  ZoomIn, Plus
} from 'lucide-react';
import { getAssetPhotos, compressImageToDataUrl, MAX_INVENTORY_PHOTOS } from '../utils/imageHelpers';
import { PhotoZoomModal } from './PhotoZoomModal';

interface ScannerTaskRef {
  id: string;
  assignedTo?: string;
  company?: string;
  assetIds?: string[];
  status?: string;
}

interface InventoryScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: InventoryAsset[];
  workerName: string;
  workerUid: string;
  workerCompany?: string;
  currentUserRole?: string;
  workers?: WorkerOption[];
  tasks?: ScannerTaskRef[];
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
  initialItem?: InventoryAsset | null;
}

// Haversine distance in meters
function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}

// Extract possible item identifiers from a scanned QR / Barcode payload
function extractCandidateTokens(rawCode: string): string[] {
  const cleaned = rawCode.trim().replace(/^\*+|\*+$/g, '').trim();
  const tokens = new Set<string>();
  if (cleaned) tokens.add(cleaned);

  // Format: SDX|<docId>|<itemNumber>
  if (cleaned.startsWith('SDX|')) {
    const parts = cleaned.split('|').map(p => p.trim()).filter(Boolean);
    parts.slice(1).forEach(p => tokens.add(p));
  }

  // Format: JSON payload {"id":"...","itemNumber":"...","serialNumber":"..."}
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    try {
      const parsed = JSON.parse(cleaned);
      if (parsed && typeof parsed === 'object') {
        ['id', 'itemNumber', 'serialNumber', 'hsCode'].forEach((k) => {
          if (typeof parsed[k] === 'string' && parsed[k].trim()) {
            tokens.add(parsed[k].trim());
          }
        });
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  // Format: URL with ?item= or ?id= or trailing segment
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const url = new URL(cleaned);
      ['item', 'id', 'itemNumber', 'sn', 'serialNumber'].forEach((param) => {
        const val = url.searchParams.get(param);
        if (val && val.trim()) tokens.add(val.trim());
      });
      const lastSeg = url.pathname.split('/').filter(Boolean).pop();
      if (lastSeg) tokens.add(decodeURIComponent(lastSeg).trim());
    } catch {
      // Ignore invalid URL
    }
  }

  return Array.from(tokens);
}

function matchInventoryItem(items: InventoryAsset[], rawCode: string): InventoryAsset | null {
  const tokens = extractCandidateTokens(rawCode).map(t => t.toLowerCase());
  if (tokens.length === 0) return null;

  // 1. Exact ID or itemNumber or serialNumber match
  for (const token of tokens) {
    const exact = items.find((item) => {
      const id = (item.id || '').trim().toLowerCase();
      const num = (item.itemNumber || '').trim().toLowerCase();
      const sn = (item.serialNumber || '').trim().toLowerCase();
      return id === token || (num && num === token) || (sn && sn === token);
    });
    if (exact) return exact;
  }

  // 2. HS code or partial match if unique
  for (const token of tokens) {
    if (token.length < 3) continue;
    const partialMatches = items.filter((item) => {
      const num = (item.itemNumber || '').trim().toLowerCase();
      const sn = (item.serialNumber || '').trim().toLowerCase();
      const hs = (item.hsCode || '').trim().toLowerCase();
      return num === token || sn === token || hs === token || (num && token.includes(num)) || (sn && token.includes(sn));
    });
    if (partialMatches.length === 1) return partialMatches[0];
  }

  return null;
}

export const InventoryScannerModal: React.FC<InventoryScannerModalProps> = ({
  isOpen,
  onClose,
  items,
  workerName,
  workerUid,
  workerCompany = '',
  currentUserRole = 'worker',
  workers = [],
  tasks = [],
  showToast,
  initialItem = null
}) => {
  const [scannedItem, setScannedItem] = useState<InventoryAsset | null>(initialItem);
  const [searchTerm, setSearchTerm] = useState('');
  const [isScanningActive, setIsScanningActive] = useState(false);
  const [workerGps, setWorkerGps] = useState<{ lat: number; lng: number } | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [hasScannedSuccessfully, setHasScannedSuccessfully] = useState(false);
  const [isCheckModalOpen, setIsCheckModalOpen] = useState(false);

  // Real camera & QR decoding states
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isCameraStarting, setIsCameraStarting] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastDecodedCode, setLastDecodedCode] = useState<string | null>(null);
  const [qrVerifiedMatch, setQrVerifiedMatch] = useState(false);
  const [scanFeedbackError, setScanFeedbackError] = useState<string | null>(null);
  const [isDecodingPhoto, setIsDecodingPhoto] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<{
    photos: string[];
    index: number;
    title: string;
  } | null>(null);
  const [isUploadingQuickPhoto, setIsUploadingQuickPhoto] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameScanRef = useRef<number>(0);
  const barcodeDetectorRef = useRef<any>(null);
  const lastMismatchRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isSupervisorUser = ['supervisor', 'admin', 'hse-officer', 'supplier-admin'].includes(
    (currentUserRole || '').toLowerCase()
  );

  const matchesExplicitAssignee = (target: InventoryAsset | null) => {
    if (!target) return false;
    const assignedUid = (target.physicalCheckAssignedTo || '').trim();
    const assignedName = (target.physicalCheckAssignedName || '').trim().toLowerCase();
    const myName = (workerName || '').trim().toLowerCase();
    if (assignedUid && workerUid && assignedUid === workerUid) return true;
    if (!assignedUid && assignedName && myName && assignedName === myName) return true;
    return false;
  };

  const hasExplicitOtherAssignee = (target: InventoryAsset | null) => {
    if (!target) return false;
    const assignedUid = (target.physicalCheckAssignedTo || '').trim();
    const assignedName = (target.physicalCheckAssignedName || '').trim().toLowerCase();
    if (!assignedUid && !assignedName) return false;
    return !matchesExplicitAssignee(target);
  };

  const findMatchingAuthorizedTask = (target: InventoryAsset | null) => {
    if (!target || hasExplicitOtherAssignee(target)) return undefined;
    return tasks.find(
      (t) =>
        t.status !== 'rejected' &&
        Array.isArray(t.assetIds) &&
        t.assetIds.includes(target.id) &&
        ((workerUid && t.assignedTo === workerUid) ||
          (!t.assignedTo && workerCompany && t.company === workerCompany))
    );
  };

  const isItemAssignedToCurrentWorker = (target: InventoryAsset | null) => {
    if (!target) return false;
    if (isSupervisorUser) return true;
    if (hasExplicitOtherAssignee(target)) return false;
    if (matchesExplicitAssignee(target)) return true;
    if (findMatchingAuthorizedTask(target)) return true;
    return false;
  };

  const canEditScannedItem = isItemAssignedToCurrentWorker(scannedItem);

  const handleQuickScannerPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!scannedItem || files.length === 0) return;
    if (!canEditScannedItem) {
      showToast(`Only ${scannedItem.physicalCheckAssignedName || 'assigned worker'} can upload photos`, 'error');
      return;
    }

    const existing = getAssetPhotos(scannedItem);
    const remaining = MAX_INVENTORY_PHOTOS - existing.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_INVENTORY_PHOTOS} photos reached for this item`, 'error');
      return;
    }

    setIsUploadingQuickPhoto(true);
    try {
      const compressed = await Promise.all(files.slice(0, remaining).map((f) => compressImageToDataUrl(f)));
      const nextPhotos = [...existing, ...compressed.filter(Boolean)].slice(0, MAX_INVENTORY_PHOTOS);
      const payload: Record<string, any> = {
        photoUrls: nextPhotos,
        photoUrl: nextPhotos[0] || ''
      };
      if (!scannedItem.physicalCheckTaskId) {
        const matchingTask = findMatchingAuthorizedTask(scannedItem);
        if (matchingTask?.id) {
          payload.physicalCheckTaskId = matchingTask.id;
        }
      }
      await updateDoc(doc(db, 'assets', scannedItem.id), payload);
      setScannedItem((prev) =>
        prev ? { ...prev, photoUrls: nextPhotos, photoUrl: nextPhotos[0] || '' } : prev
      );
      showToast(`Saved photo (${nextPhotos.length}/${MAX_INVENTORY_PHOTOS})`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${scannedItem.id}`);
      showToast('Failed to upload item photo', 'error');
    } finally {
      setIsUploadingQuickPhoto(false);
    }
  };

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
    setIsCameraStarting(false);
    setIsScanningActive(false);
  }, []);

  const handleDecodedRawCode = useCallback(
    (rawCode: string, source: 'camera' | 'photo') => {
      const trimmed = rawCode.trim();
      if (!trimmed) return;

      setLastDecodedCode(trimmed);
      const matched = matchInventoryItem(items, trimmed);

      if (matched) {
        stopCamera();
        setScanFeedbackError(null);
        setCameraError(null);
        setScannedItem(matched);
        setQrVerifiedMatch(true);
        setHasScannedSuccessfully(false);
        showToast(
          `QR Verified (${source === 'camera' ? 'Camera' : 'Photo'}): ${matched.itemNumber || matched.name}`,
          'success'
        );
      } else {
        const now = Date.now();
        const isDuplicateRecent =
          lastMismatchRef.current.code === trimmed && now - lastMismatchRef.current.time < 2500;
        if (!isDuplicateRecent) {
          lastMismatchRef.current = { code: trimmed, time: now };
          const msg =
            items.length === 0
              ? `Scanned "${trimmed}", but no Physical Check items are assigned to ${workerName}.`
              : `Scanned "${trimmed}" — not found in your assigned Physical Check items.`;
          setScanFeedbackError(msg);
          showToast(msg, 'error');
        }
      }
    },
    [items, stopCamera, showToast, workerName]
  );

  // Decode QR or Barcode from an HTMLCanvasElement
  const detectCodeFromCanvas = useCallback(async (canvas: HTMLCanvasElement): Promise<string | null> => {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width === 0 || canvas.height === 0) return null;

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const qrResult = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'attemptBoth',
    });
    if (qrResult?.data) {
      return qrResult.data;
    }

    // Fallback to native BarcodeDetector (supports 1D barcodes & QR in Chrome/Android/Edge)
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (BarcodeDetectorCtor) {
      try {
        if (!barcodeDetectorRef.current) {
          try {
            barcodeDetectorRef.current = new BarcodeDetectorCtor({
              formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'data_matrix'],
            });
          } catch {
            barcodeDetectorRef.current = new BarcodeDetectorCtor();
          }
        }
        const detected = await barcodeDetectorRef.current.detect(canvas);
        if (Array.isArray(detected) && detected.length > 0 && detected[0]?.rawValue) {
          return String(detected[0].rawValue);
        }
      } catch {
        // Native detector unsupported on this frame/platform
      }
    }

    return null;
  }, []);

  // Continuous animation loop while camera stream is active
  useEffect(() => {
    if (!isCameraOn || !isOpen) return;

    let cancelled = false;

    const scanLoop = async (timestamp: number) => {
      if (cancelled) return;

      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (
        video &&
        canvas &&
        video.readyState >= video.HAVE_ENOUGH_DATA &&
        video.videoWidth > 0 &&
        video.videoHeight > 0 &&
        timestamp - lastFrameScanRef.current >= 140
      ) {
        lastFrameScanRef.current = timestamp;

        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
        const targetW = Math.max(1, Math.round(video.videoWidth * scale));
        const targetH = Math.max(1, Math.round(video.videoHeight * scale));

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, targetW, targetH);
          const decoded = await detectCodeFromCanvas(canvas);
          if (decoded && !cancelled) {
            handleDecodedRawCode(decoded, 'camera');
            return;
          }
        }
      }

      if (!cancelled) {
        rafRef.current = requestAnimationFrame(scanLoop);
      }
    };

    rafRef.current = requestAnimationFrame(scanLoop);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isCameraOn, isOpen, detectCodeFromCanvas, handleDecodedRawCode]);

  const startCamera = useCallback(
    async (requestedFacing: 'environment' | 'user' = facingMode) => {
      setCameraError(null);
      setScanFeedbackError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Live camera API is unavailable in this browser/iframe context. Use "Scan QR Photo" or manual lookup below.'
        );
        return;
      }

      stopCamera();
      setIsCameraStarting(true);

      try {
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: requestedFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available camera
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play();
        }
        setFacingMode(requestedFacing);
        setIsCameraOn(true);
        setIsScanningActive(true);
      } catch (err: any) {
        stopCamera();
        const errName = err?.name || '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied or blocked by the browser/preview frame. Allow camera access or tap "Scan QR Photo".'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError('No camera device found on this device. Tap "Scan QR Photo" to upload a QR image instead.');
        } else {
          setCameraError(
            `Unable to start camera (${err?.message || 'Unknown error'}). Try "Scan QR Photo" below.`
          );
        }
      } finally {
        setIsCameraStarting(false);
      }
    },
    [facingMode, stopCamera]
  );

  // Decode QR/barcode from an uploaded or captured photo file
  const handlePhotoUploadScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsDecodingPhoto(true);
    setScanFeedbackError(null);
    setCameraError(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Invalid image format'));
        image.src = dataUrl;
      });

      const canvas = canvasRef.current || document.createElement('canvas');
      const trySizes = [
        Math.min(1200, Math.max(img.width, img.height)),
        Math.min(720, Math.max(img.width, img.height)),
        Math.min(480, Math.max(img.width, img.height)),
      ];

      let decoded: string | null = null;
      for (const maxDim of trySizes) {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) continue;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        decoded = await detectCodeFromCanvas(canvas);
        if (decoded) break;
      }

      if (decoded) {
        handleDecodedRawCode(decoded, 'photo');
      } else {
        const msg = 'No QR code or barcode detected in that image. Ensure the tag is sharp and well-lit.';
        setScanFeedbackError(msg);
        showToast(msg, 'error');
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to decode QR image';
      setScanFeedbackError(msg);
      showToast(msg, 'error');
    } finally {
      setIsDecodingPhoto(false);
    }
  };

  // Sync scannedItem with latest Firestore updates from items prop
  useEffect(() => {
    if (scannedItem) {
      const updated = items.find((it) => it.id === scannedItem.id);
      if (updated) {
        setScannedItem(updated);
      }
    }
  }, [items, scannedItem?.id]);

  // Auto get worker GPS upon open and reset/stop camera on close
  useEffect(() => {
    if (isOpen) {
      if (initialItem) {
        setScannedItem(initialItem);
        setQrVerifiedMatch(false);
      }
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            setWorkerGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          },
          () => console.warn('GPS not available'),
          { enableHighAccuracy: true, timeout: 8000 }
        );
      }
    } else {
      stopCamera();
      setScannedItem(null);
      setHasScannedSuccessfully(false);
      setIsScanningActive(false);
      setCameraError(null);
      setScanFeedbackError(null);
      setLastDecodedCode(null);
      setQrVerifiedMatch(false);
    }
  }, [isOpen, initialItem, stopCamera]);

  // Ensure camera is always stopped on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  if (!isOpen) return null;

  // Filter items matching search
  const searchResults = items.filter(i => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return false;
    return (
      (i.itemNumber || '').toLowerCase().includes(q) ||
      (i.name || '').toLowerCase().includes(q) ||
      (i.serialNumber || '').toLowerCase().includes(q) ||
      (i.hsCode || '').toLowerCase().includes(q) ||
      (i.importCustomsNumber || '').toLowerCase().includes(q) ||
      (i.exportCustomsNumber || '').toLowerCase().includes(q)
    );
  });

  // Simulate Barcode/QR Laser Scan from manifest quick button
  const handleSimulateScan = (item: InventoryAsset) => {
    stopCamera();
    setScanFeedbackError(null);
    setCameraError(null);
    setIsScanningActive(true);
    setTimeout(() => {
      setScannedItem(item);
      setQrVerifiedMatch(false);
      setIsScanningActive(false);
      setHasScannedSuccessfully(false);
      showToast(`Selected Item: ${item.itemNumber || item.name}`, 'info');
    }, 350);
  };

  // Confirm Verification & Write to Firestore
  const handleConfirmScan = async () => {
    if (!scannedItem) return;
    if (!canEditScannedItem) {
      showToast(
        `Access restricted: Only assigned worker (${scannedItem.physicalCheckAssignedName || 'Unassigned'}) can verify and edit this item.`,
        'error'
      );
      return;
    }
    setIsVerifying(true);
    try {
      const now = new Date().toISOString();
      const payload: any = {
        lastScannedAt: now,
        scannedBy: workerUid,
        scannedByName: workerName,
        status: scannedItem.status === 'customs-hold' ? 'customs-hold' : 'in-use'
      };

      if (workerGps) {
        payload.lastScannedLocation = workerGps;
      }

      if (!scannedItem.physicalCheckTaskId) {
        const matchingTask = findMatchingAuthorizedTask(scannedItem);
        if (matchingTask?.id) {
          payload.physicalCheckTaskId = matchingTask.id;
        }
      }

      await updateDoc(doc(db, 'assets', scannedItem.id), payload);
      setHasScannedSuccessfully(true);
      showToast(`Item ${scannedItem.itemNumber || scannedItem.name} verified & scanned at your GPS location!`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${scannedItem.id}`);
      showToast('Failed to log scan to server', 'error');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  // Calculate distance if both coords exist
  const distanceMeters = (scannedItem?.latitude && scannedItem?.longitude && workerGps)
    ? calculateDistanceMeters(workerGps.lat, workerGps.lng, scannedItem.latitude, scannedItem.longitude)
    : null;

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4000] flex items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col border-0 sm:border sm:border-slate-200">
        {/* Header */}
        <div className="px-4 py-3.5 sm:p-6 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-cyan-400 shrink-0">
              <Scan className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-white truncate">
                Worker Inventory Scanner
              </h3>
              <p className="text-[11px] text-slate-300 font-medium truncate">Scan QR / Barcode via camera or photo to verify item</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-slate-200 hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-3.5 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto overflow-x-hidden flex-1">
          {/* Hidden canvas & file input for QR frame + photo decoding */}
          <canvas ref={canvasRef} className="hidden" />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handlePhotoUploadScan}
            className="hidden"
          />

          {/* Scanner Viewfinder / Live Camera Box */}
          <div className="relative bg-slate-950 rounded-2xl p-4 border border-slate-800 text-center overflow-hidden">
            {/* Corner Targeting Brackets */}
            <div className="absolute top-3 left-3 w-5 h-5 border-t-2 border-l-2 border-cyan-400 rounded-tl z-10 pointer-events-none" />
            <div className="absolute top-3 right-3 w-5 h-5 border-t-2 border-r-2 border-cyan-400 rounded-tr z-10 pointer-events-none" />
            <div className="absolute bottom-3 left-3 w-5 h-5 border-b-2 border-l-2 border-cyan-400 rounded-bl z-10 pointer-events-none" />
            <div className="absolute bottom-3 right-3 w-5 h-5 border-b-2 border-r-2 border-cyan-400 rounded-br z-10 pointer-events-none" />

            {/* Live Video Feed (mounted whenever modal is open so ref is ready immediately) */}
            <div className={isCameraOn ? 'relative rounded-xl overflow-hidden bg-black mb-3 aspect-video' : 'hidden'}>
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
              {/* Scanning reticle overlay */}
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-44 h-44 border-2 border-cyan-400/80 rounded-2xl shadow-[0_0_0_9999px_rgba(2,6,23,0.4)] relative overflow-hidden">
                  <div className="absolute inset-x-0 top-1/2 h-0.5 bg-red-500 shadow-[0_0_12px_#ef4444] animate-pulse" />
                </div>
              </div>
              <button
                type="button"
                onClick={() => startCamera(facingMode === 'environment' ? 'user' : 'environment')}
                className="absolute top-2.5 right-2.5 px-2.5 py-1.5 bg-slate-900/80 hover:bg-slate-800 text-white rounded-lg text-[10px] font-bold flex items-center gap-1 border border-slate-700 cursor-pointer"
                title="Switch Front / Rear Camera"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Flip</span>
              </button>
            </div>

            {/* Red Laser Sweep line if scanning without video */}
            {!isCameraOn && isScanningActive && (
              <div className="absolute inset-x-0 top-0 h-1 bg-red-500 shadow-[0_0_12px_#ef4444] animate-bounce" />
            )}

            <div className="py-3 space-y-2">
              {!isCameraOn && <QrCode className="w-12 h-12 text-slate-500 mx-auto" />}
              <p className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                {isCameraStarting
                  ? 'Starting Camera...'
                  : isCameraOn
                  ? 'Camera Live — Align QR / Barcode Inside Frame'
                  : isDecodingPhoto
                  ? 'Decoding QR From Photo...'
                  : isScanningActive
                  ? 'Decoding Barcode / QR Stream...'
                  : 'Camera & QR Scanner Ready'}
              </p>
              <p className="text-[10px] text-slate-400">
                {isCameraOn
                  ? 'Hold steady 15–30 cm from the Customs & Inventory QR label'
                  : 'Open live camera, upload a QR photo, or select from your assigned items below'}
              </p>

              {/* Camera & Photo Scan Controls */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {isCameraOn ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md cursor-pointer transition-all active:scale-95"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    <span>Stop Camera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isCameraStarting}
                    onClick={() => startCamera('environment')}
                    className="px-3.5 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md cursor-pointer transition-all active:scale-95"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{isCameraStarting ? 'Starting...' : 'Open Camera Scan'}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isDecodingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-60 text-white border border-slate-600 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{isDecodingPhoto ? 'Reading...' : 'Scan QR Photo'}</span>
                </button>
              </div>
            </div>

            {/* Camera / Scan Error Feedback */}
            {(cameraError || scanFeedbackError) && (
              <div className="mt-2 p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[11px] font-bold flex items-start gap-2 text-left">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div>{cameraError || scanFeedbackError}</div>
                  {lastDecodedCode && scanFeedbackError && (
                    <div className="text-[10px] font-mono text-rose-300 opacity-90">
                      Decoded payload: {lastDecodedCode}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Quick Demo Scan Buttons for existing assigned items */}
            {items.length === 0 && !scannedItem ? (
              <div className="pt-3 border-t border-slate-800/80 mt-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-400/30 text-amber-200 text-[11px] font-bold">
                  <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>No Physical Check items assigned to {workerName || 'your name'}</span>
                </div>
              </div>
            ) : items.length > 0 && !scannedItem ? (
              <div className="pt-2 border-t border-slate-800/80 mt-2">
                <span className="text-[9px] font-black uppercase text-slate-400 block mb-2 tracking-widest">
                  Or Tap Assigned Item Below:
                </span>
                <div className="flex flex-wrap gap-1.5 justify-center max-h-24 overflow-y-auto">
                  {items.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSimulateScan(item)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white rounded-lg text-[10px] font-mono font-bold transition-all border border-slate-700 cursor-pointer"
                    >
                      {item.itemNumber || item.name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Search Input for manual lookup */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">
              Or Lookup by Item Number / Serial / HS Code:
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="e.g. SDX-AST-2026-002 or S/N or 8471.30.00"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            {searchResults.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-36 overflow-y-auto shadow-md">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setScannedItem(item);
                      setQrVerifiedMatch(false);
                      setScanFeedbackError(null);
                      setSearchTerm('');
                    }}
                    className="w-full p-2.5 text-left text-xs hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                  >
                    <div>
                      <span className="font-mono font-black text-indigo-700">{item.itemNumber || item.id}</span>
                      <span className="font-bold text-slate-900 ml-2">{item.name}</span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Scanned Item Details Card */}
          {scannedItem && (
            <div className="bg-slate-50 border-2 border-indigo-500 rounded-2xl p-4 space-y-4 shadow-sm animate-in fade-in zoom-in-95">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {/* Photo Thumbnail (Tap to Zoom In/Out & Move • Max 4 photos) */}
                  {(() => {
                    const photos = getAssetPhotos(scannedItem);
                    return (
                      <div className="space-y-1.5 shrink-0">
                        <div
                          onClick={() =>
                            photos.length > 0 &&
                            setPhotoViewer({
                              photos,
                              index: 0,
                              title: `${scannedItem.itemNumber || scannedItem.id} — ${scannedItem.name}`
                            })
                          }
                          className={`relative w-20 h-20 rounded-xl bg-slate-200 overflow-hidden border border-slate-300 ${
                            photos.length > 0 ? 'cursor-pointer' : ''
                          }`}
                        >
                          {photos.length > 0 ? (
                            <>
                              <img src={photos[0]} alt={scannedItem.name} className="w-full h-full object-cover" />
                              <span className="absolute bottom-1 right-1 px-1 py-0.5 bg-slate-900/80 text-white text-[9px] font-black rounded flex items-center gap-0.5">
                                <ZoomIn className="w-2.5 h-2.5 text-cyan-300" />
                                <span>{photos.length}/4</span>
                              </span>
                            </>
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-400">
                              <Box className="w-8 h-8" />
                            </div>
                          )}
                        </div>
                        {canEditScannedItem && photos.length < MAX_INVENTORY_PHOTOS && (
                          <label className="w-20 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[9px] font-black flex items-center justify-center gap-1 cursor-pointer">
                            <Camera className="w-3 h-3" />
                            <span>{isUploadingQuickPhoto ? '...' : `Snap ${photos.length}/4`}</span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={handleQuickScannerPhotoUpload}
                              disabled={isUploadingQuickPhoto}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    );
                  })()}

                  <div className="flex-1 space-y-1 min-w-0">
                    <div className="flex items-center justify-between gap-1 flex-wrap">
                      <span className="text-[10px] font-mono font-black text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200">
                        {scannedItem.itemNumber || scannedItem.id}
                      </span>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                        {scannedItem.status}
                      </span>
                    </div>
                    <h4 className="text-sm font-black text-slate-900 line-clamp-2">{scannedItem.name}</h4>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] text-slate-500 font-bold uppercase">{scannedItem.type}</span>
                      {qrVerifiedMatch && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[9px] font-black uppercase">
                          <ShieldCheck className="w-3 h-3" /> QR Verified
                        </span>
                      )}
                      {scannedItem.physicalCheckedAt || scannedItem.cargoCondition ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-black uppercase">
                          <CheckCircle2 className="w-3 h-3" /> Completed Done
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-black uppercase">
                          <Clock className="w-3 h-3" /> Pending Check
                        </span>
                      )}
                    </div>
                    {(scannedItem.physicalCheckedAt || scannedItem.physicalCheckedByName) && (
                      <div className="text-[10px] font-bold text-emerald-700 pt-0.5">
                        Checked by: {scannedItem.physicalCheckedByName || scannedItem.scannedByName || workerName}
                        {scannedItem.physicalCheckedAt ? ` (${new Date(scannedItem.physicalCheckedAt).toLocaleString()})` : ''}
                      </div>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setScannedItem(null);
                    setQrVerifiedMatch(false);
                    setHasScannedSuccessfully(false);
                  }}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 rounded-lg transition-colors shrink-0 cursor-pointer"
                  title="Clear selection to scan another item"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Physical Specifications */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-white p-3 rounded-xl border border-slate-200">
                <div className="space-y-0.5">
                  <span className="text-[8px] font-black uppercase text-slate-400 block flex items-center gap-1">
                    <Box className="w-3 h-3" /> Dimension
                  </span>
                  <span className="text-xs font-bold text-slate-900">{scannedItem.dimensions || 'N/A'}</span>
                </div>
                <div className="space-y-0.5">
                  <span className="text-[8px] font-black uppercase text-indigo-500 block flex items-center gap-1">
                    <Scale className="w-3 h-3" /> Weight
                  </span>
                  <span className="text-xs font-black text-indigo-900">{scannedItem.weight || 'N/A'}</span>
                </div>
              </div>

              {/* Customs Clearances */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1 text-xs">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-bold text-slate-400 uppercase text-[9px]">HS CODE:</span>
                  <span className="font-mono font-black text-slate-900">{scannedItem.hsCode || 'N/A'}</span>
                </div>
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-bold text-slate-400 uppercase text-[9px]">Import Custom #:</span>
                  <span className="font-mono font-bold text-emerald-800">{scannedItem.importCustomsNumber || 'N/A'}</span>
                </div>
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-bold text-slate-400 uppercase text-[9px]">Export Custom #:</span>
                  <span className="font-mono font-bold text-blue-800">{scannedItem.exportCustomsNumber || 'N/A'}</span>
                </div>
              </div>

              {/* Area Remark & GPS Proximity */}
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 text-amber-950 font-black">
                  <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{scannedItem.areaRemark || 'Storage Area'}</span>
                </div>

                <div className="flex items-center justify-between text-[10px] text-amber-900 font-mono">
                  <span>Target GPS: {scannedItem.latitude?.toFixed(4)}, {scannedItem.longitude?.toFixed(4)}</span>
                  {distanceMeters !== null && (
                    <span className={`font-black px-2 py-0.5 rounded text-[9px] ${distanceMeters < 50 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-200 text-amber-900'}`}>
                      {distanceMeters < 50 ? `Verified Nearby (${distanceMeters}m)` : `${distanceMeters}m away`}
                    </span>
                  )}
                </div>
              </div>

              {/* Physical Check Assignment Badge */}
              <div className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                scannedItem.physicalCheckAssignedName
                  ? canEditScannedItem
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-slate-100 border-slate-200 text-slate-600'
              }`}>
                <div className="flex items-center gap-2 min-w-0">
                  {canEditScannedItem ? (
                    <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <span className="text-[9px] font-black uppercase tracking-wider block opacity-75">
                      Confirmed Physical Check Worker
                    </span>
                    <span className="font-black truncate block">
                      {scannedItem.physicalCheckAssignedName || 'Not Yet Assigned by Supervisor'}
                    </span>
                  </div>
                </div>
                {canEditScannedItem ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-black uppercase shrink-0">
                    Authorized
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase shrink-0">
                    Locked
                  </span>
                )}
              </div>

              {/* Scan Confirmation Action */}
              <div className="space-y-2 pt-1">
                {!canEditScannedItem ? (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-bold flex items-center gap-2">
                    <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      Only {scannedItem.physicalCheckAssignedName || 'an assigned worker'} can view &amp; edit this Physical Check.
                    </span>
                  </div>
                ) : (
                  <>
                    {hasScannedSuccessfully ? (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-center text-emerald-800 font-bold text-xs flex items-center justify-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        Scan Logged to System at Current Location!
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleConfirmScan}
                        disabled={isVerifying}
                        className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
                      >
                        <Check className="w-4 h-4 stroke-[3]" />
                        {isVerifying ? 'Verifying...' : 'Confirm Field Scan & Verify Location'}
                      </button>
                    )}

                    {/* Worker Physical Check & Cargo Receiving Checklist Button */}
                    <button
                      type="button"
                      onClick={() => setIsCheckModalOpen(true)}
                      className="w-full py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
                    >
                      <ClipboardCheck className="w-4 h-4" />
                      <span>Physical Check & Cargoes Checklist</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Cargo Physical Check Modal */}
      {scannedItem && (
        <CargoPhysicalCheckModal
          isOpen={isCheckModalOpen}
          onClose={() => setIsCheckModalOpen(false)}
          item={scannedItem}
          workerName={workerName}
          workerUid={workerUid}
          workerCompany={workerCompany}
          currentUserRole={currentUserRole}
          workers={workers}
          tasks={tasks}
          onSuccess={() => {
            showToast('Cargo inspection and physical verification saved', 'success');
            setIsCheckModalOpen(false);
          }}
          showToast={showToast}
        />
      )}
      {/* Photo Zoom In / Out & Move Modal */}
      {photoViewer && (
        <PhotoZoomModal
          photos={photoViewer.photos}
          initialIndex={photoViewer.index}
          title={photoViewer.title}
          onClose={() => setPhotoViewer(null)}
        />
      )}
    </div>,
    document.body
  );
};
