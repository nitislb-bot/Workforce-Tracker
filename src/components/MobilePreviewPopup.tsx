import React, { useEffect, useState } from 'react';
import { Smartphone, X, RotateCw, Minimize2, Maximize2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useLocation } from 'react-router-dom';

type RouteChoice = 'current' | '/worker' | '/supervisor';

export default function MobilePreviewPopup() {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [widthPreset, setWidthPreset] = useState<360 | 390>(390);
  const [routeChoice, setRouteChoice] = useState<RouteChoice>('current');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Never render inside the mobile preview iframe itself
  const isInsidePreview =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('mobilePreview') === '1';

  useEffect(() => {
    setReloadNonce((n) => n + 1);
  }, [location.pathname, routeChoice]);

  if (isInsidePreview) {
    return null;
  }

  const targetPath = routeChoice === 'current' ? location.pathname || '/' : routeChoice;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const previewSrc = `${origin}${targetPath}?mobilePreview=1&v=${reloadNonce}`;

  return (
    <>
      {/* Floating Toggle Button */}
      {!isOpen && (
        <motion.button
          type="button"
          drag
          dragMomentum={false}
          whileDrag={{ scale: 1.05, opacity: 0.9 }}
          onClick={() => {
            setIsOpen(true);
            setIsMinimized(false);
          }}
          className="fixed bottom-[74px] right-4 sm:bottom-4 sm:right-[162px] z-[3500] bg-slate-900 hover:bg-indigo-700 text-white rounded-full px-3.5 py-2.5 shadow-2xl border border-slate-700 flex items-center gap-2 cursor-pointer active:cursor-grabbing touch-none transition-colors"
          title="Open Small Mobile View Popup for Entire App"
        >
          <Smartphone className="w-4 h-4 text-cyan-300 shrink-0" />
          <span className="text-xs font-black uppercase tracking-wider whitespace-nowrap">
            Mobile View
          </span>
        </motion.button>
      )}

      {/* Small Draggable Mobile Viewport Window Popup */}
      {isOpen && (
        <motion.div
          drag
          dragMomentum={false}
          className="fixed bottom-4 right-4 z-[3600] rounded-[2rem] border-4 border-slate-900 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-w-[calc(100vw-24px)] max-h-[calc(100dvh-24px)]"
          style={{ width: isMinimized ? '280px' : `${widthPreset + 8}px` }}
        >
          {/* Phone Frame Top Control Bar (Drag Handle) */}
          <div className="bg-slate-900 text-white px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <Smartphone className="w-4 h-4 text-cyan-300 shrink-0" />
              <span className="text-[11px] font-black uppercase tracking-wider truncate">
                Mobile Preview ({widthPreset}px)
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!isMinimized && (
                <>
                  <button
                    type="button"
                    onClick={() => setWidthPreset(widthPreset === 360 ? 390 : 360)}
                    className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-mono font-bold text-cyan-300 cursor-pointer"
                    title="Switch Phone Width (360px / 390px)"
                  >
                    {widthPreset === 360 ? '360' : '390'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    title="Reload Mobile View"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setIsMinimized(!isMinimized)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                title={isMinimized ? 'Expand Mobile View' : 'Minimize Mobile View'}
              >
                {isMinimized ? (
                  <Maximize2 className="w-3.5 h-3.5" />
                ) : (
                  <Minimize2 className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-white cursor-pointer"
                title="Close Mobile Preview"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Route Switcher Bar */}
          {!isMinimized && (
            <div className="bg-slate-800 px-3 py-1.5 flex items-center justify-between gap-1.5 border-b border-slate-700 shrink-0">
              <div className="flex items-center gap-1 overflow-x-auto">
                {[
                  { id: 'current' as const, label: 'Current' },
                  { id: '/worker' as const, label: 'Worker' },
                  { id: '/supervisor' as const, label: 'Manager' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRouteChoice(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors ${
                      routeChoice === opt.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-700/70 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] font-mono text-slate-400 truncate max-w-[110px]">
                {targetPath}
              </span>
            </div>
          )}

          {/* Embedded Responsive Mobile Frame */}
          {!isMinimized && (
            <div className="bg-white overflow-hidden" style={{ height: 'min(660px, calc(100dvh - 140px))' }}>
              <iframe
                key={`${targetPath}-${reloadNonce}`}
                src={previewSrc}
                title="SDX Mobile View Preview"
                className="w-full h-full border-0 bg-white"
              />
            </div>
          )}
        </motion.div>
      )}
    </>
  );
}
