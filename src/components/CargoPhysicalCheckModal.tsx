import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { InventoryAsset } from '../types/inventory';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc, deleteField } from 'firebase/firestore';
import { 
  ClipboardCheck, Camera, MapPin, Scale, Box, CheckCircle2, 
  AlertTriangle, ShieldCheck, Upload, X, Crosshair, ExternalLink,
  Warehouse, RefreshCw, Check, AlertOctagon, HelpCircle, UserCheck, Lock,
  FlaskConical, Droplets, ZoomIn
} from 'lucide-react';
import { getAssetPhotos, compressImageToDataUrl, MAX_INVENTORY_PHOTOS } from '../utils/imageHelpers';
import { PhotoZoomModal } from './PhotoZoomModal';

export interface WorkerOption {
  uid: string;
  name: string;
  email?: string;
  role?: string;
  company?: string;
}

interface TaskAssignmentRef {
  id: string;
  assignedTo?: string;
  company?: string;
  assetIds?: string[];
  status?: string;
}

interface CargoPhysicalCheckModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: InventoryAsset | null;
  workerName: string;
  workerUid: string;
  workerCompany?: string;
  currentUserRole?: string;
  workers?: WorkerOption[];
  tasks?: TaskAssignmentRef[];
  onSuccess?: () => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

const WAREHOUSE_AREAS = [
  'MM Logistics Free Zone Ranong (เขตปลอดอากร 6613)',
  'Ranong Port Berth 1 & 2 (ท่าเรือระนอง 6614)',
  'Warehouse 1 - General Cargo Storage',
  'Warehouse 2 - Climate Controlled Bay',
  'Yard A - Heavy Machinery Staging',
  'Yard B - Tubular & Iron Rack Staging',
  'Yard C - Container & Basket Park',
  'Hazardous & Chemical Storage Shed',
  'Bonded Transit Bay'
];

