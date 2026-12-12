import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { InventoryAsset } from '../types/inventory';
import { 
  Send, Box, Layers, Globe, Calendar, FileText, Check, 
  Printer, X, AlertTriangle, ShieldCheck, Ship, MapPin,
  Download, Eye, FlaskConical, FileSpreadsheet, RotateCcw, Clock
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import {
  resolveCustomsPdfUrl,
  downloadCustomsPdfEvidence,
  getPresetCustomsPdfInfo
} from '../utils/customsDocuments';

const addTwelveMonths = (isoDate: string): string => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y + 1, m - 1, d));
  return dt.toISOString().split('T')[0];
};

interface ExportCustomsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedItems: InventoryAsset[];
  onSuccess: (exportedCount: number) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export const ExportCustomsModal: React.FC<ExportCustomsModalProps> = ({
  isOpen,
  onClose,
  selectedItems,
  onSuccess,
  showToast
}) => {
  const [exportDeclarationNo, setExportDeclarationNo] = useState(
    `EXP-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`
  );
  const [destinationCountry, setDestinationCountry] = useState('MYANMAR (MM)');
  const [destinationPort, setDestinationPort] = useState('YANGON / OFFSHORE PLATFORM');
  const [exportVessel, setExportVessel] = useState('GREATSHIP MANISHA / SUPPLY BARGE');
  const [portOfExit, setPortOfExit] = useState('6614 ท่าเรือระนอง (Ranong Port)');
  const [exportDate, setExportDate] = useState(new Date().toISOString().split('T')[0]);
  const [exportRemarks, setExportRemarks] = useState('Re-export under Thai Customs Free Zone procedures (MM Logistics Ranong)');
  const [isFreeFormDestination, setIsFreeFormDestination] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingPdfKey, setLoadingPdfKey] = useState<string | null>(null);
  const [exportRegime, setExportRegime] = useState<'standard_export' | 'drawback_privilege'>('standard_export');
  const [drawbackTaxPaidImportNo, setDrawbackTaxPaidImportNo] = useState('');
  const [drawbackTaxPaidDate, setDrawbackTaxPaidDate] = useState(new Date().toISOString().split('T')[0]);
  const [drawbackPrivilegeExpiryDate, setDrawbackPrivilegeExpiryDate] = useState(
    addTwelveMonths(new Date().toISOString().split('T')[0])
  );
  const [drawbackNotes, setDrawbackNotes] = useState('');
  const [previewPdfState, setPreviewPdfState] = useState<{
    title: string;
    fileName: string;
    url: string;
    isObjectUrl: boolean;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const drawbackItem = selectedItems.find(
      (i) => i.status === 'drawback' || Boolean(i.drawbackTaxPaidImportNo || i.drawbackStage)
    );
    if (drawbackItem) {
      setExportRegime('drawback_privilege');
      const paidNo = drawbackItem.drawbackTaxPaidImportNo || '';
      const paidDate = drawbackItem.drawbackTaxPaidDate || new Date().toISOString().split('T')[0];
      setDrawbackTaxPaidImportNo(paidNo);
      setDrawbackTaxPaidDate(paidDate);
      setDrawbackPrivilegeExpiryDate(drawbackItem.drawbackPrivilegeExpiryDate || addTwelveMonths(paidDate));
      setDrawbackNotes(drawbackItem.drawbackNotes || '');
    } else {
      setExportRegime('standard_export');
      const today = new Date().toISOString().split('T')[0];
      setDrawbackTaxPaidImportNo('');
      setDrawbackTaxPaidDate(today);
      setDrawbackPrivilegeExpiryDate(addTwelveMonths(today));
      setDrawbackNotes('');
    }
  }, [isOpen, selectedItems]);

  // Group unique Import Customs Declarations referenced by selected items for PDF evidence & declaration lookup
  const uniqueImportDeclarations = useMemo(() => {
    const map = new Map<
      string,
      {
        declarationNo: string;
        docId?: string;
        staticUrl?: string;
        fileName?: string;
        invoiceNumber?: string;
        itemCount: number;
      }
    >();

    for (const item of selectedItems) {
      const decNo = (item.customsDeclarationNumber || item.importCustomsNumber || '').trim();
      if (!decNo || decNo === 'N/A') continue;
      const existing = map.get(decNo);
      const preset = getPresetCustomsPdfInfo(decNo);
      if (existing) {
        existing.itemCount++;
        if (!existing.docId && item.customsPdfDocId) existing.docId = item.customsPdfDocId;
        if (!existing.staticUrl && (item.customsPdfUrl || preset?.url)) {
          existing.staticUrl = item.customsPdfUrl || preset?.url;
        }
        if (!existing.fileName && (item.customsPdfFileName || preset?.fileName)) {
          existing.fileName = item.customsPdfFileName || preset?.fileName;
        }
      } else {
        map.set(decNo, {
          declarationNo: decNo,
          docId: item.customsPdfDocId,
          staticUrl: item.customsPdfUrl || preset?.url,
          fileName: item.customsPdfFileName || preset?.fileName || `${decNo}.pdf`,
          invoiceNumber: item.invoiceNumber,
          itemCount: 1
        });
      }
    }
    return Array.from(map.values());
  }, [selectedItems]);

  if (!isOpen) return null;

  const assetItems = selectedItems.filter(i => (i.classification || 'asset') === 'asset');
  const msItems = selectedItems.filter(i => i.classification === 'ms_spare_part');
  const chemicalItems = selectedItems.filter(i => i.classification === 'chemical');

  const handlePreviewImportPdf = async (refItem: {
    declarationNo: string;
    docId?: string;
    staticUrl?: string;
    fileName?: string;
  }) => {
    setLoadingPdfKey(refItem.declarationNo);
    try {
      const resolved = await resolveCustomsPdfUrl({
        docId: refItem.docId,
        staticUrl: refItem.staticUrl,
        declarationNo: refItem.declarationNo,
        fileName: refItem.fileName
      });
      if (!resolved) {
        showToast(`No Import PDF evidence stored for ${refItem.declarationNo}`, 'error');
        return;
      }
      setPreviewPdfState({
        title: `Import Declaration ${refItem.declarationNo} (กศก.99/1)`,
        fileName: resolved.fileName,
        url: resolved.url,
        isObjectUrl: resolved.isObjectUrl
      });
    } finally {
      setLoadingPdfKey(null);
    }
  };

  const handleDownloadImportPdf = async (refItem: {
    declarationNo: string;
    docId?: string;
    staticUrl?: string;
    fileName?: string;
  }) => {
    setLoadingPdfKey(refItem.declarationNo);
    try {
      const ok = await downloadCustomsPdfEvidence({
        docId: refItem.docId,
        staticUrl: refItem.staticUrl,
        declarationNo: refItem.declarationNo,
        fileName: refItem.fileName
      });
      if (ok) {
        showToast(`Downloaded Import Customs PDF (${refItem.declarationNo}) for export declaration`, 'success');
      } else {
        showToast(`No Import PDF evidence found for ${refItem.declarationNo}`, 'error');
      }
    } finally {
      setLoadingPdfKey(null);
    }
  };

  const handleClosePreviewPdf = () => {
    if (previewPdfState?.isObjectUrl && previewPdfState.url) {
      URL.revokeObjectURL(previewPdfState.url);
    }
    setPreviewPdfState(null);
  };

  const handleDownloadExportReferenceExcel = () => {
    if (selectedItems.length === 0) return;
    const headerRows: any[][] = [
      ['SDX EXPORT CUSTOMS DECLARATION & IMPORT CLEARANCE CROSS-REFERENCE'],
      ['Export Declaration No.', exportDeclarationNo, 'Export Date', exportDate, 'Destination', `${destinationCountry} - ${destinationPort}`],
      ['Vessel / Transport', exportVessel, 'Port of Exit', portOfExit, 'Remarks', exportRemarks],
      [],
      [
        'Item / Part No.',
        'Serial No.',
        'Classification',
        'Item Description',
        'HS Code',
        'Qty',
        'Unit',
        'Weight',
        'CIF Value (USD)',
        'Import Declaration No. (กศก.99/1)',
        'Import Inv / B/L',
        'Import PDF Evidence File',
        'Warehouse / Area Location',
        'Drawback 12M Privilege',
        'Tax-Paid Import Clearance No.',
        '12M Privilege Expiry Date',
        'Export Clearance No. (Privilege)',
        'Return / Back-load Import No.'
      ]
    ];

    const bodyRows = selectedItems.map(item => [
      item.itemNumber || item.id,
      item.serialNumber || '-',
      item.classification || 'asset',
      item.name,
      item.hsCode || 'N/A',
      item.quantity || 1,
      item.unit || 'EA',
      item.weight || 'N/A',
      item.cifPriceUsd ?? 0,
      item.customsDeclarationNumber || item.importCustomsNumber || 'N/A',
      item.invoiceNumber || 'N/A',
      item.customsPdfFileName || getPresetCustomsPdfInfo(item.customsDeclarationNumber || item.importCustomsNumber)?.fileName || 'N/A',
      [item.warehouseLocation, item.areaRemark].filter(Boolean).join(' • '),
      exportRegime === 'drawback_privilege' || item.status === 'drawback' ? 'Drawback 12M Privilege' : 'Standard Free Zone Re-Export',
      (drawbackTaxPaidImportNo.trim() || item.drawbackTaxPaidImportNo || '-'),
      (drawbackPrivilegeExpiryDate || item.drawbackPrivilegeExpiryDate || '-'),
      exportDeclarationNo,
      item.drawbackReturnImportNo || '-'
    ]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([...headerRows, ...bodyRows]);
    ws['!cols'] = [
      { wch: 18 }, { wch: 22 }, { wch: 14 }, { wch: 36 }, { wch: 12 },
      { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 14 }, { wch: 24 },
      { wch: 24 }, { wch: 32 }, { wch: 36 }, { wch: 24 }, { wch: 24 },
      { wch: 18 }, { wch: 24 }, { wch: 24 }
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Export Reference');
    XLSX.writeFile(wb, `${exportDeclarationNo}_Customs_Reference.xlsx`);
    showToast(`Exported customs reference manifest ${exportDeclarationNo}_Customs_Reference.xlsx`, 'success');
  };

  const handleConfirmExport = async () => {
    if (selectedItems.length === 0) {
      showToast('No items selected for export clearance', 'error');
      return;
    }

    if (exportRegime === 'drawback_privilege') {
      const hasSharedTaxPaid = Boolean(drawbackTaxPaidImportNo.trim());
      const missingItemPaidNo = selectedItems.some((it) => !hasSharedTaxPaid && !it.drawbackTaxPaidImportNo?.trim());
      if (missingItemPaidNo) {
        showToast('Please enter the Tax-Paid Import Customs Clearance No. for 12-Month Drawback privilege tracking', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    let count = 0;

    try {
      for (const item of selectedItems) {
        const importDec = item.customsDeclarationNumber || item.importCustomsNumber;
        const preset = getPresetCustomsPdfInfo(importDec);
        const isDrawbackMode = exportRegime === 'drawback_privilege';
        const resolvedTaxPaidNo = drawbackTaxPaidImportNo.trim() || item.drawbackTaxPaidImportNo || '';
        const resolvedTaxPaidDate = drawbackTaxPaidDate || item.drawbackTaxPaidDate || exportDate;
        const resolvedExpiry =
          drawbackPrivilegeExpiryDate || item.drawbackPrivilegeExpiryDate || addTwelveMonths(resolvedTaxPaidDate);

        const updatePayload: Record<string, any> = {
          status: isDrawbackMode ? 'drawback' : 'exported',
          isExported: true,
          exportCustomsNumber: exportDeclarationNo.trim(),
          exportDeclarationNumber: exportDeclarationNo.trim(),
          exportDestination: `${destinationCountry} - ${destinationPort}`,
          exportDate: exportDate,
          areaRemark: isDrawbackMode
            ? `Drawback Exported via ${portOfExit} to ${destinationCountry} on ${exportDate} (Exp Ref: ${exportDeclarationNo.trim()})`
            : `Exported via ${portOfExit} to ${destinationCountry} on ${exportDate}`
        };

        if (isDrawbackMode) {
          updatePayload.drawbackStage = 'exported_on_privilege';
          updatePayload.drawbackTaxPaidImportNo = resolvedTaxPaidNo;
          updatePayload.drawbackTaxPaidDate = resolvedTaxPaidDate;
          updatePayload.drawbackPrivilegeExpiryDate = resolvedExpiry;
          updatePayload.drawbackExportNo = exportDeclarationNo.trim();
          updatePayload.drawbackExportDate = exportDate;
          if (drawbackNotes.trim()) {
            updatePayload.drawbackNotes = drawbackNotes.trim();
          }
        }

        // Preserve import PDF evidence links so exported history can always reference & download it
        if (!item.customsPdfUrl && preset?.url) {
          updatePayload.customsPdfUrl = preset.url;
        }
        if (!item.customsPdfFileName && preset?.fileName) {
          updatePayload.customsPdfFileName = preset.fileName;
        }

        await updateDoc(doc(db, 'assets', item.id), updatePayload);
        count++;
      }

      showToast(
        exportRegime === 'drawback_privilege'
          ? `Successfully exported ${count} items under 12-Month Drawback Privilege (${exportDeclarationNo.trim()})`
          : `Successfully moved ${count} items out to Export (${destinationCountry})`,
        'success'
      );
      onSuccess(count);
      onClose();
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, 'assets');
      showToast('Failed to update export status in database', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintManifest = () => {
    window.print();
  };

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4030] flex items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col border-0 sm:border sm:border-slate-200 animate-in fade-in zoom-in-95">
        
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-400">
              <Send className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-black uppercase tracking-tight text-white">
                  Move Out to Export (Customs Clearance & Dispatch)
                </h3>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30">
                  Export Declaration
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                Generate re-export customs manifest and update inventory status for dispatched equipment and spare parts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadExportReferenceExcel}
              disabled={selectedItems.length === 0}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Export Reference (.xlsx)
            </button>
            <button
              type="button"
              onClick={handlePrintManifest}
              className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print Manifest
            </button>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-full text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* Export Parameters Grid */}
          <div className="p-5 bg-blue-50/50 rounded-2xl border border-blue-100 space-y-4">
            <h4 className="text-xs font-black uppercase tracking-wider text-blue-950 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600" /> Export Customs Declaration Parameters
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Export Declaration No. *
                </label>
                <input
                  type="text"
                  value={exportDeclarationNo}
                  onChange={e => setExportDeclarationNo(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-mono font-bold text-blue-900 outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-black uppercase text-slate-500">
                    Destination Country / Location (Free Form) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setIsFreeFormDestination(!isFreeFormDestination)}
                    className="text-[9px] font-black uppercase px-2 py-0.5 rounded text-blue-700 bg-blue-100 hover:bg-blue-200 transition-colors"
                    title="Toggle between free-form text input and preset dropdown"
                  >
                    {isFreeFormDestination ? 'Presets List' : '✏️ Free Form'}
                  </button>
                </div>

                {isFreeFormDestination ? (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      required
                      list="destination-country-suggestions"
                      placeholder="e.g. MYANMAR (MM), VIETNAM, Rig POSCO BW-1..."
                      value={destinationCountry}
                      onChange={e => setDestinationCountry(e.target.value)}
                      className="w-full px-3 py-2 bg-white border-2 border-blue-300 rounded-xl font-bold text-slate-800 focus:ring-2 focus:ring-blue-500 outline-none shadow-2xs"
                    />
                    <datalist id="destination-country-suggestions">
                      <option value="MYANMAR (MM) - Gulf of Mottama" />
                      <option value="MALAYSIA (MY) - Kemaman / Labuan" />
                      <option value="SINGAPORE (SG) - Loyang Base" />
                      <option value="THAILAND OFFSHORE (TH) - Gulf of Thailand" />
                      <option value="VIETNAM (VN) - Vung Tau" />
                      <option value="INDONESIA (ID) - Batam / Jakarta" />
                      <option value="UNITED KINGDOM (UK) - Aberdeen" />
                      <option value="UNITED STATES (US) - Houston" />
                      <option value="Rig POSCO BW-1" />
                      <option value="Yadana Field Offshore" />
                      <option value="Zawtika Field Offshore" />
                    </datalist>

                    {/* Quick suggestion chips for rapid filling */}
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[9px] font-bold text-slate-400">Quick Fill:</span>
                      {['MYANMAR (MM)', 'MALAYSIA (MY)', 'SINGAPORE (SG)', 'TH OFFSHORE', 'VIETNAM'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDestinationCountry(preset)}
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition-colors"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <select
                    value={destinationCountry}
                    onChange={e => setDestinationCountry(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-slate-800 outline-none"
                  >
                    <option value="MYANMAR (MM)">MYANMAR (MM) - Gulf of Mottama</option>
                    <option value="MALAYSIA (MY)">MALAYSIA (MY) - Kemaman / Labuan</option>
                    <option value="SINGAPORE (SG)">SINGAPORE (SG) - Loyang Base</option>
                    <option value="THAILAND OFFSHORE (TH)">THAILAND OFFSHORE (Gulf of Thailand)</option>
                    <option value="INDONESIA (ID)">INDONESIA (ID)</option>
                    <option value="VIETNAM (VN)">VIETNAM (VN)</option>
                    <option value="UNITED KINGDOM (UK)">UNITED KINGDOM (UK)</option>
                  </select>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Export Date
                </label>
                <input
                  type="date"
                  value={exportDate}
                  onChange={e => setExportDate(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-slate-800 outline-none"
                />
              </div>
            </div>

            {/* Row 2: Destination Port, Vessel, Port of Exit (All Free Form) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-1">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Destination Port / Offshore Field (Free Form)
                </label>
                <input
                  type="text"
                  placeholder="e.g. YANGON / OFFSHORE PLATFORM, Kemaman Base..."
                  value={destinationPort}
                  onChange={e => setDestinationPort(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-medium text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Vessel / Mode of Transport
                </label>
                <input
                  type="text"
                  value={exportVessel}
                  onChange={e => setExportVessel(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-medium text-slate-800 outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Port of Exit / Free Zone Clearance
                </label>
                <input
                  type="text"
                  value={portOfExit}
                  onChange={e => setPortOfExit(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-medium text-slate-800 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Customs Regime Selector: Standard Re-Export vs 12-Month Tax-Paid Drawback Privilege */}
          <div className="p-4 sm:p-5 bg-violet-50/70 rounded-2xl border border-violet-200 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-violet-950 flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-violet-600" />
                Customs Export Procedure / Drawback 12-Month Privilege
              </h4>
              <span className="text-[10px] font-bold text-violet-700 bg-violet-100 px-2.5 py-0.5 rounded-full">
                Free Zone Tax-Paid Re-Import Tracking
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setExportRegime('standard_export')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  exportRegime === 'standard_export'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase">Standard Free Zone Re-Export</span>
                  <Send className="w-4 h-4 shrink-0" />
                </div>
                <p className={`text-[10px] mt-1 ${exportRegime === 'standard_export' ? 'text-blue-100' : 'text-slate-500'}`}>
                  Standard permanent dispatch — marks item status as Exported Out.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setExportRegime('drawback_privilege')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  exportRegime === 'drawback_privilege'
                    ? 'bg-violet-700 text-white border-violet-700 shadow-sm'
                    : 'bg-white text-violet-900 border-violet-200 hover:border-violet-400'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase">Drawback Privilege (12 Months Return)</span>
                  <RotateCcw className="w-4 h-4 shrink-0" />
                </div>
                <p className={`text-[10px] mt-1 ${exportRegime === 'drawback_privilege' ? 'text-violet-100' : 'text-slate-600'}`}>
                  Items already paid import tax — track Export Clearance No. for tax-free back-load return to Thailand within 12 months.
                </p>
              </button>
            </div>

            {exportRegime === 'drawback_privilege' && (
              <div className="bg-white p-3.5 rounded-xl border border-violet-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-violet-900 mb-1">
                      Tax-Paid Import Clearance No. *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. A010-0-6911-TAXPAID"
                      value={drawbackTaxPaidImportNo}
                      onChange={e => setDrawbackTaxPaidImportNo(e.target.value)}
                      className="w-full px-3 py-2 bg-violet-50/50 border border-violet-300 rounded-xl font-mono font-bold text-violet-950 outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-violet-900 mb-1">
                      Tax-Paid Date (Start 12M)
                    </label>
                    <input
                      type="date"
                      value={drawbackTaxPaidDate}
                      onChange={e => {
                        const val = e.target.value;
                        setDrawbackTaxPaidDate(val);
                        const nextExp = addTwelveMonths(val);
                        if (nextExp) setDrawbackPrivilegeExpiryDate(nextExp);
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-violet-200 rounded-xl font-bold text-slate-800 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-violet-900 mb-1 flex items-center gap-1">
                      <Clock className="w-3 h-3 text-violet-600" />
                      12-Month Privilege Expiry
                    </label>
                    <input
                      type="date"
                      value={drawbackPrivilegeExpiryDate}
                      onChange={e => setDrawbackPrivilegeExpiryDate(e.target.value)}
                      className="w-full px-3 py-2 bg-amber-50/60 border border-amber-300 rounded-xl font-mono font-black text-amber-950 outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] font-medium text-violet-800 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5">
                  Export Clearance <strong className="font-mono">{exportDeclarationNo}</strong> will be recorded as using this Drawback privilege so when items back-load to Thailand, you can reference both numbers without paying import tax again.
                </p>
              </div>
            )}
          </div>

          {/* Import Customs Clearance PDF Evidence (Reference & Download to Declare to Customs) */}
          {uniqueImportDeclarations.length > 0 && (
            <div className="p-4 bg-rose-50/60 rounded-2xl border border-rose-200 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-rose-950 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-rose-600" />
                  Referenced Import Customs Declarations (กศก.99/1 PDF Evidence for Export Declaration)
                </h4>
                <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-2.5 py-0.5 rounded-full">
                  {uniqueImportDeclarations.length} Import Declaration(s) Linked
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {uniqueImportDeclarations.map((dec) => (
                  <div
                    key={dec.declarationNo}
                    className="bg-white p-3 rounded-xl border border-rose-200 flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-xs text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                          {dec.declarationNo}
                        </span>
                        <span className="text-[10px] font-bold text-slate-600">
                          {dec.itemCount} item(s)
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-mono truncate mt-1">
                        {dec.fileName}
                        {dec.invoiceNumber ? ` • Inv/BL: ${dec.invoiceNumber}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={loadingPdfKey === dec.declarationNo}
                        onClick={() => handlePreviewImportPdf(dec)}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="View uploaded Import กศก.99/1 PDF"
                      >
                        <Eye className="w-3 h-3 text-rose-600" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingPdfKey === dec.declarationNo}
                        onClick={() => handleDownloadImportPdf(dec)}
                        className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Download Import กศก.99/1 PDF to declare to customs"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download PDF</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Selected Items Breakdown: Separate between Assets, M&S & Chemical */}
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Manifest Items ({selectedItems.length} selected for export)
              </h4>
              <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
                <span className="px-2.5 py-1 bg-indigo-100 text-indigo-800 rounded-lg flex items-center gap-1">
                  <Box className="w-3.5 h-3.5" /> {assetItems.length} Capital Assets
                </span>
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-lg flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5" /> {msItems.length} M&S Spare Parts
                </span>
                {chemicalItems.length > 0 && (
                  <span className="px-2.5 py-1 bg-purple-100 text-purple-800 rounded-lg flex items-center gap-1">
                    <FlaskConical className="w-3.5 h-3.5" /> {chemicalItems.length} Chemicals
                  </span>
                )}
              </div>
            </div>

            {/* Assets List */}
            {assetItems.length > 0 && (
              <div className="bg-white rounded-2xl border-2 border-indigo-100 p-4 space-y-2">
                <div className="text-xs font-black uppercase tracking-wider text-indigo-900 flex items-center gap-1.5 pb-2 border-b border-indigo-50">
                  <Box className="w-4 h-4 text-indigo-600" />
                  Capital Equipment & Fixed Assets ({assetItems.length})
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {assetItems.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded text-[10px]">
                            {item.itemNumber || item.id}
                          </span>
                          <span className="font-black text-slate-900">{item.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-3">
                          <span>HS: {item.hsCode || 'N/A'}</span>
                          <span>Weight: {item.weight}</span>
                          <span>Dim: {item.dimensions}</span>
                          <span>Import Doc: {item.importCustomsNumber}</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 bg-indigo-50 text-indigo-700 rounded-md shrink-0">
                        Asset
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* M&S Spare Parts List */}
            {msItems.length > 0 && (
              <div className="bg-white rounded-2xl border-2 border-emerald-100 p-4 space-y-2">
                <div className="text-xs font-black uppercase tracking-wider text-emerald-900 flex items-center gap-1.5 pb-2 border-b border-emerald-50">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  Materials & Supplies (M&S Spare Parts) ({msItems.length})
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {msItems.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded text-[10px]">
                            {item.itemNumber || item.id}
                          </span>
                          <span className="font-black text-slate-900">{item.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-3">
                          <span>HS: {item.hsCode || 'N/A'}</span>
                          <span>Weight: {item.weight}</span>
                          <span>Dim: {item.dimensions}</span>
                          <span>Import Doc: {item.importCustomsNumber}</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-md shrink-0">
                        M&S Part
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Chemicals List */}
            {chemicalItems.length > 0 && (
              <div className="bg-white rounded-2xl border-2 border-purple-100 p-4 space-y-2">
                <div className="text-xs font-black uppercase tracking-wider text-purple-900 flex items-center gap-1.5 pb-2 border-b border-purple-50">
                  <FlaskConical className="w-4 h-4 text-purple-600" />
                  Chemicals &amp; Hazardous Cargo ({chemicalItems.length})
                </div>
                <div className="divide-y divide-slate-100 text-xs">
                  {chemicalItems.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-purple-700 bg-purple-50 px-1.5 py-0.2 rounded text-[10px]">
                            {item.itemNumber || item.id}
                          </span>
                          <span className="font-black text-slate-900">{item.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-3 flex-wrap">
                          <span>HS: {item.hsCode || 'N/A'}</span>
                          <span>Weight: {item.weight}</span>
                          <span>Import Doc: {item.customsDeclarationNumber || item.importCustomsNumber}</span>
                          {item.warehouseLocation && <span>Area: {item.warehouseLocation}</span>}
                        </div>
                      </div>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 bg-purple-50 text-purple-700 rounded-md shrink-0">
                        Chemical
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedItems.length === 0 && (
              <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">No items selected</p>
                <p className="text-[11px] text-slate-500 mt-1">Please select items from the inventory list to dispatch for export.</p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-200 flex items-center justify-between flex-wrap gap-4 shrink-0">
          <div className="text-xs text-slate-600 font-medium">
            {exportRegime === 'drawback_privilege' ? (
              <>
                Items will be marked as <span className="font-bold text-violet-700">Drawback (12M Privilege)</span> linking Tax-Paid Import &amp; Export Clearance for tax-free return to Thailand.
              </>
            ) : (
              <>
                Items will be marked as <span className="font-bold text-blue-700">Exported</span> with linked Import กศก.99/1 PDF evidence preserved.
              </>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmExport}
              disabled={isSubmitting || selectedItems.length === 0}
              className={`px-6 py-2.5 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50 cursor-pointer ${
                exportRegime === 'drawback_privilege'
                  ? 'bg-violet-700 hover:bg-violet-800 shadow-violet-200'
                  : 'bg-blue-600 hover:bg-blue-700 shadow-blue-200'
              }`}
            >
              <Check className="w-4 h-4 stroke-[3]" />
              {isSubmitting
                ? 'Processing Clearance...'
                : exportRegime === 'drawback_privilege'
                ? `Confirm Drawback Export (${selectedItems.length})`
                : `Confirm Export of ${selectedItems.length} Items`}
            </button>
          </div>
        </div>

        {/* Inline Import Customs PDF Preview Modal */}
        {previewPdfState && (
          <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[4100] flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl h-[86vh] flex flex-col border border-slate-200 overflow-hidden">
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div>
                  <h4 className="text-sm font-black uppercase">{previewPdfState.title}</h4>
                  <p className="text-xs text-slate-400 font-mono">{previewPdfState.fileName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={previewPdfState.url}
                    download={previewPdfState.fileName}
                    className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> Download PDF
                  </a>
                  <button
                    type="button"
                    onClick={handleClosePreviewPdf}
                    className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-slate-100 p-3 overflow-hidden">
                <iframe
                  src={previewPdfState.url}
                  title="Import Customs PDF Evidence"
                  className="w-full h-full rounded-2xl border border-slate-300 bg-white"
                />
              </div>
            </div>
          </div>
        )}

      </div>
    </div>,
    document.body
  );
};
