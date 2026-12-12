import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Move,
  X,
  ChevronLeft,
  ChevronRight,
  Lock,
  Unlock,
  Download,
  Share2,
  Check
} from 'lucide-react';
import { downloadAssetPhoto, savePhotoOnMobile } from '../utils/imageHelpers';

interface PhotoZoomModalProps {
  photos: string[];
  initialIndex?: number;
  title?: string;
  onClose: () => void;
}

export const PhotoZoomModal: React.FC<PhotoZoomModalProps> = ({
  photos,
  initialIndex = 0,
  title = 'Inventory Photo Viewer',
  onClose
}) => {
  const safePhotos = photos.filter(Boolean);
  const [currentIndex, setCurrentIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, safePhotos.length - 1))
  );
  const [scalePercent, setScalePercent] = useState(100);
  const [downloadFeedback, setDownloadFeedback] = useState<'idle' | 'saving' | 'saved'>('idle');

  useEffect(() => {
    setCurrentIndex(Math.min(Math.max(0, initialIndex), Math.max(0, safePhotos.length - 1)));
    setScalePercent(100);
  }, [initialIndex, safePhotos.length]);

  if (safePhotos.length === 0) return null;

  const activePhoto = safePhotos[currentIndex] || safePhotos[0];
  const canUseMobileShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleDownloadCurrent = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setDownloadFeedback('saving');
    try {
      const ok = await downloadAssetPhoto(activePhoto, `${title}_photo_${currentIndex + 1}`);
      if (ok) {
        setDownloadFeedback('saved');
        setTimeout(() => setDownloadFeedback('idle'), 2000);
      } else {
        setDownloadFeedback('idle');
      }
    } catch {
      setDownloadFeedback('idle');
    }
  };

  const handleMobileSaveShare = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setDownloadFeedback('saving');
    try {
      const result = await savePhotoOnMobile(activePhoto, `${title}_photo_${currentIndex + 1}`);
      if (result !== 'failed') {
        setDownloadFeedback('saved');
        setTimeout(() => setDownloadFeedback('idle'), 2000);
      } else {
        setDownloadFeedback('idle');
      }
    } catch {
      setDownloadFeedback('idle');
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 bg-slate-950/95 backdrop-blur-md z-[5000] flex flex-col select-none"
      onClick={onClose}
    >
      {/* Top Header */}
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 bg-slate-900/90 border-b border-white/10 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <h4 className="text-xs sm:text-sm font-black uppercase tracking-wide truncate">{title}</h4>
          <p className="text-[11px] text-slate-300 font-bold flex items-center gap-2">
            <span>
              Photo {currentIndex + 1} / {safePhotos.length}
            </span>
            <span>•</span>
            <span className="text-cyan-300">{scalePercent}%</span>
            <span className="hidden sm:inline text-slate-400">• Drag / Pinch to zoom &amp; move</span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadCurrent}
            disabled={downloadFeedback === 'saving'}
            className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer shadow-sm disabled:opacity-60"
            title="Download photo to device"
          >
            {downloadFeedback === 'saved' ? (
              <Check className="w-4 h-4" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{downloadFeedback === 'saved' ? 'Saved' : 'Download'}</span>
          </button>

          {canUseMobileShare && (
            <button
              type="button"
              onClick={handleMobileSaveShare}
              disabled={downloadFeedback === 'saving'}
              className="sm:hidden p-2 bg-cyan-600 hover:bg-cyan-500 active:scale-95 text-white rounded-xl transition-all cursor-pointer"
              title="Share / Save to mobile Photos"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-white/10 hover:bg-white/20 text-white rounded-xl transition-colors cursor-pointer shrink-0"
            title="Close viewer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Zoom & Move Canvas */}
      <div
        className="flex-1 relative overflow-hidden flex items-center justify-center touch-none"
        onClick={(e) => e.stopPropagation()}
      >
        <TransformWrapper
          key={`${currentIndex}-${activePhoto.slice(0, 40)}`}
          initialScale={1}
          minScale={0.5}
          maxScale={5}
          centerOnInit={true}
          wheel={{ step: 0.25 }}
          pinch={{ step: 5 }}
          panning={{ velocityDisabled: false }}
          doubleClick={{ mode: 'toggle', step: 1.5 }}
          onTransform={(_, state) => {
            setScalePercent(Math.round((state.scale || 1) * 100));
          }}
        >
          {({ zoomIn, zoomOut, resetTransform }) => (
            <>
              <TransformComponent
                wrapperClass="!w-full !h-full cursor-grab active:cursor-grabbing"
                contentClass="!w-full !h-full flex items-center justify-center p-3"
              >
                <img
                  src={activePhoto}
                  alt={`${title} ${currentIndex + 1}`}
                  className="max-w-full max-h-[72vh] object-contain rounded-xl shadow-2xl pointer-events-none"
                  draggable={false}
                />
              </TransformComponent>

              {/* Prev / Next Gallery Arrows */}
              {safePhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setScalePercent(100);
                      setCurrentIndex((prev) => (prev - 1 + safePhotos.length) % safePhotos.length);
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 sm:p-3 bg-slate-900/80 hover:bg-indigo-600 text-white border border-white/20 rounded-full shadow-xl transition-all cursor-pointer z-20"
                    title="Previous photo"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScalePercent(100);
                      setCurrentIndex((prev) => (prev + 1) % safePhotos.length);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 sm:p-3 bg-slate-900/80 hover:bg-indigo-600 text-white border border-white/20 rounded-full shadow-xl transition-all cursor-pointer z-20"
                    title="Next photo"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}

              {/* Bottom Floating Zoom / Move Control Bar (Touch-friendly for mobile) */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 sm:gap-2 bg-slate-900/90 border border-white/20 px-3 py-2 rounded-2xl shadow-2xl">
                <button
                  type="button"
                  onClick={() => zoomOut(0.4)}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="Zoom Out"
                >
                  <ZoomOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Zoom Out</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    resetTransform();
                    setScalePercent(100);
                  }}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="Reset Zoom & Position"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{scalePercent}%</span>
                </button>

                <button
                  type="button"
                  onClick={() => zoomIn(0.4)}
                  className="px-3 py-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="Zoom In"
                >
                  <ZoomIn className="w-4 h-4" />
                  <span className="hidden sm:inline">Zoom In</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadCurrent}
                  disabled={downloadFeedback === 'saving'}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                  title="Download this picture"
                >
                  {downloadFeedback === 'saved' ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span className="hidden xs:inline">{downloadFeedback === 'saved' ? 'Saved' : 'Save'}</span>
                </button>

                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 pl-2 border-l border-white/15">
                  <Move className="w-3.5 h-3.5" /> Drag to Move
                </span>
              </div>
            </>
          )}
        </TransformWrapper>
      </div>

      {/* Thumbnail Switcher Strip (Up to 4 photos) */}
      {safePhotos.length > 1 && (
        <div
          className="px-4 py-3 bg-slate-900/95 border-t border-white/10 flex items-center justify-center gap-2.5 overflow-x-auto shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {safePhotos.map((photo, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setScalePercent(100);
                setCurrentIndex(idx);
              }}
              className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition-all shrink-0 cursor-pointer ${
                idx === currentIndex
                  ? 'border-cyan-400 ring-2 ring-cyan-400/40 scale-105'
                  : 'border-white/20 opacity-65 hover:opacity-100'
              }`}
            >
              <img src={photo} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body
  );
};

interface MobileZoomPanWrapperProps {
  children: React.ReactNode;
  title?: string;
}

/**
 * Touch-friendly Zoom In / Zoom Out / Move viewport wrapper for worker mobile inventory cards.
 * Keeps normal vertical page scroll intact at 100% unless Move/Pan mode or zoom is active.
 */
export const MobileZoomPanWrapper: React.FC<MobileZoomPanWrapperProps> = ({
  children,
  title = 'Mobile View Controls'
}) => {
  const [scalePercent, setScalePercent] = useState(100);
  const [panEnabled, setPanEnabled] = useState(false);

  return (
    <TransformWrapper
      initialScale={1}
      minScale={0.65}
      maxScale={2.5}
      panning={{ disabled: !panEnabled && scalePercent === 100 }}
      pinch={{ disabled: false }}
      wheel={{ disabled: true }}
      doubleClick={{ disabled: true }}
      onTransform={(_, state) => {
        const pct = Math.round((state.scale || 1) * 100);
        setScalePercent(pct);
      }}
    >
      {({ zoomIn, zoomOut, resetTransform }) => (
        <div className="space-y-3">
          {/* Sticky Mobile Zoom & Move Bar */}
          <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border border-indigo-200 rounded-2xl p-2.5 shadow-sm flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-[11px] font-black text-indigo-950 uppercase tracking-wide">
              <Move className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>{title}</span>
              <span className="font-mono text-[10px] bg-indigo-50 border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded-lg">
                {scalePercent}%
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => zoomOut(0.2)}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-800 border border-slate-300 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
                <span>Zoom Out</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetTransform();
                  setScalePercent(100);
                  setPanEnabled(false);
                }}
                className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 active:scale-95 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                title="Reset Zoom & Position"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>100%</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  zoomIn(0.2);
                  setPanEnabled(true);
                }}
                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
                <span>Zoom In</span>
              </button>

              <button
                type="button"
                onClick={() => setPanEnabled((v) => !v)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 border cursor-pointer transition-colors ${
                  panEnabled || scalePercent !== 100
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
                title="Toggle drag/move mode across zoomed cards"
              >
                {panEnabled || scalePercent !== 100 ? (
                  <Unlock className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>{panEnabled || scalePercent !== 100 ? 'Move ON' : 'Move'}</span>
              </button>
            </div>
          </div>

          <div
            className={`rounded-2xl ${
              panEnabled || scalePercent !== 100 ? 'overflow-hidden border border-indigo-200 bg-slate-100/60' : ''
            }`}
          >
            <TransformComponent
              wrapperClass="!w-full"
              contentClass="!w-full"
            >
              {children}
            </TransformComponent>
          </div>
        </div>
      )}
    </TransformWrapper>
  );
};
