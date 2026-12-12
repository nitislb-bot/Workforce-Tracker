import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { InventoryAsset } from '../types/inventory';
import { Printer, MapPin, Scale, Box, FileText, QrCode } from 'lucide-react';

interface BarcodeQrLabelProps {
  item: InventoryAsset;
  onClose?: () => void;
}

export const BarcodeQrLabel: React.FC<BarcodeQrLabelProps> = ({ item, onClose }) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const qrPayload = React.useMemo(() => {
    const itemNum = (item.itemNumber || '').trim();
    if (item.id && itemNum) return `SDX|${item.id}|${itemNum}`;
    return itemNum || item.id || 'ITEM-001';
  }, [item.id, item.itemNumber]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('Failed to generate QR code:', err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="bg-white rounded-3xl p-6 border-2 border-slate-200 shadow-xl max-w-md w-full mx-auto select-none">
      <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-black">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-black uppercase tracking-tight text-slate-900">Customs & Inventory Tag</h3>
            <p className="text-[10px] text-slate-500 font-bold">Standard Industrial Barcode / QR Label</p>
          </div>
        </div>
        <button
          onClick={handlePrint}
          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors"
        >
          <Printer className="w-3.5 h-3.5" />
          Print
        </button>
      </div>

      {/* Physical Label Preview */}
      <div className="p-4 bg-slate-50 border-2 border-slate-900 rounded-2xl flex flex-col gap-3 font-mono">
        {/* Header with Title & Item No */}
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-2">
          <div>
            <span className="text-[9px] font-black uppercase text-slate-500 block">List Number / Item ID</span>
            <span className="text-base font-black text-slate-900 tracking-wider">{item.itemNumber || 'N/A'}</span>
          </div>
          <span className="text-[10px] font-black uppercase px-2 py-0.5 bg-slate-900 text-white rounded">
            {item.type || 'Equipment'}
          </span>
        </div>

        {/* QR Code and Key Specs Grid */}
        <div className="flex items-center gap-4">
          {/* Generated Scannable QR Code */}
          <div className="w-28 h-28 bg-white p-1.5 rounded-xl border border-slate-300 shadow-xs shrink-0 flex items-center justify-center overflow-hidden">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code for ${item.itemNumber || item.id}`}
                className="w-full h-full object-contain"
              />
            ) : (
              <QrCode className="w-10 h-10 text-slate-300 animate-pulse" />
            )}
          </div>

          <div className="flex-1 space-y-1.5 text-[10px]">
            <div>
              <span className="font-bold text-slate-500 uppercase block text-[8px]">Item Name:</span>
              <span className="font-black text-slate-900 line-clamp-1">{item.name}</span>
            </div>
            <div className="flex items-center gap-1">
              <Box className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="font-bold text-slate-700">{item.dimensions || 'No Dimensions'}</span>
            </div>
            <div className="flex items-center gap-1">
              <Scale className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="font-black text-indigo-700">{item.weight || 'No Weight'}</span>
            </div>
            <div className="flex items-center gap-1">
              <FileText className="w-3 h-3 text-slate-500 shrink-0" />
              <span className="font-bold text-slate-700">HS: {item.hsCode || 'N/A'}</span>
            </div>
          </div>
        </div>

        {/* Customs Declarations */}
        <div className="grid grid-cols-2 gap-2 bg-white p-2 rounded-lg border border-slate-200 text-[9px]">
          <div>
            <span className="font-bold text-slate-400 block uppercase text-[7px]">Import Custom No:</span>
            <span className="font-bold text-emerald-800">{item.importCustomsNumber || 'N/A'}</span>
          </div>
          <div>
            <span className="font-bold text-slate-400 block uppercase text-[7px]">Export Custom No:</span>
            <span className="font-bold text-blue-800">{item.exportCustomsNumber || 'N/A'}</span>
          </div>
        </div>

        {/* Area & GPS Location */}
        <div className="bg-amber-50/70 border border-amber-200 p-2 rounded-lg text-[9px] space-y-1">
          <div className="flex items-center gap-1 text-amber-900 font-bold">
            <MapPin className="w-3 h-3 text-amber-600 shrink-0" />
            <span className="truncate">{item.areaRemark || 'Area not specified'}</span>
          </div>
          {(item.latitude !== undefined && item.longitude !== undefined) && (
            <div className="text-[8px] font-mono text-amber-700 pl-4">
              GPS: {item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}
            </div>
          )}
        </div>

        {/* Scan Barcode Representation */}
        <div className="text-center pt-1 border-t border-slate-300">
          <div className="h-6 flex justify-center items-end gap-[2px] opacity-80">
            {Array.from({ length: 42 }).map((_, i) => (
              <span
                key={i}
                className="bg-slate-900 inline-block"
                style={{
                  width: (i % 3 === 0 ? 3 : i % 2 === 0 ? 2 : 1) + 'px',
                  height: ((i % 5 === 0 ? 24 : 18) + (i % 2) * 2) + 'px'
                }}
              />
            ))}
          </div>
          <span className="text-[8px] font-mono text-slate-500 tracking-widest uppercase mt-0.5 block">
            *{item.itemNumber || item.id}*
          </span>
        </div>
      </div>

      {onClose && (
        <button
          onClick={onClose}
          className="w-full mt-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors"
        >
          Close Label View
        </button>
      )}
    </div>
  );
};
