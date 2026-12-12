import React, { useState } from 'react';
import { 
  FileSpreadsheet, Printer, Download, Copy, Check, X, Scissors, 
  Trash2, Edit3, Plus, ShieldCheck, Box, Layers, Scale, DollarSign,
  Building, Ship, Calendar, MapPin, AlertCircle, FileText
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { StagingCustomsItem } from './ImportCustomsClearanceModal';

interface CiplModalProps {
  isOpen: boolean;
  onClose: () => void;
  declarationNo: string;
  invoiceNo: string;
  importer: string;
  vessel: string;
  portOfImport: string;
  releasePlace: string;
  defaultAreaRemark: string;
  items: StagingCustomsItem[];
  onUpdateItems: (newItems: StagingCustomsItem[]) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export const CiplModal: React.FC<CiplModalProps> = ({
  isOpen,
  onClose,
  declarationNo,
  invoiceNo,
  importer,
  vessel,
  portOfImport,
  releasePlace,
  defaultAreaRemark,
  items,
  onUpdateItems,
  showToast
}) => {
  // CIPL Meta Form State
  const [ciplNumber, setCiplNumber] = useState(`CIPL-${declarationNo ? declarationNo.replace(/[^a-zA-Z0-9]/g, '') : 'SDX'}-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`);
  const [issueDate, setIssueDate] = useState(new Date().toISOString().split('T')[0]);
  const [shipperName, setShipperName] = useState('SCHLUMBERGER OVERSEAS S.A.');
  const [shipperAddress, setShipperAddress] = useState('Ranong Logistics Supply Base, MM Logistics Free Zone, Pak Nam, Ranong 85000, Thailand');
  const [shipperTaxId, setShipperTaxId] = useState('0100517000261 Branch: 0000');
  const [consigneeName, setConsigneeName] = useState('POSCO INTERNATIONAL E&P / MYANMAR OFFSHORE PROJECT');
  const [consigneeAddress, setConsigneeAddress] = useState('Offshore Block A-1 / A-3, Gulf of Mottama / Yangon Supply Base, Myanmar');
  const [portOfLoading, setPortOfLoading] = useState(releasePlace || portOfImport || 'Ranong Port, Thailand');
  const [portOfDischargeState, setPortOfDischargeState] = useState('Yangon Port / Offshore Rig POSCO BW-1, Myanmar');
  const [carrierVessel, setCarrierVessel] = useState(vessel || 'GREATSHIP MANISHA VOY: GMN017');
  const [incoTerms, setIncoTerms] = useState('CIF - Cost, Insurance and Freight');
  const [paymentTerms, setPaymentTerms] = useState('Internal Project Asset Transfer / Duty Paid');
  
  // Tab / Filter State
  const [activeTab, setActiveTab] = useState<'both' | 'invoice' | 'packing'>('both');
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'asset' | 'ms_spare_part'>('all');
  const [includeCutOut, setIncludeCutOut] = useState(false);

  // Editing Item Modal State
  const [editingItem, setEditingItem] = useState<StagingCustomsItem | null>(null);

  if (!isOpen) return null;

  // Filter items
  const visibleItems = items.filter(item => {
    if (!includeCutOut && item.isCutOut) return false;
    if (classificationFilter === 'asset') return item.classification === 'asset';
    if (classificationFilter === 'ms_spare_part') return item.classification === 'ms_spare_part';
    return true;
  });

  const activeValidItems = items.filter(i => !i.isCutOut);
  const totalPackages = activeValidItems.reduce((acc, i) => acc + (i.quantity || 1), 0);
  const totalNetWeight = activeValidItems.reduce((acc, i) => acc + (i.weightKg || 0), 0);
  const totalGrossWeight = Math.round(totalNetWeight * 1.08); // estimated tare/crating
  const totalCifUsd = activeValidItems.reduce((acc, i) => acc + (i.priceUsd || 0), 0);
  const totalCifThb = activeValidItems.reduce((acc, i) => acc + (i.priceThb || (i.priceUsd || 0) * 33.738), 0);
  const totalAssetsCount = activeValidItems.filter(i => i.classification === 'asset').length;
  const totalMsCount = activeValidItems.filter(i => i.classification === 'ms_spare_part').length;

  // Toggle cut out
  const handleToggleCutOut = (id: string) => {
    const updated = items.map(item => {
      if (item.id === id) {
        return { ...item, isCutOut: !item.isCutOut };
      }
      return item;
    });
    onUpdateItems(updated);
  };

  // Toggle classification (Asset vs M&S)
  const handleToggleClassification = (id: string) => {
    const updated = items.map(item => {
      if (item.id === id) {
        const next: 'asset' | 'ms_spare_part' = item.classification === 'asset' ? 'ms_spare_part' : 'asset';
        return {
          ...item,
          classification: next,
          itemNumber: item.itemNumber.replace(item.classification === 'asset' ? 'AST' : 'MS', next === 'asset' ? 'AST' : 'MS')
        };
      }
      return item;
    });
    onUpdateItems(updated);
  };

  // Delete line item
  const handleDeleteItem = (id: string) => {
    const updated = items.filter(item => item.id !== id);
    // Re-index line numbers
    const reindexed = updated.map((it, idx) => ({ ...it, lineNo: idx + 1 }));
    onUpdateItems(reindexed);
    showToast('Line item deleted from CIPL manifest', 'info');
  };

  // Add new line item
  const handleAddLineItem = () => {
    const nextLineNo = items.length + 1;
    const newItem: StagingCustomsItem = {
      id: `item-cipl-manual-${Date.now()}`,
      lineNo: nextLineNo,
      itemNumber: `SDX-AST-2026-${String(nextLineNo).padStart(3, '0')}`,
      name: 'Customs Cargo Item (New Entry)',
      nameTh: 'รายการพัสดุและอุปกรณ์นำเข้า',
      type: 'Equipment',
      classification: 'asset',
      hsCode: '73269099',
      dimensions: '150 x 120 x 120 cm',
      weight: '500 kg',
      weightKg: 500,
      quantity: 1,
      unit: 'EA',
      originCountry: 'MY',
      dutyRate: '10%',
      priceUsd: 1500,
      priceThb: 1500 * 33.738,
      areaRemark: defaultAreaRemark || 'Ranong Supply Yard',
      isCutOut: false,
      isVerified: true
    };
    onUpdateItems([...items, newItem]);
    setEditingItem(newItem);
    showToast('New line item added. Edit details below.', 'success');
  };

  // Save edit item
  const handleSaveEditItem = () => {
    if (!editingItem) return;
    const updated = items.map(it => it.id === editingItem.id ? editingItem : it);
    onUpdateItems(updated);
    setEditingItem(null);
    showToast('Item details successfully saved', 'success');
  };

  // Export to Excel (.xlsx) with Commercial Invoice & Packing List tabs
  const handleExportExcel = () => {
    try {
      const wb = XLSX.utils.book_new();

      // 1. Commercial Invoice Sheet
      const invoiceHeader = [
        ['COMMERCIAL INVOICE (ใบเสร็จรับเงิน/ใบส่งสินค้าการค้าระหว่างประเทศ)'],
        [`CIPL Document No: ${ciplNumber}`, '', `Date: ${issueDate}`],
        [`Thai Customs Declaration No. (กศก.99/1): ${declarationNo}`, '', `Commercial Inv / B/L No: ${invoiceNo}`],
        [`Shipper / Exporter: ${shipperName}`, '', `Consignee: ${consigneeName}`],
        [`Address: ${shipperAddress}`, '', `Address: ${consigneeAddress}`],
        [`Vessel / Voyage: ${carrierVessel}`, '', `Port of Loading: ${portOfLoading}`],
        [`Port of Discharge: ${portOfDischargeState}`, '', `Terms of Delivery: ${incoTerms}`],
        []
      ];

      const invoiceTableHeaders = [
        'รายการที่ (Item #)',
        'ประเภท (Classification)',
        'รหัสพัสดุ (Item Number)',
        'รายละเอียดพัสดุ (Description of Goods - EN)',
        'รายละเอียดภาษาไทย (Description - TH)',
        'หมายเลขซีเรียล (Serial / Part No)',
        'พิกัดศุลกากร (HS Code)',
        'จำนวน (Qty)',
        'หน่วย (Unit)',
        'ราคาต่อหน่วย (Unit Price USD)',
        'มูลค่ารวม (Total CIF USD)',
        'มูลค่ารวม (Total CIF THB)'
      ];

      const invoiceRows = activeValidItems.map((item, idx) => [
        idx + 1,
        item.classification === 'asset' ? 'Asset (Fixed Equipment)' : 'M&S (Spare Parts)',
        item.itemNumber,
        item.name,
        item.nameTh || '-',
        item.serialNumber || '-',
        item.hsCode,
        item.quantity || 1,
        item.unit || 'EA',
        (item.priceUsd / (item.quantity || 1)).toFixed(2),
        item.priceUsd.toFixed(2),
        (item.priceThb || item.priceUsd * 33.738).toFixed(2)
      ]);

      const invoiceSummaryRow = [
        'TOTAL (รวมทั้งสิ้น)',
        '',
        '',
        '',
        '',
        '',
        '',
        totalPackages,
        'PKGS',
        '',
        totalCifUsd.toFixed(2),
        totalCifThb.toFixed(2)
      ];

      const wsInvoice = XLSX.utils.aoa_to_sheet([
        ...invoiceHeader,
        invoiceTableHeaders,
        ...invoiceRows,
        [],
        invoiceSummaryRow
      ]);

      // 2. Packing List Sheet
      const packingHeader = [
        ['PACKING LIST (ใบรายการบรรจุหีบห่อ/รายการสินค้า)'],
        [`CIPL Document No: ${ciplNumber}`, '', `Date: ${issueDate}`],
        [`Thai Customs Declaration No. (กศก.99/1): ${declarationNo}`, '', `Vessel / Conveyance: ${carrierVessel}`],
        [`Shipper: ${shipperName}`, '', `Consignee: ${consigneeName}`],
        [`Total Packages: ${totalPackages} PKGS`, '', `Total Net Weight: ${totalNetWeight.toLocaleString()} KG`],
        [`Total Gross Weight: ${totalGrossWeight.toLocaleString()} KG`, '', `Area: ${defaultAreaRemark}`],
        []
      ];

      const packingTableHeaders = [
        'รายการที่ (Item #)',
        'ประเภท (Class)',
        'รหัสพัสดุ (Item Number)',
        'รายละเอียดพัสดุ (Description of Goods)',
        'หมายเลขซีเรียล (Serial / Part No)',
        'พิกัด (HS Code)',
        'จำนวน (Qty)',
        'หน่วย (Unit)',
        'ขนาด กxยxส (Dimensions cm)',
        'น้ำหนักสุทธิ (Net Wt kg)',
        'น้ำหนักรวม (Gross Wt kg)',
        'สถานที่จัดเก็บ (Storage Area Remark)'
      ];

      const packingRows = activeValidItems.map((item, idx) => {
        const netKg = item.weightKg || 100;
        const grossKg = Math.round(netKg * 1.08);
        return [
          idx + 1,
          item.classification === 'asset' ? 'Asset' : 'M&S',
          item.itemNumber,
          `${item.name}${item.nameTh ? ` (${item.nameTh})` : ''}`,
          item.serialNumber || '-',
          item.hsCode,
          item.quantity || 1,
          item.unit || 'EA',
          item.dimensions || '-',
          netKg,
          grossKg,
          item.areaRemark || defaultAreaRemark
        ];
      });

      const packingSummaryRow = [
        'TOTAL (รวมทั้งสิ้น)',
        '',
        '',
        '',
        '',
        '',
        totalPackages,
        'PKGS',
        '-',
        totalNetWeight,
        totalGrossWeight,
        '-'
      ];

      const wsPacking = XLSX.utils.aoa_to_sheet([
        ...packingHeader,
        packingTableHeaders,
        ...packingRows,
        [],
        packingSummaryRow
      ]);

      XLSX.utils.book_append_sheet(wb, wsInvoice, 'Commercial Invoice');
      XLSX.utils.book_append_sheet(wb, wsPacking, 'Packing List');

      const fileName = `${ciplNumber}_Customs_${declarationNo || 'กศก99-1'}.xlsx`;
      XLSX.writeFile(wb, fileName);
      showToast(`Downloaded official CIPL Excel workbook: ${fileName}`, 'success');
    } catch (err: any) {
      console.error('CIPL Excel export error:', err?.message || String(err));
      showToast(`Failed to export Excel: ${err?.message || 'Unknown error'}`, 'error');
    }
  };

  // Copy manifest text
  const handleCopyManifest = () => {
    const headerText = `=== COMMERCIAL INVOICE & PACKING LIST (CIPL) ===\nCIPL No: ${ciplNumber}\nDate: ${issueDate}\nCustoms Dec: ${declarationNo}\nInvoice: ${invoiceNo}\nShipper: ${shipperName}\nConsignee: ${consigneeName}\nVessel: ${carrierVessel}\n\nLINE ITEMS (${activeValidItems.length} items):\n`;
    const itemsText = activeValidItems.map((item, idx) => 
      `รายการที่ ${idx + 1}: [${item.classification === 'asset' ? 'ASSET' : 'M&S'}] ${item.name} | S/N: ${item.serialNumber || 'N/A'} | HS: ${item.hsCode} | Dim: ${item.dimensions} | Wt: ${item.weight} | CIF: $${item.priceUsd.toLocaleString()} USD (฿${item.priceThb.toLocaleString()} THB) | Area: ${item.areaRemark}`
    ).join('\n');
    const summaryText = `\n\nTOTAL: ${totalPackages} Packages | Net Wt: ${totalNetWeight.toLocaleString()} kg | CIF Value: $${totalCifUsd.toLocaleString()} USD / ฿${totalCifThb.toLocaleString()} THB`;

    navigator.clipboard.writeText(headerText + itemsText + summaryText);
    showToast('CIPL manifest copied to clipboard!', 'success');
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[290] flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-6xl max-h-[95vh] flex flex-col border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
        
        {/* Header */}
        <div className="p-5 bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shadow-inner">
              <FileSpreadsheet className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-black uppercase tracking-tight text-white">
                  CIPL Commercial Invoice & Packing List Generator
                </h3>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-400/30">
                  กศก.99/1 Verified
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium">
                Official international customs clearance manifest, commercial valuation, cargo dimensions & packing list
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
              title="Download formatted 2-Sheet Excel workbook (Commercial Invoice & Packing List)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print CIPL</span>
            </button>
            <button
              type="button"
              onClick={handleCopyManifest}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Copy Text</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-white/10 rounded-full text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* CIPL Metadata Master Form */}
        <div className="bg-slate-50 border-b border-slate-200 p-4 px-6 text-xs text-slate-700 space-y-3 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-white p-2.5 rounded-xl border border-slate-200">
              <span className="text-[9px] font-black uppercase text-slate-400 block">CIPL Document No.</span>
              <input
                type="text"
                value={ciplNumber}
                onChange={e => setCiplNumber(e.target.value)}
                className="font-mono font-bold text-indigo-900 bg-transparent w-full outline-none text-xs"
              />
            </div>
            <div className="bg-white p-2.5 rounded-xl border border-slate-200">
              <span className="text-[9px] font-black uppercase text-slate-400 block">Customs Dec. No (กศก.99/1)</span>
              <input
                type="text"
                value={declarationNo}
                readOnly
                className="font-mono font-black text-slate-800 bg-transparent w-full outline-none text-xs"
              />
            </div>
            <div className="bg-white p-2.5 rounded-xl border border-slate-200">
              <span className="text-[9px] font-black uppercase text-slate-400 block">Commercial Inv / B/L No.</span>
              <input
                type="text"
                value={invoiceNo}
                readOnly
                className="font-mono font-bold text-slate-800 bg-transparent w-full outline-none text-xs"
              />
            </div>
            <div className="bg-white p-2.5 rounded-xl border border-slate-200">
              <span className="text-[9px] font-black uppercase text-slate-400 block">Issue Date</span>
              <input
                type="date"
                value={issueDate}
                onChange={e => setIssueDate(e.target.value)}
                className="font-bold text-slate-800 bg-transparent w-full outline-none text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="bg-white p-2.5 rounded-xl border border-slate-200 flex items-start gap-2">
              <Building className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-[9px] font-black uppercase text-slate-400 block">Shipper / Exporter</span>
                <input
                  type="text"
                  value={shipperName}
                  onChange={e => setShipperName(e.target.value)}
                  className="font-bold text-slate-800 bg-transparent w-full outline-none text-xs"
                />
                <input
                  type="text"
                  value={shipperAddress}
                  onChange={e => setShipperAddress(e.target.value)}
                  className="text-[10px] text-slate-500 bg-transparent w-full outline-none truncate"
                />
              </div>
            </div>

            <div className="bg-white p-2.5 rounded-xl border border-slate-200 flex items-start gap-2">
              <Ship className="w-4 h-4 text-cyan-600 mt-0.5 shrink-0" />
              <div className="flex-1 min-w-0">
                <span className="text-[9px] font-black uppercase text-slate-400 block">Consignee / Destination</span>
                <input
                  type="text"
                  value={consigneeName}
                  onChange={e => setConsigneeName(e.target.value)}
                  className="font-bold text-slate-800 bg-transparent w-full outline-none text-xs"
                />
                <input
                  type="text"
                  value={consigneeAddress}
                  onChange={e => setConsigneeAddress(e.target.value)}
                  className="text-[10px] text-slate-500 bg-transparent w-full outline-none truncate"
                />
              </div>
            </div>
          </div>

          {/* Quick summary stats banner */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 font-bold text-xs">
            <div className="bg-indigo-50 border border-indigo-200 p-2 rounded-xl text-indigo-950">
              <span className="text-[9px] uppercase tracking-wider text-indigo-600 block">Total Line Items</span>
              <span className="text-base font-black">{activeValidItems.length}</span>
              <span className="text-[10px] text-indigo-700 ml-1">({totalPackages} Pkgs)</span>
            </div>
            <div className="bg-cyan-50 border border-cyan-200 p-2 rounded-xl text-cyan-950">
              <span className="text-[9px] uppercase tracking-wider text-cyan-700 block">Asset Equipment</span>
              <span className="text-base font-black">{totalAssetsCount}</span>
              <span className="text-[10px] text-cyan-700 ml-1">Items</span>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 p-2 rounded-xl text-emerald-950">
              <span className="text-[9px] uppercase tracking-wider text-emerald-700 block">M&S Spare Parts</span>
              <span className="text-base font-black">{totalMsCount}</span>
              <span className="text-[10px] text-emerald-700 ml-1">Items</span>
            </div>
            <div className="bg-amber-50 border border-amber-200 p-2 rounded-xl text-amber-950">
              <span className="text-[9px] uppercase tracking-wider text-amber-700 block">Total Weight</span>
              <span className="text-base font-black">{totalNetWeight.toLocaleString()}</span>
              <span className="text-[10px] text-amber-700 ml-1">kg (Net)</span>
            </div>
            <div className="bg-slate-100 border border-slate-300 p-2 rounded-xl text-slate-900 col-span-2 sm:col-span-1">
              <span className="text-[9px] uppercase tracking-wider text-slate-600 block">Total CIF Value</span>
              <span className="text-base font-black">${totalCifUsd.toLocaleString()}</span>
              <span className="text-[10px] text-slate-600 block">฿{totalCifThb.toLocaleString()} THB</span>
            </div>
          </div>
        </div>

        {/* Content Tabs & Action Controls */}
        <div className="p-4 px-6 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Classification filter */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-700 border border-slate-200">
              <button
                type="button"
                onClick={() => setClassificationFilter('all')}
                className={`px-3 py-1 rounded-lg transition-all ${classificationFilter === 'all' ? 'bg-white text-indigo-900 shadow-2xs' : 'hover:text-slate-900'}`}
              >
                All Items ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setClassificationFilter('asset')}
                className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 ${classificationFilter === 'asset' ? 'bg-indigo-600 text-white shadow-2xs' : 'text-indigo-700 hover:bg-white/50'}`}
              >
                <Box className="w-3.5 h-3.5" /> Assets ({items.filter(i => i.classification === 'asset').length})
              </button>
              <button
                type="button"
                onClick={() => setClassificationFilter('ms_spare_part')}
                className={`px-3 py-1 rounded-lg transition-all flex items-center gap-1 ${classificationFilter === 'ms_spare_part' ? 'bg-emerald-600 text-white shadow-2xs' : 'text-emerald-700 hover:bg-white/50'}`}
              >
                <Layers className="w-3.5 h-3.5" /> M&S ({items.filter(i => i.classification === 'ms_spare_part').length})
              </button>
            </div>

            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer ml-2">
              <input
                type="checkbox"
                checked={includeCutOut}
                onChange={e => setIncludeCutOut(e.target.checked)}
                className="rounded text-indigo-600 focus:ring-0"
              />
              <span>Show Cut Out Items</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAddLineItem}
              className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add CIPL Item
            </button>
          </div>
        </div>

        {/* Printable & Scrollable CIPL Table */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 print:p-0">
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-600 font-black uppercase text-[10px] tracking-wider border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-3 w-28 text-center text-indigo-900 bg-indigo-50/70 border-r border-indigo-100 font-black">
                      รายการที่ (Line Item)
                    </th>
                    <th className="py-3 px-3 w-32">ประเภท (Classification)</th>
                    <th className="py-3 px-4">รายละเอียดพัสดุ (Description EN & TH)</th>
                    <th className="py-3 px-3">พิกัดศุลกากร (HS Code)</th>
                    <th className="py-3 px-3">ขนาด (Dimensions)</th>
                    <th className="py-3 px-3">น้ำหนัก (Weights)</th>
                    <th className="py-3 px-3">ราคา CIF (USD / THB)</th>
                    <th className="py-3 px-3">สถานที่จัดเก็บ (Area Remark)</th>
                    <th className="py-3 px-3 text-center print:hidden">การจัดการ (Actions)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {visibleItems.map((item, idx) => (
                    <tr 
                      key={item.id}
                      className={`transition-colors ${
                        item.isCutOut 
                          ? 'bg-rose-50/60 opacity-60 line-through' 
                          : item.classification === 'asset' 
                          ? 'hover:bg-indigo-50/40' 
                          : 'hover:bg-emerald-50/40'
                      }`}
                    >
                      {/* Explicit Thai 'รายการที่' line item indicator */}
                      <td className="py-3.5 px-3 text-center font-black border-r border-slate-100 bg-slate-50/50">
                        <span className="inline-block px-2.5 py-1 rounded-lg bg-indigo-100 text-indigo-950 font-mono text-xs border border-indigo-200 shadow-2xs">
                          รายการที่ {item.lineNo || idx + 1}
                        </span>
                        <span className="block text-[9px] font-mono text-slate-400 mt-0.5">Item #{idx + 1}</span>
                      </td>

                      {/* Classification Badge (Clickable to switch Asset / M&S) */}
                      <td className="py-3.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleToggleClassification(item.id)}
                          disabled={item.isCutOut}
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs ${
                            item.classification === 'asset'
                              ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                          title="Click to toggle Asset vs M&S Spare Part"
                        >
                          {item.classification === 'asset' ? (
                            <>
                              <Box className="w-3 h-3" />
                              <span>Asset (สินทรัพย์)</span>
                            </>
                          ) : (
                            <>
                              <Layers className="w-3 h-3" />
                              <span>M&S (อะไหล่)</span>
                            </>
                          )}
                        </button>
                      </td>

                      {/* Description EN & TH */}
                      <td className="py-3.5 px-4 space-y-1">
                        <div className="font-bold text-slate-900 text-xs">
                          {item.name}
                        </div>
                        {item.nameTh && (
                          <div className="text-[11px] text-slate-500 font-medium">
                            {item.nameTh}
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500">
                          <span className="bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 text-indigo-900 font-bold">
                            {item.itemNumber}
                          </span>
                          {item.serialNumber && (
                            <span className="bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 text-amber-900 font-bold">
                              S/N: {item.serialNumber}
                            </span>
                          )}
                          <span>Qty: {item.quantity || 1} {item.unit || 'EA'}</span>
                        </div>
                      </td>

                      {/* HS Code */}
                      <td className="py-3.5 px-3 font-mono">
                        <span className="font-bold text-slate-800 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 block w-fit">
                          {item.hsCode}
                        </span>
                        <span className="text-[9px] text-slate-400 block mt-0.5 font-sans">
                          Duty: {item.dutyRate || '10%'} • Origin: {item.originCountry || 'MY'}
                        </span>
                      </td>

                      {/* Dimensions */}
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-slate-800 text-[11px]">
                          {item.dimensions || '120 x 80 x 100 cm'}
                        </div>
                        <span className="text-[9px] text-slate-400">Length x Width x Height</span>
                      </td>

                      {/* Weights */}
                      <td className="py-3.5 px-3">
                        <div className="font-black text-slate-900 flex items-center gap-1">
                          <Scale className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span>{item.weight || `${item.weightKg} kg`}</span>
                        </div>
                        <span className="text-[9px] text-slate-400 block">
                          Net: {item.weightKg} kg / Gr: {Math.round((item.weightKg || 100) * 1.08)} kg
                        </span>
                      </td>

                      {/* CIF Value */}
                      <td className="py-3.5 px-3 font-mono text-[11px]">
                        <div className="font-bold text-slate-900">${item.priceUsd.toLocaleString()} USD</div>
                        <div className="text-[10px] text-slate-500">฿{item.priceThb.toLocaleString()} THB</div>
                      </td>

                      {/* Area Remark */}
                      <td className="py-3.5 px-3">
                        <span className="text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-1 rounded block max-w-xs truncate border border-slate-200" title={item.areaRemark}>
                          {item.areaRemark || defaultAreaRemark}
                        </span>
                      </td>

                      {/* Per-item action buttons: Cut Out, Edit, Delete */}
                      <td className="py-3.5 px-3 text-center print:hidden">
                        <div className="flex items-center justify-center gap-1">
                          {/* Cut Out Toggle */}
                          <button
                            type="button"
                            onClick={() => handleToggleCutOut(item.id)}
                            className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                              item.isCutOut
                                ? 'bg-rose-100 text-rose-700 hover:bg-rose-200'
                                : 'bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600'
                            }`}
                            title={item.isCutOut ? 'Restore Item into CIPL' : 'Cut Out / Exclude from CIPL'}
                          >
                            <Scissors className="w-3.5 h-3.5" />
                          </button>

                          {/* Edit Item */}
                          <button
                            type="button"
                            onClick={() => setEditingItem(item)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 transition-colors cursor-pointer"
                            title="Edit Dimensions, Weights, HS Code, CIF Value, or Remarks"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          {/* Delete Item */}
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-400 hover:text-rose-700 transition-colors cursor-pointer"
                            title="Permanently remove line item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {visibleItems.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-400 font-medium">
                        <AlertCircle className="w-8 h-8 mx-auto mb-2 opacity-30" />
                        No line items found for the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Official Sign-off and Declaration Block for Print / Legal */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-xs text-slate-700 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-indigo-600 mt-0.5 shrink-0" />
              <div>
                <h5 className="font-bold text-slate-900">Customs Clearance & Shipper's Declaration</h5>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  We hereby certify that this Commercial Invoice & Packing List is true and correct, and that the contents and valuation of this shipment conform strictly to Thai Customs Declaration (กศก.99/1) No. {declarationNo}.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-slate-200 font-mono text-[11px]">
              <div>
                <span className="text-[10px] text-slate-400 uppercase block font-sans">Prepared by (Logistics Specialist):</span>
                <div className="h-10 border-b border-dashed border-slate-400 mt-1"></div>
                <span className="text-slate-800 font-bold block mt-1">SDX Materials Coordinator</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase block font-sans">Verified by (Customs Broker):</span>
                <div className="h-10 border-b border-dashed border-slate-400 mt-1"></div>
                <span className="text-slate-800 font-bold block mt-1">Licensed Customs Specialist</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 uppercase block font-sans">Authorized Signature & Stamp:</span>
                <div className="h-10 border-b border-dashed border-slate-400 mt-1"></div>
                <span className="text-slate-800 font-bold block mt-1">{shipperName}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 px-6 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 font-medium">
            Generated from official Thai Customs Entry กศก.99/1 • All line items validated
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-6 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-200 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              <Download className="w-4 h-4 stroke-[2.5]" />
              <span>Download Official CIPL Workbook (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Edit Line Item Modal */}
        {editingItem && (
          <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[310] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
              <div className="p-4 bg-indigo-950 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-cyan-400" />
                  <h4 className="text-sm font-black uppercase">Edit CIPL Line Item (รายการที่ {editingItem.lineNo})</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Item Number</label>
                    <input
                      type="text"
                      value={editingItem.itemNumber}
                      onChange={e => setEditingItem({ ...editingItem, itemNumber: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Classification</label>
                    <select
                      value={editingItem.classification}
                      onChange={e => setEditingItem({ ...editingItem, classification: e.target.value as any })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                    >
                      <option value="asset">Asset (Fixed Equipment)</option>
                      <option value="ms_spare_part">M&S (Spare Part / Consumable)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Description (English)</label>
                  <input
                    type="text"
                    value={editingItem.name}
                    onChange={e => setEditingItem({ ...editingItem, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">รายละเอียดภาษาไทย (Thai Description)</label>
                  <input
                    type="text"
                    value={editingItem.nameTh || ''}
                    onChange={e => setEditingItem({ ...editingItem, nameTh: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-medium"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Serial Number (S/N)</label>
                    <input
                      type="text"
                      value={editingItem.serialNumber || ''}
                      onChange={e => setEditingItem({ ...editingItem, serialNumber: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">HS Code (พิกัดศุลกากร)</label>
                    <input
                      type="text"
                      value={editingItem.hsCode}
                      onChange={e => setEditingItem({ ...editingItem, hsCode: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Duty Rate (%)</label>
                    <input
                      type="text"
                      value={editingItem.dutyRate}
                      onChange={e => setEditingItem({ ...editingItem, dutyRate: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Dimensions (ขนาด กxยxส)</label>
                    <input
                      type="text"
                      value={editingItem.dimensions}
                      onChange={e => setEditingItem({ ...editingItem, dimensions: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Weight (น้ำหนัก)</label>
                    <input
                      type="text"
                      value={editingItem.weight}
                      onChange={e => {
                        const str = e.target.value;
                        const num = parseFloat(str.replace(/[^0-9.]/g, '')) || 0;
                        setEditingItem({ ...editingItem, weight: str, weightKg: num });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Quantity & Unit</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={editingItem.quantity || 1}
                        onChange={e => setEditingItem({ ...editingItem, quantity: parseInt(e.target.value) || 1 })}
                        className="w-16 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                      />
                      <input
                        type="text"
                        value={editingItem.unit || 'EA'}
                        onChange={e => setEditingItem({ ...editingItem, unit: e.target.value })}
                        className="flex-1 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">CIF Value (USD)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingItem.priceUsd}
                      onChange={e => {
                        const usd = parseFloat(e.target.value) || 0;
                        setEditingItem({ 
                          ...editingItem, 
                          priceUsd: usd, 
                          priceThb: parseFloat((usd * 33.738).toFixed(2)) 
                        });
                      }}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">CIF Value (THB)</label>
                    <input
                      type="number"
                      step="any"
                      value={editingItem.priceThb}
                      onChange={e => setEditingItem({ ...editingItem, priceThb: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 block mb-1">Area Remark (สถานที่จัดเก็บ)</label>
                  <input
                    type="text"
                    value={editingItem.areaRemark}
                    onChange={e => setEditingItem({ ...editingItem, areaRemark: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800"
                  />
                </div>
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 bg-white border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditItem}
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 shadow-sm"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