export const CargoPhysicalCheckModal: React.FC<CargoPhysicalCheckModalProps> = ({
  isOpen,
  onClose,
  item,
  workerName,
  workerUid,
  workerCompany = '',
  currentUserRole = 'supervisor',
  workers = [],
  tasks = [],
  onSuccess,
  showToast
}) => {
  const isSupervisorUser = ['supervisor', 'admin', 'hse-officer', 'supplier-admin'].includes(
    (currentUserRole || '').toLowerCase()
  );

  // Worker assignment for Physical Check
  const [assignedWorkerUid, setAssignedWorkerUid] = useState('');
  const [assignedWorkerName, setAssignedWorkerName] = useState('');
  const [isAssigningWorker, setIsAssigningWorker] = useState(false);

  // Physical measurements & up to 4 cargo photos
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [zoomPhotoIndex, setZoomPhotoIndex] = useState<number | null>(null);
  const [dimensions, setDimensions] = useState('');
  const [weight, setWeight] = useState('');
  const [warehouseLocation, setWarehouseLocation] = useState(WAREHOUSE_AREAS[0]);
  const [areaRemark, setAreaRemark] = useState('');
  
  // GPS
  const [latitude, setLatitude] = useState<number | undefined>(undefined);
  const [longitude, setLongitude] = useState<number | undefined>(undefined);
  const [isScanningGps, setIsScanningGps] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);

  // Cargoes Receiving Checklist (Verify Received Correct & No Damage)
  const [cargoCondition, setCargoCondition] = useState<'no-damage' | 'minor-scratches' | 'damaged'>('no-damage');
  const [isMarkingCorrect, setIsMarkingCorrect] = useState(true);
  const [isPackagingIntact, setIsPackagingIntact] = useState(true);
  const [isNoPhysicalDamage, setIsNoPhysicalDamage] = useState(true);
  const [isDimensionsVerified, setIsDimensionsVerified] = useState(true);
  const [isWeightVerified, setIsWeightVerified] = useState(true);
  const [checklistRemarks, setChecklistRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Tote Tank Chemical Inside Confirmation & Remaining Quantity
  const [chemicalInsideConfirmed, setChemicalInsideConfirmed] = useState(false);
  const [chemicalName, setChemicalName] = useState('');
  const [remainingChemicalAmount, setRemainingChemicalAmount] = useState('');
  const [remainingChemicalUnit, setRemainingChemicalUnit] = useState<'liters' | 'gals' | 'percentage'>('liters');

  const matchesExplicitAssignee = Boolean(
    (item?.physicalCheckAssignedTo && workerUid && item.physicalCheckAssignedTo.trim() === workerUid.trim()) ||
      (!item?.physicalCheckAssignedTo &&
        item?.physicalCheckAssignedName &&
        workerName &&
        item.physicalCheckAssignedName.trim().toLowerCase() === workerName.trim().toLowerCase())
  );
  const hasExplicitOtherAssignee =
    Boolean((item?.physicalCheckAssignedTo || '').trim() || (item?.physicalCheckAssignedName || '').trim()) &&
    !matchesExplicitAssignee;

  const isAssignedViaTask = Boolean(
    !hasExplicitOtherAssignee &&
      item?.id &&
      tasks.some(
        (t) =>
          t.status !== 'rejected' &&
          Array.isArray(t.assetIds) &&
          t.assetIds.includes(item.id) &&
          ((workerUid && t.assignedTo === workerUid) ||
            (!t.assignedTo && workerCompany && t.company === workerCompany))
      )
  );
  const isItemAssigned = Boolean(item?.physicalCheckAssignedTo || item?.physicalCheckAssignedName || isAssignedViaTask);
  const isAssignedToMe = !isItemAssigned
    ? false
    : !hasExplicitOtherAssignee && (matchesExplicitAssignee || isAssignedViaTask);
  const canEditCheck = isSupervisorUser || isAssignedToMe;

  // Load existing item details when modal opens
  useEffect(() => {
    if (isOpen && item) {
      setAssignedWorkerUid(item.physicalCheckAssignedTo || '');
      setAssignedWorkerName(item.physicalCheckAssignedName || '');
      setPhotoUrls(getAssetPhotos(item));
      setZoomPhotoIndex(null);
      setDimensions(item.dimensions || '');
      setWeight(item.weight || '');
      setWarehouseLocation(item.warehouseLocation || WAREHOUSE_AREAS[0]);
      setAreaRemark(item.areaRemark || '');
      setLatitude(item.latitude);
      setLongitude(item.longitude);

      if (item.cargoCondition) {
        setCargoCondition(item.cargoCondition);
      } else {
        setCargoCondition('no-damage');
      }

      if (item.cargoChecklist) {
        setIsMarkingCorrect(item.cargoChecklist.isMarkingCorrect ?? true);
        setIsPackagingIntact(item.cargoChecklist.isPackagingIntact ?? true);
        setIsNoPhysicalDamage(item.cargoChecklist.isNoPhysicalDamage ?? true);
        setIsDimensionsVerified(item.cargoChecklist.isDimensionsVerified ?? true);
        setIsWeightVerified(item.cargoChecklist.isWeightVerified ?? true);
        setChecklistRemarks(item.cargoChecklist.remarks || '');
      } else {
        setIsMarkingCorrect(true);
        setIsPackagingIntact(true);
        setIsNoPhysicalDamage(true);
        setIsDimensionsVerified(true);
        setIsWeightVerified(true);
        setChecklistRemarks('');
      }

      // Auto scan current GPS if not already set and user can edit
      if ((item.latitude === undefined || item.longitude === undefined) && canEditCheck) {
        handleScanGps();
      }

      const isToteTank = /(tote|tank|ibc)/i.test(`${item.name || ''} ${item.type || ''}`);
      setChemicalInsideConfirmed(
        Boolean(item.chemicalInsideConfirmed || (isToteTank && item.classification === 'chemical'))
      );
      setChemicalName(item.chemicalName || '');
      setRemainingChemicalAmount(
        item.remainingChemicalAmount !== undefined ? String(item.remainingChemicalAmount) : ''
      );
      setRemainingChemicalUnit(item.remainingChemicalUnit || 'liters');
    }
  }, [isOpen, item]);

  if (!isOpen || !item) return null;

  // Assign & Confirm worker for Physical Check (Only assigned worker can view & edit)
  const handleConfirmAssignWorker = async () => {
    if (!isSupervisorUser || !item) return;
    const trimmedName = assignedWorkerName.trim();
    if (!trimmedName) {
      showToast('Please select or enter a worker name to assign', 'error');
      return;
    }

    const matchedWorker = workers.find(
      w =>
        (assignedWorkerUid && w.uid === assignedWorkerUid) ||
        w.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );

    const wasAlreadyAssignedOrChecked = Boolean(
      item.physicalCheckAssignedName ||
      item.physicalCheckAssignedTo ||
      item.physicalCheckedAt ||
      item.cargoCondition
    );

    setIsAssigningWorker(true);
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, 'assets', item.id), {
        physicalCheckAssignedTo: matchedWorker?.uid || assignedWorkerUid || '',
        physicalCheckAssignedName: matchedWorker?.name || trimmedName,
        physicalCheckAssignedAt: now,
        physicalCheckAssignedBy: workerName || 'Supervisor',
        physicalCheckedAt: deleteField(),
        physicalCheckedBy: deleteField(),
        physicalCheckedByName: deleteField(),
        cargoCondition: deleteField(),
        cargoChecklist: deleteField(),
        lastScannedAt: deleteField(),
        scannedBy: deleteField(),
        scannedByName: deleteField()
      });
      setAssignedWorkerUid(matchedWorker?.uid || assignedWorkerUid || '');
      setAssignedWorkerName(matchedWorker?.name || trimmedName);
      setCargoCondition('no-damage');
      setChecklistRemarks('');
      showToast(
        wasAlreadyAssignedOrChecked
          ? `Reassigned to ${matchedWorker?.name || trimmedName} — status reset to Pending Checking for ${item.itemNumber || item.name}`
          : `Confirmed: Only ${matchedWorker?.name || trimmedName} can view & edit Physical Check for ${item.itemNumber || item.name}`,
        'success'
      );
      if (onSuccess) onSuccess();
    } catch (err: any) {
      showToast(`Failed to confirm worker assignment: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setIsAssigningWorker(false);
    }
  };

  const handleClearAssignment = async () => {
    if (!isSupervisorUser || !item) return;
    setIsAssigningWorker(true);
    try {
      await updateDoc(doc(db, 'assets', item.id), {
        physicalCheckAssignedTo: '',
        physicalCheckAssignedName: '',
        physicalCheckAssignedAt: '',
        physicalCheckAssignedBy: ''
      });
      setAssignedWorkerUid('');
      setAssignedWorkerName('');
      showToast('Worker assignment cleared', 'info');
      if (onSuccess) onSuccess();
    } catch (err: any) {
      showToast(`Failed to clear assignment: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setIsAssigningWorker(false);
    }
  };

  // Real GPS Scanner
  const handleScanGps = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser', 'error');
      return;
    }

    setIsScanningGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude);
        setLongitude(position.coords.longitude);
        setGpsAccuracy(Math.round(position.coords.accuracy));
        setIsScanningGps(false);
        showToast(`GPS Location scanned (Accurate within ${Math.round(position.coords.accuracy)}m)`, 'success');
      },
      (error) => {
        setIsScanningGps(false);
        // Fallback default coordinates (Ranong port area)
        setLatitude(9.9678);
        setLongitude(98.6358);
        showToast('Could not access live GPS, loaded Ranong Port default coordinates', 'info');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Photo Upload Handler (camera capture / multi-image upload, max 4 compressed photos per item)
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = MAX_INVENTORY_PHOTOS - photoUrls.length;
    if (remainingSlots <= 0) {
      showToast(`Maximum ${MAX_INVENTORY_PHOTOS} photos allowed per inventory item`, 'error');
      return;
    }

    const selectedFiles = files.slice(0, remainingSlots);
    setIsCompressingPhotos(true);
    try {
      const compressed = await Promise.all(selectedFiles.map((file) => compressImageToDataUrl(file)));
      const valid = compressed.filter(Boolean);
      setPhotoUrls((prev) => [...prev, ...valid].slice(0, MAX_INVENTORY_PHOTOS));
      if (files.length > remainingSlots) {
        showToast(
          `Added ${valid.length} photo(s). Maximum ${MAX_INVENTORY_PHOTOS} photos per item reached.`,
          'info'
        );
      } else {
        showToast(`Added ${valid.length} cargo photo(s)`, 'success');
      }
    } catch {
      showToast('Failed to process selected image(s)', 'error');
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  // Submit Physical Check & Cargo Inspection Checklist
  const handleSubmitCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !canEditCheck) {
      showToast(`Only assigned worker (${item?.physicalCheckAssignedName || 'Unassigned'}) can edit this Physical Check`, 'error');
      return;
    }

    const isToteTank = /(tote|tank|ibc)/i.test(`${item.name || ''} ${item.type || ''}`);
    const requiresChemicalDetails = Boolean(chemicalInsideConfirmed);
    const parsedRemaining = remainingChemicalAmount.trim() === '' ? NaN : Number(remainingChemicalAmount);

    if (requiresChemicalDetails) {
      if (!chemicalName.trim()) {
        showToast('Please enter the Chemical Name inside the tote tank', 'error');
        return;
      }
      if (isNaN(parsedRemaining) || parsedRemaining < 0) {
        showToast('Please enter a valid remaining chemical amount (0 or greater)', 'error');
        return;
      }
      if (remainingChemicalUnit === 'percentage' && parsedRemaining > 100) {
        showToast('Remaining percentage cannot exceed 100%', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const now = new Date().toISOString();
      const updatedAreaRemark = areaRemark.trim() || `${warehouseLocation}`;

      const payload: Record<string, any> = {
        dimensions: dimensions.trim() || 'N/A',
        weight: weight.trim() || 'N/A',
        warehouseLocation: warehouseLocation.trim(),
        areaRemark: updatedAreaRemark,
        lastScannedAt: now,
        scannedBy: workerUid,
        scannedByName: workerName,
        physicalCheckedAt: now,
        physicalCheckedBy: workerUid,
        physicalCheckedByName: workerName,
        cargoCondition: cargoCondition,
        cargoChecklist: {
          isMarkingCorrect,
          isPackagingIntact,
          isNoPhysicalDamage,
          isDimensionsVerified,
          isWeightVerified,
          remarks: checklistRemarks.trim()
        },
        // If damaged, flag status as customs-hold or maintenance; otherwise keep available/in-use
        status: cargoCondition === 'damaged' ? 'customs-hold' : (item.status === 'customs-hold' ? 'available' : item.status)
      };

      if (requiresChemicalDetails) {
        payload.chemicalInsideConfirmed = true;
        payload.chemicalName = chemicalName.trim();
        payload.remainingChemicalAmount = parsedRemaining;
        payload.remainingChemicalUnit = remainingChemicalUnit;
        if (isToteTank || item.classification === 'chemical') {
          payload.classification = 'chemical';
          payload.chemicalForm = item.chemicalForm || 'liquid_chemical';
          payload.dangerousGoodsType = item.dangerousGoodsType || 'non_dangerous_goods';
        }
      } else if (isToteTank || item.chemicalInsideConfirmed) {
        payload.chemicalInsideConfirmed = false;
        payload.chemicalName = deleteField();
        payload.remainingChemicalAmount = deleteField();
        payload.remainingChemicalUnit = deleteField();
      }

      if (isSupervisorUser && assignedWorkerName.trim()) {
        const matched = workers.find(
          w =>
            (assignedWorkerUid && w.uid === assignedWorkerUid) ||
            w.name.trim().toLowerCase() === assignedWorkerName.trim().toLowerCase()
        );
        payload.physicalCheckAssignedTo = matched?.uid || assignedWorkerUid || '';
        payload.physicalCheckAssignedName = matched?.name || assignedWorkerName.trim();
        payload.physicalCheckAssignedAt = item.physicalCheckAssignedAt || now;
        payload.physicalCheckAssignedBy = item.physicalCheckAssignedBy || workerName || 'Supervisor';
      }

      const cleanPhotos = photoUrls.map((p) => p.trim()).filter(Boolean).slice(0, MAX_INVENTORY_PHOTOS);
      payload.photoUrls = cleanPhotos;
      payload.photoUrl = cleanPhotos[0] || '';

      if (latitude !== undefined && !isNaN(Number(latitude))) {
        payload.latitude = Number(latitude);
      }

      if (longitude !== undefined && !isNaN(Number(longitude))) {
        payload.longitude = Number(longitude);
      }

      if (!item.physicalCheckTaskId) {
        const matchingTask = tasks.find(
          (t) =>
            t.status !== 'rejected' &&
            Array.isArray(t.assetIds) &&
            t.assetIds.includes(item.id) &&
            ((workerUid && t.assignedTo === workerUid) ||
              (!t.assignedTo && workerCompany && t.company === workerCompany))
        );
        if (matchingTask?.id) {
          payload.physicalCheckTaskId = matchingTask.id;
        }
      }

      if (latitude !== undefined && longitude !== undefined && !isNaN(Number(latitude)) && !isNaN(Number(longitude))) {
        payload.lastScannedLocation = { lat: Number(latitude), lng: Number(longitude) };
      }

      await updateDoc(doc(db, 'assets', item.id), payload);

      showToast(`Physical check & cargo inspection logged for ${item.itemNumber || item.name}`, 'success');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      showToast(`Failed to save inspection records: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4000] flex items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col border-0 sm:border sm:border-slate-200 animate-in fade-in zoom-in-95">
        
        {/* Modal Header */}
        <div className="px-4 py-3.5 sm:p-6 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-cyan-400 shadow-inner shrink-0">
              <ClipboardCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-white leading-tight">
                  Worker Physical Check &amp; Cargo Checklist
                </h3>
                <span className="text-[9px] font-mono font-bold bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded border border-cyan-400/30 shrink-0">
                  {item.itemNumber || item.id}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-300 font-medium mt-0.5 line-clamp-2">
                Verify physical dimensions, weight, capture photo, scan GPS &amp; verify zero damage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-slate-200 hover:text-white transition-colors shrink-0 cursor-pointer"
            aria-label="Close physical check modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmitCheck} className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-6 space-y-5 sm:space-y-6">
          
          {/* Target Item Reference Banner */}
          <div className="p-3 sm:p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex items-start sm:items-center justify-between gap-2.5 flex-wrap">
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">Item Details</span>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-snug break-words">{item.name}</h4>
              <span className="text-[11px] sm:text-xs text-slate-500 font-mono break-all block mt-0.5">
                HS: {item.hsCode || 'N/A'} | Declaration: {item.customsDeclarationNumber || item.importCustomsNumber || 'N/A'}
              </span>
            </div>
            <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-xl shrink-0 ${
              item.classification === 'chemical'
                ? 'bg-purple-100 text-purple-800'
                : item.classification === 'ms_spare_part'
                ? 'bg-emerald-100 text-emerald-800'
                : 'bg-indigo-100 text-indigo-800'
            }`}>
              {item.classification === 'chemical' ? 'Chemical' : item.classification === 'ms_spare_part' ? 'M&S Part' : 'Capital Asset'}
            </span>
          </div>

          {/* Assigned Worker Access Control & Confirmation Section */}
          <div className="p-4 bg-indigo-50/80 border-2 border-indigo-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-indigo-700" />
                <span className="text-xs font-black uppercase tracking-wider text-indigo-950">
                  Assigned Worker for Physical Check
                </span>
              </div>
              {item.physicalCheckAssignedName ? (
                <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Confirmed: {item.physicalCheckAssignedName} (Only View & Edit)
                </span>
              ) : (
                <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 border border-amber-300">
                  Unassigned — Assign Worker to Enable Worker Edit
                </span>
              )}
            </div>

            {isSupervisorUser ? (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
                <select
                  value={assignedWorkerUid}
                  onChange={(e) => {
                    const uid = e.target.value;
                    setAssignedWorkerUid(uid);
                    const found = workers.find(w => w.uid === uid);
                    if (found) setAssignedWorkerName(found.name);
                  }}
                  className="w-full min-w-0 px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none sm:flex-1"
                >
                  <option value="">-- Select Registered Worker --</option>
                  {workers.map(w => (
                    <option key={w.uid} value={w.uid}>
                      {w.name} ({w.role || 'worker'}{w.company ? ` • ${w.company}` : ''})
                    </option>
                  ))}
                </select>

                <input
                  type="text"
                  list="physical-check-worker-names"
                  placeholder="Or type worker name..."
                  value={assignedWorkerName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAssignedWorkerName(val);
                    const found = workers.find(w => w.name.toLowerCase() === val.trim().toLowerCase());
                    setAssignedWorkerUid(found ? found.uid : '');
                  }}
                  className="w-full min-w-0 px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800 outline-none sm:flex-1"
                />
                <datalist id="physical-check-worker-names">
                  {workers.map(w => (
                    <option key={w.uid} value={w.name} />
                  ))}
                </datalist>

                <button
                  type="button"
                  onClick={handleConfirmAssignWorker}
                  disabled={isAssigningWorker || !assignedWorkerName.trim()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isAssigningWorker ? 'Confirming...' : 'Confirm Assign'}</span>
                </button>

                {item.physicalCheckAssignedName && (
                  <button
                    type="button"
                    onClick={handleClearAssignment}
                    disabled={isAssigningWorker}
                    className="px-2.5 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                    title="Clear worker assignment"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : !canEditCheck ? (
              <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  View & Edit Restricted: Only the confirmed assigned worker (<strong>{item.physicalCheckAssignedName || 'Supervisor Assignment Required'}</strong>) can view and submit this Physical Check.
                </span>
              </div>
            ) : null}
          </div>

          {!canEditCheck ? (
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          ) : (
            <>

          {/* Section 1: Photos of Item (Max 4 Pictures - Tap to Zoom & Move) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>1. Cargo Photos (Max {MAX_INVENTORY_PHOTOS} Pictures)</span>
              </label>
              <span
                className={`text-[11px] font-black px-2.5 py-0.5 rounded-full border ${
                  photoUrls.length >= MAX_INVENTORY_PHOTOS
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                }`}
              >
                {photoUrls.length} / {MAX_INVENTORY_PHOTOS} Photos
              </span>
            </div>

            {photoUrls.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {photoUrls.map((src, idx) => (
                  <div
                    key={idx}
                    className="relative aspect-square rounded-2xl bg-slate-100 border-2 border-slate-200 overflow-hidden group shadow-xs"
                  >
                    <img
                      src={src}
                      alt={`Cargo inspection ${idx + 1}`}
                      onClick={() => setZoomPhotoIndex(idx)}
                      className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform"
                    />
                    <button
                      type="button"
                      onClick={() => setZoomPhotoIndex(idx)}
                      className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 bg-slate-900/75 text-white rounded-md text-[10px] font-black flex items-center gap-1 cursor-pointer"
                      title="Zoom In / Out & Move"
                    >
                      <ZoomIn className="w-3 h-3 text-cyan-300" />
                      <span>#{idx + 1}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoUrls((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 p-1 bg-rose-600/90 hover:bg-rose-700 text-white rounded-full shadow-md cursor-pointer"
                      title="Remove photo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-5 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 text-center text-slate-400">
                <Camera className="w-8 h-8 mx-auto mb-1" />
                <p className="text-xs font-bold">No cargo photos yet — snap or upload up to {MAX_INVENTORY_PHOTOS} pictures</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {photoUrls.length < MAX_INVENTORY_PHOTOS ? (
                <>
                  <label className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition-all active:scale-95">
                    <Camera className="w-3.5 h-3.5" />
                    <span>{isCompressingPhotos ? 'Processing...' : 'Take Camera Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoUpload}
                      disabled={isCompressingPhotos}
                      className="hidden"
                    />
                  </label>
                  <label className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all active:scale-95">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose From Gallery ({MAX_INVENTORY_PHOTOS - photoUrls.length} left)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handlePhotoUpload}
                      disabled={isCompressingPhotos}
                      className="hidden"
                    />
                  </label>
                </>
              ) : (
                <span className="text-xs font-bold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Max {MAX_INVENTORY_PHOTOS}/{MAX_INVENTORY_PHOTOS} photos attached (remove one to replace)
                </span>
              )}
            </div>
          </div>

          {/* Section 2: Measured Dimensions & Measured Weight */}
          <div className="space-y-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Scale className="w-4 h-4 text-indigo-600" /> 2. Measured Specifications (Physical Check)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1 flex items-center gap-1">
                  <Box className="w-3.5 h-3.5 text-slate-500" /> Measured Dimensions (L x W x H)
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 10ft x 8ft x 4.5ft or 3.05 x 2.44 x 1.37 m"
                  value={dimensions}
                  onChange={(e) => setDimensions(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1 flex items-center gap-1">
                  <Scale className="w-3.5 h-3.5 text-indigo-500" /> Measured Physical Weight
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2,690 kg or 550 kg"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-mono font-black text-indigo-900 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Section 2B: Tote Tank Chemical Inside Confirmation & Remaining Quantity */}
          {(/(tote|tank|ibc)/i.test(`${item.name || ''} ${item.type || ''}`) ||
            item.classification === 'chemical' ||
            item.chemicalInsideConfirmed) && (
            <div className="p-4 bg-purple-50/80 border-2 border-purple-200 rounded-2xl space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-purple-700" />
                  <span className="text-xs font-black uppercase tracking-wider text-purple-950">
                    Tote Tank — Chemical Inside Verification
                  </span>
                </div>
                <label className="flex items-center gap-2 px-3 py-1.5 bg-white border border-purple-300 rounded-xl cursor-pointer shadow-2xs">
                  <input
                    type="checkbox"
                    checked={chemicalInsideConfirmed}
                    onChange={(e) => setChemicalInsideConfirmed(e.target.checked)}
                    className="accent-purple-600 w-4 h-4"
                  />
                  <span className="text-xs font-black text-purple-900">Confirm Chemical Inside</span>
                </label>
              </div>

              {chemicalInsideConfirmed ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                  <div className="sm:col-span-6">
                    <label className="block text-[10px] font-black uppercase text-purple-900 tracking-wider mb-1">
                      Chemical Name (ชื่อสารเคมีภายในแทงก์) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Corrosion Inhibitor, HCl, Methanol..."
                      value={chemicalName}
                      onChange={(e) => setChemicalName(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-black uppercase text-purple-900 tracking-wider mb-1">
                      Remaining Amount *
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={remainingChemicalUnit === 'percentage' ? 100 : undefined}
                      required
                      placeholder={remainingChemicalUnit === 'percentage' ? '0 - 100' : 'e.g. 500'}
                      value={remainingChemicalAmount}
                      onChange={(e) => setRemainingChemicalAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-purple-300 rounded-xl text-xs font-mono font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-black uppercase text-purple-900 tracking-wider mb-1">
                      Unit (หน่วย) *
                    </label>
                    <select
                      value={remainingChemicalUnit}
                      onChange={(e) => setRemainingChemicalUnit(e.target.value as 'liters' | 'gals' | 'percentage')}
                      className="w-full px-2.5 py-2 bg-white border border-purple-300 rounded-xl text-xs font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                    >
                      <option value="liters">Liters (L)</option>
                      <option value="gals">Gallons (gals)</option>
                      <option value="percentage">Percentage (%)</option>
                    </select>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] font-bold text-purple-800/80">
                  Check &quot;Confirm Chemical Inside&quot; if this tote tank contains chemical to record Chemical Name and Remaining Amount (Liters / Gals / %).
                </p>
              )}
            </div>
          )}

          {/* Section 3: GPS Scan & Warehouse Storage Area */}
          <div className="space-y-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-amber-600" /> 3. Scan GPS & Warehouse Storage Area
            </label>
            
            <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl space-y-3.5">
              {/* Warehouse Selection */}
              <div>
                <label className="block text-[10px] font-black uppercase text-amber-900 tracking-wider mb-1 flex items-center gap-1.5">
                  <Warehouse className="w-3.5 h-3.5 text-amber-600" /> Warehouse / Staging Facility
                </label>
                <input
                  type="text"
                  list="warehouse-facility-list"
                  placeholder="Select or type warehouse..."
                  value={warehouseLocation}
                  onChange={(e) => setWarehouseLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-bold text-amber-950 outline-none focus:ring-2 focus:ring-amber-500"
                />
                <datalist id="warehouse-facility-list">
                  {WAREHOUSE_AREAS.map((wh) => (
                    <option key={wh} value={wh} />
                  ))}
                </datalist>
              </div>

              {/* Area Remark / Specific Bay / Rack */}
              <div>
                <label className="block text-[10px] font-black uppercase text-amber-900 tracking-wider mb-1">
                  Specific Storage Area / Bay / Rack / Staging Remarks
                </label>
                <input
                  type="text"
                  placeholder="e.g. Bay 4 - Heavy Lifting Pad, Row C Rack 2, Zone B"
                  value={areaRemark}
                  onChange={(e) => setAreaRemark(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-amber-300 rounded-xl text-xs font-medium text-amber-950 outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Live GPS Scan Button & Display */}
              <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={handleScanGps}
                  disabled={isScanningGps}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-xs transition-all active:scale-95 cursor-pointer"
                >
                  <Crosshair className={`w-3.5 h-3.5 ${isScanningGps ? 'animate-spin' : ''}`} />
                  <span>{isScanningGps ? 'Scanning GPS...' : 'Scan Current GPS Location'}</span>
                </button>

                {(latitude !== undefined && longitude !== undefined) ? (
                  <div className="flex items-center gap-2 font-mono text-amber-950 font-bold">
                    <span>GPS: {latitude.toFixed(5)}, {longitude.toFixed(5)}</span>
                    {gpsAccuracy && <span className="text-[10px] text-amber-700">(±{gpsAccuracy}m)</span>}
                    <a
                      href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-amber-900 underline font-black flex items-center gap-0.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ) : (
                  <span className="text-xs text-amber-700 font-medium">GPS location not recorded</span>
                )}
              </div>
            </div>
          </div>

          {/* Section 4: Cargoes Checklist - Receiving Verification & Damage Check */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between flex-wrap gap-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>4. Cargoes Checklist (Verification &amp; Damage)</span>
              </label>
              <span className="text-[10px] font-bold text-slate-500">Ensure received correct with no damage</span>
            </div>

            {/* Damage Condition Radio Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label
                className={`p-3 rounded-2xl border-2 cursor-pointer transition-all flex items-center gap-2.5 ${
                  cargoCondition === 'no-damage'
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-950 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="cargoCondition"
                  checked={cargoCondition === 'no-damage'}
                  onChange={() => {
                    setCargoCondition('no-damage');
                    setIsNoPhysicalDamage(true);
                  }}
                  className="accent-emerald-600"
                />
                <div>
                  <span className="text-xs font-black block">✅ No Damage</span>
                  <span className="text-[10px] text-emerald-700 font-medium block">Good condition & accepted</span>
                </div>
              </label>

              <label
                className={`p-3 rounded-2xl border-2 cursor-pointer transition-all flex items-center gap-2.5 ${
                  cargoCondition === 'minor-scratches'
                    ? 'bg-amber-50 border-amber-500 text-amber-950 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="cargoCondition"
                  checked={cargoCondition === 'minor-scratches'}
                  onChange={() => setCargoCondition('minor-scratches')}
                  className="accent-amber-600"
                />
                <div>
                  <span className="text-xs font-black block">⚠️ Minor Scratches</span>
                  <span className="text-[10px] text-amber-700 font-medium block">Superficial / non-critical</span>
                </div>
              </label>

              <label
                className={`p-3 rounded-2xl border-2 cursor-pointer transition-all flex items-center gap-2.5 ${
                  cargoCondition === 'damaged'
                    ? 'bg-rose-50 border-rose-500 text-rose-950 shadow-xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="cargoCondition"
                  checked={cargoCondition === 'damaged'}
                  onChange={() => {
                    setCargoCondition('damaged');
                    setIsNoPhysicalDamage(false);
                  }}
                  className="accent-rose-600"
                />
                <div>
                  <span className="text-xs font-black block">❌ Damaged Cargo</span>
                  <span className="text-[10px] text-rose-700 font-medium block">Dents/structural issue</span>
                </div>
              </label>
            </div>

            {/* Checklist Items */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2.5 text-xs">
              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={isMarkingCorrect}
                  onChange={(e) => setIsMarkingCorrect(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                />
                <span>Item markings, tags & serial numbers match customs clearance / manifest</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={isPackagingIntact}
                  onChange={(e) => setIsPackagingIntact(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                />
                <span>External packaging, seals, covers, and containers intact</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={isNoPhysicalDamage}
                  onChange={(e) => {
                    setIsNoPhysicalDamage(e.target.checked);
                    if (!e.target.checked) setCargoCondition('damaged');
                  }}
                  className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                />
                <span>Received correct item with NO physical damage, dents, cracks or leakage</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={isDimensionsVerified}
                  onChange={(e) => setIsDimensionsVerified(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                />
                <span>Physically measured dimensions verified against manifest specifications</span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={isWeightVerified}
                  onChange={(e) => setIsWeightVerified(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                />
                <span>Physically measured weight verified on scale / weighbridge</span>
              </label>

              {/* Checklist Remarks */}
              <div className="pt-2 border-t border-slate-200">
                <input
                  type="text"
                  placeholder="Additional receiving inspection notes or damage remarks..."
                  value={checklistRemarks}
                  onChange={(e) => setChecklistRemarks(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          </div>

          {/* Inspector Signature Record */}
          <div className="p-3 bg-slate-100 rounded-xl text-[11px] text-slate-600 font-medium flex items-center justify-between flex-wrap gap-2">
            <span>Inspector: <strong className="text-slate-900">{workerName || 'Worker'}</strong> ({workerUid ? 'Verified' : 'Manual'})</span>
            <span>Date: <strong>{new Date().toLocaleDateString()}</strong></span>
          </div>

          {/* Modal Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-3 pb-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-5 py-3 sm:py-2.5 bg-slate-100 sm:bg-transparent rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full sm:w-auto px-6 py-3 sm:py-2.5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[3] shrink-0" />
              <span>{isSubmitting ? 'Saving Inspection...' : 'Confirm Physical Check & Save Checklist'}</span>
            </button>
          </div>
          </>
          )}
        </form>
      </div>

      {zoomPhotoIndex !== null && (
        <PhotoZoomModal
          photos={photoUrls}
          initialIndex={zoomPhotoIndex}
          title={`${item.itemNumber || item.name} — Inspection Photos`}
          onClose={() => setZoomPhotoIndex(null)}
        />
      )}
    </div>,
    document.body
  );
};
