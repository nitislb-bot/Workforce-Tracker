import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { InventoryAsset, CustomsDocumentRecord, WarehouseMap } from '../types/inventory';
import { BarcodeQrLabel } from './BarcodeQrLabel';
import { ImportCustomsClearanceModal } from './ImportCustomsClearanceModal';
import { ExportCustomsModal } from './ExportCustomsModal';
import { CargoPhysicalCheckModal, WorkerOption } from './CargoPhysicalCheckModal';
import { WarehouseMapManager } from './WarehouseMapManager';
import { 
  Package, Plus, Search, Filter, QrCode, MapPin, Scale, Box,
  FileText, Camera, Upload, Trash2, Edit3, CheckCircle2, AlertTriangle,
  ExternalLink, Crosshair, ArrowUpDown, Eye, ShieldAlert, X, RefreshCw,
  FileSpreadsheet, Send, Layers, CheckSquare, Square, Globe, Ship, Scissors,
  ClipboardCheck, ShieldCheck, Warehouse, CheckCheck, FileCheck, UserCheck, Lock, Check,
  User, ChevronDown, ChevronRight, Clock, FlaskConical, Droplets, Download, History, Loader2,
  ZoomIn, MessageSquare, RotateCcw, Map as MapIcon
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, loadLocalCache, saveLocalCache } from '../firebase';
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, deleteField, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import {
  resolveCustomsPdfUrl,
  downloadCustomsPdfEvidence,
  persistCustomsPdfDocument,
  getPresetCustomsPdfInfo,
  listCustomsPdfDocuments,
  normalizeDeclarationKey
} from '../utils/customsDocuments';
import { getAssetPhotos, compressImageToDataUrl, MAX_INVENTORY_PHOTOS, downloadAssetPhoto } from '../utils/imageHelpers';
import { PhotoZoomModal, MobileZoomPanWrapper } from './PhotoZoomModal';

export interface AssignedTaskRef {
  id: string;
  title: string;
  status: 'pending' | 'in-progress' | 'completed' | 'verified' | 'rejected' | string;
  assignedTo?: string;
  assignedBy?: string;
  assignedByName?: string;
  assignedByRole?: string;
  company?: string;
  assetIds?: string[];
  date?: string;
  createdAt?: string;
  completedAt?: string;
  steps?: Array<{ status?: string }>;
  workerSafetyVerification?: {
    verifiedItems?: string[];
    acknowledgedEquipment?: string[];
    verifiedAt?: string;
    verifiedBy?: string;
    isFullyVerified?: boolean;
  };
}

interface InventoryChatMessage {
  id: string;
  userId: string;
  userName: string;
  type: string;
  description: string;
  status: string;
  taskId?: string;
  taskTitle?: string;
  assetId?: string;
  assetName?: string;
  targetUserId?: string;
  targetUserName?: string;
  supervisorReply?: string;
  repliedByName?: string;
  repliedAt?: string;
  createdAt: string;
  company?: string;
}

interface InventoryManagerProps {
  items: InventoryAsset[];
  workers?: WorkerOption[];
  tasks?: AssignedTaskRef[];
  currentUser?: { uid: string; name: string; email?: string; role?: string; company?: string };
  initialSearchTerm?: string;
  onSelectItem?: (item: InventoryAsset) => void;
  isSelectionMode?: boolean;
  selectedItemIds?: string[];
  onToggleSelectItem?: (itemId: string) => void;
  showToast?: (msg: string, type: 'success' | 'error' | 'info') => void;
}

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  items,
  workers = [],
  tasks = [],
  currentUser,
  initialSearchTerm = '',
  onSelectItem,
  isSelectionMode = false,
  selectedItemIds = [],
  onToggleSelectItem,
  showToast = (msg) => console.log(msg)
}) => {
  const [searchTerm, setSearchTerm] = useState(initialSearchTerm);

  useEffect(() => {
    if (initialSearchTerm !== undefined) {
      setSearchTerm(initialSearchTerm);
    }
  }, [initialSearchTerm]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [classificationFilter, setClassificationFilter] = useState<'all' | 'on_hand' | 'asset' | 'ms_spare_part' | 'chemical' | 'assigned_worker' | 'drawback' | 'exported'>('all');
  const [drawbackStageFilter, setDrawbackStageFilter] = useState<'all' | 'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand' | 'expiring_soon' | 'expired'>('all');
  const [chemicalFormFilter, setChemicalFormFilter] = useState<'all' | 'dry_chemical' | 'liquid_chemical'>('all');
  const [chemicalDgFilter, setChemicalDgFilter] = useState<'all' | 'dangerous_goods' | 'non_dangerous_goods'>('all');
  const [assignedStatusFilter, setAssignedStatusFilter] = useState<'all' | 'acknowledge' | 'in-progress' | 'completed'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table' | 'map'>('grid');
  const [warehouseMaps, setWarehouseMaps] = useState<WarehouseMap[]>(() => loadLocalCache<WarehouseMap[]>('sdx_cache_warehouseMaps') || []);
  const [mapFocusWarehouseId, setMapFocusWarehouseId] = useState<string | null>(null);
  const [mapFocusZoneId, setMapFocusZoneId] = useState<string | null>(null);
  const [mapPreselectItemIds, setMapPreselectItemIds] = useState<string[]>([]);

  // Modal States
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [isImportCustomsModalOpen, setIsImportCustomsModalOpen] = useState(false);
  const [isExportCustomsModalOpen, setIsExportCustomsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryAsset | null>(null);
  const [selectedQrItem, setSelectedQrItem] = useState<InventoryAsset | null>(null);
  const [selectedCheckItem, setSelectedCheckItem] = useState<InventoryAsset | null>(null);
  const [photoViewer, setPhotoViewer] = useState<{
    photos: string[];
    index: number;
    title: string;
  } | null>(null);
  const [uploadingCardPhotoId, setUploadingCardPhotoId] = useState<string | null>(null);
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [evidencePdfModal, setEvidencePdfModal] = useState<{
    title: string;
    fileName: string;
    url: string;
    isObjectUrl: boolean;
  } | null>(null);
  const [isLoadingEvidencePdf, setIsLoadingEvidencePdf] = useState<string | null>(null);
  const [isInventoryHistoryModalOpen, setIsInventoryHistoryModalOpen] = useState(false);
  const [historyDocs, setHistoryDocs] = useState<Array<CustomsDocumentRecord & { id: string }>>([]);
  const [isLoadingHistoryDocs, setIsLoadingHistoryDocs] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyTabFilter, setHistoryTabFilter] = useState<'all' | 'import' | 'export' | 'drawback'>('all');
  const [drawbackModalState, setDrawbackModalState] = useState<{
    targetItems: InventoryAsset[];
    modeLabel: string;
  } | null>(null);
  const [dbStage, setDbStage] = useState<'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand' | 'expired'>('tax_paid_privilege');
  const [dbTaxPaidImportNo, setDbTaxPaidImportNo] = useState('');
  const [dbTaxPaidDate, setDbTaxPaidDate] = useState(new Date().toISOString().split('T')[0]);
  const [dbExpiryDate, setDbExpiryDate] = useState('');
  const [dbTaxAmountThb, setDbTaxAmountThb] = useState('');
  const [dbExportNo, setDbExportNo] = useState('');
  const [dbExportDate, setDbExportDate] = useState('');
  const [dbReturnImportNo, setDbReturnImportNo] = useState('');
  const [dbReturnDate, setDbReturnDate] = useState('');
  const [dbNotes, setDbNotes] = useState('');
  const [isSavingDrawback, setIsSavingDrawback] = useState(false);
  const [replyTargetModal, setReplyTargetModal] = useState<{
    item: InventoryAsset;
    assignerUid: string;
    assignerName: string;
    assignerRoleLabel: string;
    workerUid: string;
    workerName: string;
    taskId: string;
    taskTitle: string;
  } | null>(null);
  const [replyDraftText, setReplyDraftText] = useState('');
  const [isSendingAssignerReply, setIsSendingAssignerReply] = useState(false);
  const [chatMessages, setChatMessages] = useState<InventoryChatMessage[]>([]);
  const [inlineChatDrafts, setInlineChatDrafts] = useState<Record<string, string>>({});
  const [sendingInlineChatId, setSendingInlineChatId] = useState<string | null>(null);
  const [collapsedChatIds, setCollapsedChatIds] = useState<Record<string, boolean>>({});

  // Form Fields
  const [itemNumber, setItemNumber] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState('Equipment');
  const [classification, setClassification] = useState<'asset' | 'ms_spare_part' | 'chemical'>('asset');
  const [chemicalForm, setChemicalForm] = useState<'dry_chemical' | 'liquid_chemical'>('liquid_chemical');
  const [dangerousGoodsType, setDangerousGoodsType] = useState<'dangerous_goods' | 'non_dangerous_goods'>('non_dangerous_goods');
  const [chemicalInsideConfirmed, setChemicalInsideConfirmed] = useState<boolean>(false);
  const [chemicalName, setChemicalName] = useState('');
  const [remainingChemicalAmount, setRemainingChemicalAmount] = useState('');
  const [remainingChemicalUnit, setRemainingChemicalUnit] = useState<'liters' | 'gals' | 'percentage'>('liters');
  const [dimensions, setDimensions] = useState('');
  const [weight, setWeight] = useState('');
  const [hsCode, setHsCode] = useState('');
  const [importCustomsNumber, setImportCustomsNumber] = useState('');
  const [exportCustomsNumber, setExportCustomsNumber] = useState('');
  const [customsDeclarationNumber, setCustomsDeclarationNumber] = useState('');
  const [shipmentOwner, setShipmentOwner] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [vesselName, setVesselName] = useState('');
  const [originCountry, setOriginCountry] = useState('MY');
  const [cifPriceUsd, setCifPriceUsd] = useState('');
  const [cifPriceThb, setCifPriceThb] = useState('');
  const [exportDestination, setExportDestination] = useState('');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [areaRemark, setAreaRemark] = useState('');
  const [selectedWarehouseIdForm, setSelectedWarehouseIdForm] = useState('');
  const [selectedWarehouseZoneIdForm, setSelectedWarehouseZoneIdForm] = useState('');
  const [rowCodeForm, setRowCodeForm] = useState('');
  const [shelfLevelForm, setShelfLevelForm] = useState('');
  const [binCodeForm, setBinCodeForm] = useState('');
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [status, setStatus] = useState<InventoryAsset['status']>('available');
  const [drawbackStage, setDrawbackStage] = useState<'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand' | 'expired'>('tax_paid_privilege');
  const [drawbackTaxPaidImportNo, setDrawbackTaxPaidImportNo] = useState('');
  const [drawbackTaxPaidDate, setDrawbackTaxPaidDate] = useState('');
  const [drawbackPrivilegeExpiryDate, setDrawbackPrivilegeExpiryDate] = useState('');
  const [drawbackTaxAmountThb, setDrawbackTaxAmountThb] = useState('');
  const [drawbackExportNo, setDrawbackExportNo] = useState('');
  const [drawbackExportDate, setDrawbackExportDate] = useState('');
  const [drawbackReturnImportNo, setDrawbackReturnImportNo] = useState('');
  const [drawbackReturnDate, setDrawbackReturnDate] = useState('');
  const [drawbackNotes, setDrawbackNotes] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('units');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isBulkActionLoading, setIsBulkActionLoading] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant?: 'danger' | 'warning';
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  // Worker Physical Check Assignment States
  const [inlineAssignTargetId, setInlineAssignTargetId] = useState<string | null>(null);
  const [inlineWorkerUid, setInlineWorkerUid] = useState('');
  const [inlineWorkerName, setInlineWorkerName] = useState('');
  const [batchWorkerUid, setBatchWorkerUid] = useState('');
  const [batchWorkerName, setBatchWorkerName] = useState('');

  // Declaration Grouping & Shipment Owner States
  const [groupByDeclaration, setGroupByDeclaration] = useState<boolean>(true);
  const [selectedDeclarationFilter, setSelectedDeclarationFilter] = useState<string>('all');
  const [collapsedDeclarations, setCollapsedDeclarations] = useState<Record<string, boolean>>({});
  const [editingGroupOwnerKey, setEditingGroupOwnerKey] = useState<string | null>(null);
  const [editingGroupOwnerValue, setEditingGroupOwnerValue] = useState('');

  // Inline Tote Tank Chemical Inside Editor States
  const [editingChemicalDetailsId, setEditingChemicalDetailsId] = useState<string | null>(null);
  const [inlineChemicalName, setInlineChemicalName] = useState('');
  const [inlineRemainingAmount, setInlineRemainingAmount] = useState('');
  const [inlineRemainingUnit, setInlineRemainingUnit] = useState<'liters' | 'gals' | 'percentage'>('liters');
  const [isSavingChemicalDetails, setIsSavingChemicalDetails] = useState(false);

  const isToteTankItem = (itemName?: string, itemType?: string) =>
    /(tote|tank|ibc)/i.test(`${itemName || ''} ${itemType || ''}`);

  const formatChemicalUnitLabel = (chemUnit?: 'liters' | 'gals' | 'percentage') => {
    if (chemUnit === 'gals') return 'Gals';
    if (chemUnit === 'percentage') return '%';
    return 'Liters';
  };

  const addTwelveMonthsDate = (isoDate?: string): string => {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate.trim())) return '';
    const [y, m, d] = isoDate.trim().split('-').map(Number);
    const dt = new Date(Date.UTC(y + 1, m - 1, d));
    return dt.toISOString().split('T')[0];
  };

  const isDrawbackItem = (item: InventoryAsset) =>
    item.status === 'drawback' || Boolean(item.drawbackStage || item.drawbackTaxPaidImportNo);

  const getDrawbackMeta = (item: InventoryAsset) => {
    const startRef = item.drawbackTaxPaidDate || item.drawbackExportDate || '';
    const expiryDate = item.drawbackPrivilegeExpiryDate || addTwelveMonthsDate(startRef);
    let daysLeft: number | null = null;
    if (expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      const todayIso = new Date().toISOString().split('T')[0];
      const diffMs = new Date(`${expiryDate}T00:00:00Z`).getTime() - new Date(`${todayIso}T00:00:00Z`).getTime();
      daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    }
    const baseStage = item.drawbackStage || (item.drawbackReturnImportNo ? 'returned_to_thailand' : item.drawbackExportNo || item.isExported ? 'exported_on_privilege' : 'tax_paid_privilege');
    const isExpired = baseStage === 'expired' || (daysLeft !== null && daysLeft < 0 && baseStage !== 'returned_to_thailand');
    const isExpiringSoon = !isExpired && daysLeft !== null && daysLeft <= 30 && baseStage !== 'returned_to_thailand';
    const resolvedStage: 'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand' | 'expired' =
      isExpired ? 'expired' : baseStage;
    return { expiryDate, daysLeft, isExpired, isExpiringSoon, resolvedStage };
  };

  const isAdminUser =
    currentUser?.role?.toLowerCase() === 'admin' ||
    ['nitislb@slb.com', 'nitislb@gmail.com'].includes((currentUser?.email || '').toLowerCase());

  const isSupervisorUser =
    !currentUser?.role ||
    ['supervisor', 'admin', 'hse-officer', 'supplier-admin'].includes(currentUser.role.toLowerCase());

  useEffect(() => {
    if (!currentUser?.uid) {
      setChatMessages([]);
      return;
    }

    if (isSupervisorUser) {
      const qAll = query(collection(db, 'feedback'), orderBy('createdAt', 'desc'));
      const unsub = onSnapshot(
        qAll,
        (snapshot) => {
          const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as InventoryChatMessage));
          setChatMessages(list);
        },
        (err) => {
          console.warn('Inventory chat listener warning:', err);
        }
      );
      return () => unsub();
    }

    const byId = new Map<string, InventoryChatMessage>();
    const syncMerged = () => {
      const list = Array.from(byId.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      setChatMessages(list);
    };

    const unsubSent = onSnapshot(
      query(collection(db, 'feedback'), where('userId', '==', currentUser.uid)),
      (snapshot) => {
        snapshot.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() } as InventoryChatMessage));
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') byId.delete(change.doc.id);
        });
        syncMerged();
      },
      (err) => console.warn('Inventory sent chat listener warning:', err)
    );

    const unsubReceived = onSnapshot(
      query(collection(db, 'feedback'), where('targetUserId', '==', currentUser.uid)),
      (snapshot) => {
        snapshot.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() } as InventoryChatMessage));
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'removed') byId.delete(change.doc.id);
        });
        syncMerged();
      },
      (err) => console.warn('Inventory received chat listener warning:', err)
    );

    return () => {
      unsubSent();
      unsubReceived();
    };
  }, [currentUser?.uid, isSupervisorUser]);

  // Live Firestore sync for Warehouse Floor-Plan Maps (bounded to 50)
  useEffect(() => {
    if (!currentUser?.uid) return;
    const qMaps = query(collection(db, 'warehouseMaps'), orderBy('createdAt', 'asc'), limit(50));
    const unsub = onSnapshot(
      qMaps,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WarehouseMap));
        setWarehouseMaps(list);
        saveLocalCache('sdx_cache_warehouseMaps', list);
      },
      (err) => {
        console.warn('Warehouse maps listener warning:', err);
      }
    );
    return () => unsub();
  }, [currentUser?.uid]);

  const matchesExplicitAssetAssignee = (item: InventoryAsset) => {
    const assignedUid = (item.physicalCheckAssignedTo || '').trim();
    const assignedName = (item.physicalCheckAssignedName || '').trim().toLowerCase();
    const myName = (currentUser?.name || '').trim().toLowerCase();
    if (assignedUid && currentUser?.uid && assignedUid === currentUser.uid) {
      return true;
    }
    if (!assignedUid && assignedName && myName && assignedName === myName) {
      return true;
    }
    return false;
  };

  const hasExplicitOtherAssetAssignee = (item: InventoryAsset) => {
    const assignedUid = (item.physicalCheckAssignedTo || '').trim();
    const assignedName = (item.physicalCheckAssignedName || '').trim().toLowerCase();
    if (!assignedUid && !assignedName) return false;
    return !matchesExplicitAssetAssignee(item);
  };

  const isAssignedToCurrentUser = (item: InventoryAsset) => {
    // If explicitly assigned to a specific worker, never expose to a different worker
    if (hasExplicitOtherAssetAssignee(item)) return false;
    if (matchesExplicitAssetAssignee(item)) return true;

    const isLinkedViaPlannerTask = tasks.some(
      (t) =>
        t.status !== 'rejected' &&
        Array.isArray(t.assetIds) &&
        t.assetIds.includes(item.id) &&
        ((currentUser?.uid && t.assignedTo === currentUser.uid) ||
          (!t.assignedTo && currentUser?.company && t.company === currentUser.company))
    );
    return isLinkedViaPlannerTask;
  };

  const findAuthorizedTaskForItem = (item: InventoryAsset) => {
    if (hasExplicitOtherAssetAssignee(item)) return undefined;
    return tasks.find(
      (t) =>
        t.status !== 'rejected' &&
        Array.isArray(t.assetIds) &&
        t.assetIds.includes(item.id) &&
        ((currentUser?.uid && t.assignedTo === currentUser.uid) ||
          (!t.assignedTo && currentUser?.company && t.company === currentUser.company))
    );
  };

  const withAuthorizedTaskId = (item: InventoryAsset, payload: Record<string, any>) => {
    if (!item.physicalCheckTaskId) {
      const matchingTask = findAuthorizedTaskForItem(item);
      if (matchingTask?.id) {
        return { ...payload, physicalCheckTaskId: matchingTask.id };
      }
    }
    return payload;
  };

  const canUserEditPhysicalCheck = (item: InventoryAsset) => isSupervisorUser || isAssignedToCurrentUser(item);

  // Confirm assign / reassign single item to worker for Physical Check (resets status to Pending Checking)
  const handleConfirmAssignWorker = async (item: InventoryAsset, uidInput: string, nameInput: string) => {
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      showToast('Please select or enter a worker name first', 'error');
      return;
    }

    const matched = workers.find(
      w => (uidInput && w.uid === uidInput) || w.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    const finalUid = matched?.uid || uidInput || '';
    const finalName = matched?.name || trimmedName;
    const wasAlreadyAssignedOrChecked = Boolean(
      item.physicalCheckAssignedName ||
      item.physicalCheckAssignedTo ||
      item.physicalCheckedAt ||
      item.cargoCondition
    );

    setIsBulkActionLoading(true);
    try {
      await updateDoc(doc(db, 'assets', item.id), {
        physicalCheckAssignedTo: finalUid,
        physicalCheckAssignedName: finalName,
        physicalCheckAssignedAt: new Date().toISOString(),
        physicalCheckAssignedBy: currentUser?.name || 'Supervisor',
        physicalCheckedAt: deleteField(),
        physicalCheckedBy: deleteField(),
        physicalCheckedByName: deleteField(),
        cargoCondition: deleteField(),
        cargoChecklist: deleteField(),
        lastScannedAt: deleteField(),
        scannedBy: deleteField(),
        scannedByName: deleteField()
      });
      setInlineAssignTargetId(null);
      showToast(
        wasAlreadyAssignedOrChecked
          ? `Reassigned ${item.itemNumber || item.name} to ${finalName} — status changed to Pending Checking`
          : `Confirmed: Only ${finalName} can view & edit Physical Check for ${item.itemNumber || item.name}`,
        'success'
      );
    } catch (err: any) {
      showToast(`Failed to assign worker: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  const handleClearAssignedWorker = async (item: InventoryAsset) => {
    setIsBulkActionLoading(true);
    try {
      await updateDoc(doc(db, 'assets', item.id), {
        physicalCheckAssignedTo: '',
        physicalCheckAssignedName: '',
        physicalCheckAssignedAt: '',
        physicalCheckAssignedBy: ''
      });
      showToast(`Cleared Physical Check worker assignment for ${item.itemNumber || item.name}`, 'info');
    } catch (err: any) {
      showToast(`Failed to clear assignment: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  // Batch assign / reassign selected items to a worker for Physical Check (resets status to Pending Checking)
  const handleBatchAssignWorker = async () => {
    if (checkedItemIds.length === 0) return;
    const trimmedName = batchWorkerName.trim();
    if (!trimmedName) {
      showToast('Please select or type a worker name to confirm assignment', 'error');
      return;
    }

    const matched = workers.find(
      w => (batchWorkerUid && w.uid === batchWorkerUid) || w.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    const finalUid = matched?.uid || batchWorkerUid || '';
    const finalName = matched?.name || trimmedName;
    const now = new Date().toISOString();

    setIsBulkActionLoading(true);
    try {
      await Promise.all(
        checkedItemIds.map(id =>
          updateDoc(doc(db, 'assets', id), {
            physicalCheckAssignedTo: finalUid,
            physicalCheckAssignedName: finalName,
            physicalCheckAssignedAt: now,
            physicalCheckAssignedBy: currentUser?.name || 'Supervisor',
            physicalCheckedAt: deleteField(),
            physicalCheckedBy: deleteField(),
            physicalCheckedByName: deleteField(),
            cargoCondition: deleteField(),
            cargoChecklist: deleteField(),
            lastScannedAt: deleteField(),
            scannedBy: deleteField(),
            scannedByName: deleteField()
          })
        )
      );
      showToast(
        `Assigned ${checkedItemIds.length} item(s) to ${finalName} — status set to Pending Checking`,
        'success'
      );
      setCheckedItemIds([]);
    } catch (err: any) {
      showToast(`Failed to batch assign worker: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, 'assets');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  // Open Add Modal with defaults
  const handleOpenAdd = () => {
    setEditingItem(null);
    const randomId = `SDX-INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    setItemNumber(randomId);
    setName('');
    setType('Equipment');
    setClassification('asset');
    setChemicalForm('liquid_chemical');
    setDangerousGoodsType('non_dangerous_goods');
    setChemicalInsideConfirmed(false);
    setChemicalName('');
    setRemainingChemicalAmount('');
    setRemainingChemicalUnit('liters');
    setDimensions('120 x 80 x 120 cm');
    setWeight('150 kg');
    setHsCode('73269099');
    setImportCustomsNumber('A010-0-6911-17009');
    setExportCustomsNumber('');
    setCustomsDeclarationNumber('A010-0-6911-17009');
    setShipmentOwner('');
    setInvoiceNumber('BL-POSCO-BW1-TS-20261109-02');
    setVesselName('GREATSHIP MANISHA');
    setOriginCountry('MY');
    setCifPriceUsd('');
    setCifPriceThb('');
    setExportDestination('');
    setPhotoUrls([]);
    setPhotoUrlInput('');
    setAreaRemark('Ranong Free Zone Bay 4');
    setSelectedWarehouseIdForm('');
    setSelectedWarehouseZoneIdForm('');
    setRowCodeForm('');
    setShelfLevelForm('');
    setBinCodeForm('');
    setLatitude('9.9658');
    setLongitude('98.6348');
    setStatus('available');
    const todayIso = new Date().toISOString().split('T')[0];
    setDrawbackStage('tax_paid_privilege');
    setDrawbackTaxPaidImportNo('');
    setDrawbackTaxPaidDate(todayIso);
    setDrawbackPrivilegeExpiryDate(addTwelveMonthsDate(todayIso));
    setDrawbackTaxAmountThb('');
    setDrawbackExportNo('');
    setDrawbackExportDate('');
    setDrawbackReturnImportNo('');
    setDrawbackReturnDate('');
    setDrawbackNotes('');
    setQuantity('1');
    setUnit('units');
    setDescription('');
    setIsFormModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item: InventoryAsset) => {
    setEditingItem(item);
    setItemNumber(item.itemNumber || item.id);
    setName(item.name);
    setType(item.type || 'Equipment');
    setClassification(item.classification || 'asset');
    setChemicalForm(item.chemicalForm || 'liquid_chemical');
    setDangerousGoodsType(item.dangerousGoodsType || 'non_dangerous_goods');
    setChemicalInsideConfirmed(
      Boolean(item.chemicalInsideConfirmed || (isToteTankItem(item.name, item.type) && item.classification === 'chemical'))
    );
    setChemicalName(item.chemicalName || '');
    setRemainingChemicalAmount(
      item.remainingChemicalAmount !== undefined ? String(item.remainingChemicalAmount) : ''
    );
    setRemainingChemicalUnit(item.remainingChemicalUnit || 'liters');
    setDimensions(item.dimensions || '');
    setWeight(item.weight || '');
    setHsCode(item.hsCode || '');
    setImportCustomsNumber(item.importCustomsNumber || '');
    setExportCustomsNumber(item.exportCustomsNumber || '');
    setCustomsDeclarationNumber(item.customsDeclarationNumber || item.importCustomsNumber || '');
    setShipmentOwner(item.shipmentOwner || '');
    setInvoiceNumber(item.invoiceNumber || '');
    setVesselName(item.vesselName || '');
    setOriginCountry(item.originCountry || 'MY');
    setCifPriceUsd(item.cifPriceUsd !== undefined ? String(item.cifPriceUsd) : '');
    setCifPriceThb(item.cifPriceThb !== undefined ? String(item.cifPriceThb) : '');
    setExportDestination(item.exportDestination || '');
    setPhotoUrls(getAssetPhotos(item));
    setPhotoUrlInput('');
    setAreaRemark(item.areaRemark || '');
    setSelectedWarehouseIdForm(item.warehouseId || '');
    setSelectedWarehouseZoneIdForm(item.warehouseZoneId || '');
    setRowCodeForm(item.rowCode || '');
    setShelfLevelForm(item.shelfLevel || '');
    setBinCodeForm(item.binCode || '');
    setLatitude(item.latitude !== undefined ? String(item.latitude) : '');
    setLongitude(item.longitude !== undefined ? String(item.longitude) : '');
    setStatus(item.status || 'available');
    const paidDate = item.drawbackTaxPaidDate || new Date().toISOString().split('T')[0];
    setDrawbackStage(item.drawbackStage || 'tax_paid_privilege');
    setDrawbackTaxPaidImportNo(item.drawbackTaxPaidImportNo || '');
    setDrawbackTaxPaidDate(paidDate);
    setDrawbackPrivilegeExpiryDate(item.drawbackPrivilegeExpiryDate || addTwelveMonthsDate(paidDate));
    setDrawbackTaxAmountThb(item.drawbackTaxAmountThb !== undefined ? String(item.drawbackTaxAmountThb) : '');
    setDrawbackExportNo(item.drawbackExportNo || item.exportDeclarationNumber || (item.exportCustomsNumber !== 'N/A' ? item.exportCustomsNumber || '' : ''));
    setDrawbackExportDate(item.drawbackExportDate || item.exportDate || '');
    setDrawbackReturnImportNo(item.drawbackReturnImportNo || '');
    setDrawbackReturnDate(item.drawbackReturnDate || '');
    setDrawbackNotes(item.drawbackNotes || '');
    setQuantity(item.quantity !== undefined ? String(item.quantity) : '1');
    setUnit(item.unit || 'units');
    setDescription(item.description || '');
    setIsFormModalOpen(true);
  };

  const handleOpenDrawbackModal = (targetItems: InventoryAsset[], presetStage?: 'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand') => {
    if (targetItems.length === 0) return;
    const first = targetItems[0];
    const todayIso = new Date().toISOString().split('T')[0];
    const existingPaidDate = first.drawbackTaxPaidDate || todayIso;
    const resolvedInitialStage =
      presetStage ||
      first.drawbackStage ||
      (first.drawbackReturnImportNo
        ? 'returned_to_thailand'
        : first.isExported || first.status === 'exported'
        ? 'exported_on_privilege'
        : 'tax_paid_privilege');

    setDbStage(resolvedInitialStage);
    setDbTaxPaidImportNo(first.drawbackTaxPaidImportNo || '');
    setDbTaxPaidDate(existingPaidDate);
    setDbExpiryDate(first.drawbackPrivilegeExpiryDate || addTwelveMonthsDate(existingPaidDate));
    setDbTaxAmountThb(first.drawbackTaxAmountThb !== undefined ? String(first.drawbackTaxAmountThb) : '');
    setDbExportNo(
      first.drawbackExportNo ||
        first.exportDeclarationNumber ||
        (first.exportCustomsNumber && first.exportCustomsNumber !== 'N/A' ? first.exportCustomsNumber : '')
    );
    setDbExportDate(first.drawbackExportDate || first.exportDate || (resolvedInitialStage === 'exported_on_privilege' ? todayIso : ''));
    setDbReturnImportNo(first.drawbackReturnImportNo || '');
    setDbReturnDate(first.drawbackReturnDate || (resolvedInitialStage === 'returned_to_thailand' ? todayIso : ''));
    setDbNotes(first.drawbackNotes || '');
    setDrawbackModalState({
      targetItems,
      modeLabel: targetItems.length === 1 ? `${first.itemNumber || first.id} — ${first.name}` : `${targetItems.length} Selected Items`
    });
  };

  const handleSaveDrawbackModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawbackModalState) return;
    const cleanTaxPaidNo = dbTaxPaidImportNo.trim();
    const cleanExportNo = dbExportNo.trim();
    const cleanReturnNo = dbReturnImportNo.trim();

    if (!cleanTaxPaidNo) {
      showToast('Please enter the Import Customs Clearance No. where tax was paid', 'error');
      return;
    }
    if (dbStage === 'exported_on_privilege' && !cleanExportNo) {
      showToast('Please enter the Export Customs Clearance No. utilizing this 12-month Drawback privilege', 'error');
      return;
    }
    if (dbStage === 'returned_to_thailand' && !cleanReturnNo) {
      showToast('Please enter the Back-load / Return Import Customs Clearance No. to Thailand', 'error');
      return;
    }

    setIsSavingDrawback(true);
    try {
      const todayIso = new Date().toISOString().split('T')[0];
      const effectivePaidDate = dbTaxPaidDate || todayIso;
      const effectiveExpiry = dbExpiryDate || addTwelveMonthsDate(effectivePaidDate);
      const parsedTaxAmt = dbTaxAmountThb.trim() !== '' && !isNaN(Number(dbTaxAmountThb)) ? Number(dbTaxAmountThb) : null;

      await Promise.all(
        drawbackModalState.targetItems.map(async (item) => {
          const updatePayload: Record<string, any> = {
            status: 'drawback',
            drawbackStage: dbStage,
            drawbackTaxPaidImportNo: cleanTaxPaidNo,
            drawbackTaxPaidDate: effectivePaidDate,
            drawbackPrivilegeExpiryDate: effectiveExpiry,
            isExported: dbStage === 'exported_on_privilege'
          };

          if (parsedTaxAmt !== null && parsedTaxAmt >= 0) {
            updatePayload.drawbackTaxAmountThb = parsedTaxAmt;
          } else if (item.drawbackTaxAmountThb !== undefined && dbTaxAmountThb.trim() === '') {
            updatePayload.drawbackTaxAmountThb = deleteField();
          }

          if (cleanExportNo) {
            updatePayload.drawbackExportNo = cleanExportNo;
            updatePayload.drawbackExportDate = dbExportDate || todayIso;
            updatePayload.exportCustomsNumber = cleanExportNo;
            updatePayload.exportDeclarationNumber = cleanExportNo;
            if (dbExportDate || todayIso) {
              updatePayload.exportDate = dbExportDate || todayIso;
            }
          } else if (item.drawbackExportNo) {
            updatePayload.drawbackExportNo = deleteField();
            updatePayload.drawbackExportDate = deleteField();
          }

          if (cleanReturnNo) {
            updatePayload.drawbackReturnImportNo = cleanReturnNo;
            updatePayload.drawbackReturnDate = dbReturnDate || todayIso;
          } else if (item.drawbackReturnImportNo) {
            updatePayload.drawbackReturnImportNo = deleteField();
            updatePayload.drawbackReturnDate = deleteField();
          }

          if (dbNotes.trim()) {
            updatePayload.drawbackNotes = dbNotes.trim();
          } else if (item.drawbackNotes) {
            updatePayload.drawbackNotes = deleteField();
          }

          if (dbStage === 'returned_to_thailand') {
            updatePayload.areaRemark = `Returned to Thailand (Drawback No-Tax Re-Import: ${cleanReturnNo} on ${dbReturnDate || todayIso})`;
          }

          await updateDoc(doc(db, 'assets', item.id), updatePayload);
        })
      );

      showToast(
        dbStage === 'returned_to_thailand'
          ? `Recorded Back-Load Return to Thailand (${cleanReturnNo}) — No Import Tax Paid Again (${drawbackModalState.targetItems.length} item(s))`
          : dbStage === 'exported_on_privilege'
          ? `Recorded Drawback Export (${cleanExportNo}) under 12-Month Privilege (${drawbackModalState.targetItems.length} item(s))`
          : `Saved 12-Month Tax-Paid Drawback Privilege (${cleanTaxPaidNo}) for ${drawbackModalState.targetItems.length} item(s)`,
        'success'
      );
      setDrawbackModalState(null);
      setCheckedItemIds([]);
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, 'assets');
      showToast('Failed to save Drawback privilege tracking', 'error');
    } finally {
      setIsSavingDrawback(false);
    }
  };

  // Quick Inline Cycle Classification (Asset -> M&S -> Chemical -> Asset)
  const handleToggleClassification = async (item: InventoryAsset, e: React.MouseEvent) => {
    e.stopPropagation();
    const current = item.classification || 'asset';
    const nextClass: 'asset' | 'ms_spare_part' | 'chemical' =
      current === 'asset' ? 'ms_spare_part' : current === 'ms_spare_part' ? 'chemical' : 'asset';
    const isToteTank = isToteTankItem(item.name, item.type);

    const updatePayload: Record<string, any> = {
      classification: nextClass,
      type:
        nextClass === 'asset'
          ? 'Equipment'
          : nextClass === 'ms_spare_part'
          ? 'Spare Parts'
          : 'Chemical / Hazardous'
    };

    if (nextClass === 'chemical') {
      updatePayload.chemicalForm = item.chemicalForm || 'liquid_chemical';
      updatePayload.dangerousGoodsType = item.dangerousGoodsType || 'non_dangerous_goods';
      if (isToteTank) {
        updatePayload.chemicalInsideConfirmed = true;
      }
    } else {
      updatePayload.chemicalForm = deleteField();
      updatePayload.dangerousGoodsType = deleteField();
      if (item.chemicalInsideConfirmed) {
        updatePayload.chemicalInsideConfirmed = false;
      }
      if (item.chemicalName) updatePayload.chemicalName = deleteField();
      if (item.remainingChemicalAmount !== undefined) updatePayload.remainingChemicalAmount = deleteField();
      if (item.remainingChemicalUnit) updatePayload.remainingChemicalUnit = deleteField();
    }

    try {
      await updateDoc(doc(db, 'assets', item.id), withAuthorizedTaskId(item, updatePayload));
      if (nextClass === 'chemical' && isToteTank) {
        if (!item.chemicalName?.trim() || item.remainingChemicalAmount === undefined) {
          setEditingChemicalDetailsId(item.id);
          setInlineChemicalName(item.chemicalName || '');
          setInlineRemainingAmount(
            item.remainingChemicalAmount !== undefined ? String(item.remainingChemicalAmount) : ''
          );
          setInlineRemainingUnit(item.remainingChemicalUnit || 'liters');
        }
        showToast(
          `${item.itemNumber || item.name} confirmed Chemical Inside — fill Chemical Name & Remaining Amount`,
          'info'
        );
      } else {
        if (editingChemicalDetailsId === item.id) {
          setEditingChemicalDetailsId(null);
        }
        showToast(
          `${item.itemNumber || item.name} set to ${
            nextClass === 'asset'
              ? 'Capital Asset'
              : nextClass === 'ms_spare_part'
              ? 'M&S (Spare Part)'
              : 'Chemical'
          }`,
          'success'
        );
      }
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to update classification', 'error');
    }
  };

  const handleToggleChemicalForm = async (item: InventoryAsset, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextForm: 'dry_chemical' | 'liquid_chemical' =
      (item.chemicalForm || 'liquid_chemical') === 'dry_chemical' ? 'liquid_chemical' : 'dry_chemical';
    try {
      await updateDoc(doc(db, 'assets', item.id), withAuthorizedTaskId(item, {
        classification: 'chemical',
        chemicalForm: nextForm,
        dangerousGoodsType: item.dangerousGoodsType || 'non_dangerous_goods'
      }));
      showToast(
        `${item.itemNumber || item.name}: ${nextForm === 'dry_chemical' ? 'Dry Chemical' : 'Liquid Chemical'}`,
        'success'
      );
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to update chemical form', 'error');
    }
  };

  const handleToggleDangerousGoods = async (item: InventoryAsset, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextDg: 'dangerous_goods' | 'non_dangerous_goods' =
      (item.dangerousGoodsType || 'non_dangerous_goods') === 'dangerous_goods'
        ? 'non_dangerous_goods'
        : 'dangerous_goods';
    try {
      await updateDoc(doc(db, 'assets', item.id), withAuthorizedTaskId(item, {
        classification: 'chemical',
        chemicalForm: item.chemicalForm || 'liquid_chemical',
        dangerousGoodsType: nextDg
      }));
      showToast(
        `${item.itemNumber || item.name}: ${nextDg === 'dangerous_goods' ? 'Dangerous Goods (DG)' : 'Non-Dangerous Goods'}`,
        'success'
      );
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to update Dangerous Goods classification', 'error');
    }
  };

  const handleConfirmToteChemicalInside = async (item: InventoryAsset, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await updateDoc(doc(db, 'assets', item.id), withAuthorizedTaskId(item, {
        classification: 'chemical',
        chemicalForm: item.chemicalForm || 'liquid_chemical',
        dangerousGoodsType: item.dangerousGoodsType || 'non_dangerous_goods',
        chemicalInsideConfirmed: true
      }));
      setEditingChemicalDetailsId(item.id);
      setInlineChemicalName(item.chemicalName || '');
      setInlineRemainingAmount(
        item.remainingChemicalAmount !== undefined ? String(item.remainingChemicalAmount) : ''
      );
      setInlineRemainingUnit(item.remainingChemicalUnit || 'liters');
      showToast('Confirmed chemical inside Tote Tank — enter Chemical Name and Remaining Amount', 'info');
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to confirm chemical inside Tote Tank', 'error');
    }
  };

  const handleSaveInlineChemicalDetails = async (item: InventoryAsset) => {
    const trimmedChemName = inlineChemicalName.trim();
    const parsedAmount = inlineRemainingAmount.trim() === '' ? NaN : Number(inlineRemainingAmount);

    if (!trimmedChemName) {
      showToast('Please enter the Chemical Name inside the tote tank', 'error');
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount < 0) {
      showToast('Please enter a valid remaining amount (0 or greater)', 'error');
      return;
    }
    if (inlineRemainingUnit === 'percentage' && parsedAmount > 100) {
      showToast('Remaining percentage cannot exceed 100%', 'error');
      return;
    }

    setIsSavingChemicalDetails(true);
    try {
      await updateDoc(doc(db, 'assets', item.id), withAuthorizedTaskId(item, {
        classification: 'chemical',
        chemicalForm: item.chemicalForm || 'liquid_chemical',
        dangerousGoodsType: item.dangerousGoodsType || 'non_dangerous_goods',
        chemicalInsideConfirmed: true,
        chemicalName: trimmedChemName,
        remainingChemicalAmount: parsedAmount,
        remainingChemicalUnit: inlineRemainingUnit
      }));
      setEditingChemicalDetailsId(null);
      showToast(
        `Saved ${trimmedChemName} (${parsedAmount} ${formatChemicalUnitLabel(inlineRemainingUnit)}) for ${item.itemNumber || item.name}`,
        'success'
      );
    } catch (err: any) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to save chemical details', 'error');
    } finally {
      setIsSavingChemicalDetails(false);
    }
  };

  // Toggle selection checkbox for item
  const handleToggleCheck = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCheckedItemIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  // Batch delete / cut out selected items (triggered by Delete Selected button)
  const executeBatchCutOut = async (idsToDelete: string[]) => {
    if (idsToDelete.length === 0) return;
    setIsBulkActionLoading(true);
    try {
      await Promise.all(idsToDelete.map(id => deleteDoc(doc(db, 'assets', id))));
      showToast(`Deleted ${idsToDelete.length} selected item(s) from inventory`, 'success');
      setCheckedItemIds(prev => prev.filter(id => !idsToDelete.includes(id)));
    } catch (err: any) {
      showToast(`Failed to delete selected items: ${err?.message || 'Permission or network error'}`, 'error');
      handleFirestoreError(err, OperationType.DELETE, 'assets');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  const handleBatchCutOut = () => {
    if (!isAdminUser) {
      showToast('Only Admin can delete inventory items', 'error');
      return;
    }
    if (checkedItemIds.length === 0) return;
    const targetIds = [...checkedItemIds];
    setConfirmDialog({
      title: `Delete ${targetIds.length} Selected Item${targetIds.length > 1 ? 's' : ''}?`,
      message: `This will permanently remove ${targetIds.length} checked item(s) from the Inventory & Customs Clearance Registry.`,
      confirmLabel: `Delete ${targetIds.length} Item${targetIds.length > 1 ? 's' : ''}`,
      variant: 'danger',
      onConfirm: () => executeBatchCutOut(targetIds)
    });
  };

  // Delete all currently filtered/visible items in list
  const executeDeleteVisibleList = async (targetItems: InventoryAsset[]) => {
    if (targetItems.length === 0) return;
    setIsBulkActionLoading(true);
    try {
      await Promise.all(targetItems.map(item => deleteDoc(doc(db, 'assets', item.id))));
      showToast(`Deleted ${targetItems.length} listed items from inventory`, 'success');
      setCheckedItemIds([]);
    } catch (err: any) {
      showToast(`Failed to delete listed items: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.DELETE, 'assets');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  const handleDeleteVisibleList = () => {
    if (!isAdminUser) {
      showToast('Only Admin can delete inventory items', 'error');
      return;
    }
    if (filteredItems.length === 0) return;
    const targets = [...filteredItems];
    setConfirmDialog({
      title: `Delete All ${targets.length} Listed Items?`,
      message: `This will delete all ${targets.length} currently displayed items from the Inventory database.`,
      confirmLabel: `Delete List (${targets.length})`,
      variant: 'danger',
      onConfirm: () => executeDeleteVisibleList(targets)
    });
  };

  // Delete ALL inventory items and old system logs
  const executeClearAllInventoryAndLogs = async () => {
    setIsBulkActionLoading(true);
    try {
      const assetsSnap = await getDocs(collection(db, 'assets'));
      await Promise.all(assetsSnap.docs.map(d => deleteDoc(doc(db, 'assets', d.id))));

      let logsDeleted = 0;
      try {
        const logsSnap = await getDocs(collection(db, 'system_logs'));
        await Promise.all(logsSnap.docs.map(d => deleteDoc(doc(db, 'system_logs', d.id))));
        logsDeleted = logsSnap.size;
      } catch {
        // Ignore if logs collection is already empty or restricted
      }

      setCheckedItemIds([]);
      showToast(
        `Cleared ${assetsSnap.size} inventory items and ${logsDeleted} old data logs`,
        'success'
      );
    } catch (err: any) {
      showToast(`Failed to clear inventory and logs: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.DELETE, 'assets');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  const handleClearAllInventoryAndLogs = () => {
    if (!isAdminUser) {
      showToast('Only Admin can delete inventory items and logs', 'error');
      return;
    }
    setConfirmDialog({
      title: 'Delete All Inventory Items & Old Logs?',
      message: `This will permanently delete all ${items.length} inventory item(s) and clear old system data logs. This cannot be undone.`,
      confirmLabel: 'Delete All Items & Logs',
      variant: 'danger',
      onConfirm: executeClearAllInventoryAndLogs
    });
  };

  const refreshInventoryHistoryDocs = async () => {
    setIsLoadingHistoryDocs(true);
    try {
      const docs = await listCustomsPdfDocuments();
      setHistoryDocs(docs);
    } finally {
      setIsLoadingHistoryDocs(false);
    }
  };

  const handleOpenInventoryHistory = () => {
    setIsInventoryHistoryModalOpen(true);
    refreshInventoryHistoryDocs();
  };

  // Handle Photo File Upload inside Add/Edit Modal (up to 4 compressed photos per item)
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_INVENTORY_PHOTOS - photoUrls.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_INVENTORY_PHOTOS} photos allowed per inventory item`, 'error');
      return;
    }

    const toProcess = files.slice(0, remaining);
    setIsCompressingPhotos(true);
    try {
      const compressed = await Promise.all(toProcess.map((file) => compressImageToDataUrl(file)));
      const valid = compressed.filter(Boolean);
      setPhotoUrls((prev) => [...prev, ...valid].slice(0, MAX_INVENTORY_PHOTOS));
      if (files.length > remaining) {
        showToast(`Added ${valid.length} photo(s). Max ${MAX_INVENTORY_PHOTOS} photos per item reached.`, 'info');
      } else {
        showToast(`Added ${valid.length} photo(s)`, 'success');
      }
    } catch {
      showToast('Failed to process selected photo(s)', 'error');
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  // Quick Photo Capture / Upload directly from an Inventory Card (max 4 photos)
  const handleQuickCardPhotoUpload = async (
    item: InventoryAsset,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    if (!canUserEditPhysicalCheck(item)) {
      showToast(`Only ${item.physicalCheckAssignedName || 'assigned worker'} can add photos to this item`, 'error');
      return;
    }

    const existingPhotos = getAssetPhotos(item);
    const remaining = MAX_INVENTORY_PHOTOS - existingPhotos.length;
    if (remaining <= 0) {
      showToast(`Maximum ${MAX_INVENTORY_PHOTOS} photos reached for ${item.itemNumber || item.name}`, 'error');
      return;
    }

    setUploadingCardPhotoId(item.id);
    try {
      const compressed = await Promise.all(
        files.slice(0, remaining).map((file) => compressImageToDataUrl(file))
      );
      const nextPhotos = [...existingPhotos, ...compressed.filter(Boolean)].slice(
        0,
        MAX_INVENTORY_PHOTOS
      );
      await updateDoc(
        doc(db, 'assets', item.id),
        withAuthorizedTaskId(item, {
          photoUrls: nextPhotos,
          photoUrl: nextPhotos[0] || ''
        })
      );
      showToast(
        `Saved photo (${nextPhotos.length}/${MAX_INVENTORY_PHOTOS}) for ${item.itemNumber || item.name}`,
        'success'
      );
    } catch (err: any) {
      showToast(`Failed to upload photo: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setUploadingCardPhotoId(null);
    }
  };

  const handleRemoveCardPhoto = async (item: InventoryAsset, removeIdx: number) => {
    if (!canUserEditPhysicalCheck(item)) {
      showToast(`Only ${item.physicalCheckAssignedName || 'assigned worker'} can modify photos`, 'error');
      return;
    }
    const existingPhotos = getAssetPhotos(item);
    const nextPhotos = existingPhotos.filter((_, i) => i !== removeIdx);
    setUploadingCardPhotoId(item.id);
    try {
      await updateDoc(
        doc(db, 'assets', item.id),
        withAuthorizedTaskId(item, {
          photoUrls: nextPhotos,
          photoUrl: nextPhotos[0] || ''
        })
      );
      showToast(`Photo removed (${nextPhotos.length}/${MAX_INVENTORY_PHOTOS} left)`, 'info');
    } catch (err: any) {
      showToast(`Failed to remove photo: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
    } finally {
      setUploadingCardPhotoId(null);
    }
  };

  // GPS Auto-detect
  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      showToast('Geolocation is not supported by your browser', 'error');
      return;
    }
    setIsDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setIsDetectingGps(false);
        showToast('Current GPS coordinates captured', 'success');
      },
      (err) => {
        setIsDetectingGps(false);
        showToast(`Could not obtain GPS: ${err.message}`, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  // Save Item to Firestore
  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast('Item Name is required', 'error');
      return;
    }

    const isToteTank = isToteTankItem(name, type);
    const requiresToteChemDetails = Boolean(chemicalInsideConfirmed || (isToteTank && classification === 'chemical'));
    const parsedChemAmount = remainingChemicalAmount.trim() === '' ? NaN : Number(remainingChemicalAmount);

    if (requiresToteChemDetails) {
      if (!chemicalName.trim()) {
        showToast('Please fill up the Chemical Name inside the Tote Tank', 'error');
        return;
      }
      if (isNaN(parsedChemAmount) || parsedChemAmount < 0) {
        showToast('Please fill up the remaining chemical amount (Liters, Gals, or %)', 'error');
        return;
      }
      if (remainingChemicalUnit === 'percentage' && parsedChemAmount > 100) {
        showToast('Remaining chemical percentage cannot exceed 100%', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    const payload: Record<string, any> = {
      name: name.trim(),
      itemNumber: itemNumber.trim() || `ITM-${Date.now().toString().slice(-6)}`,
      type,
      classification,
      dimensions: dimensions.trim() || 'N/A',
      weight: weight.trim() || 'N/A',
      hsCode: hsCode.trim() || 'N/A',
      importCustomsNumber: importCustomsNumber.trim() || customsDeclarationNumber.trim() || 'N/A',
      exportCustomsNumber: exportCustomsNumber.trim() || 'N/A',
      areaRemark: areaRemark.trim() || 'General Storage',
      status,
      quantity: parseInt(quantity, 10) || 1,
      unit: unit.trim() || 'units',
      description: description.trim(),
      createdAt: editingItem?.createdAt || new Date().toISOString()
    };

    if (selectedWarehouseIdForm) {
      const matchedWh = warehouseMaps.find((w) => w.id === selectedWarehouseIdForm);
      const matchedZone = matchedWh?.zones.find((z) => z.id === selectedWarehouseZoneIdForm);
      payload.warehouseId = selectedWarehouseIdForm;
      if (matchedWh) {
        payload.warehouseLocation = `${matchedWh.code} - ${matchedWh.name}`;
      }
      if (matchedZone) {
        payload.warehouseZoneId = matchedZone.id;
        payload.rackCode = matchedZone.code;
        if (!areaRemark.trim() || areaRemark.trim() === 'General Storage') {
          payload.areaRemark = [
            `${matchedZone.code} (${matchedZone.label})`,
            rowCodeForm.trim(),
            shelfLevelForm.trim(),
            binCodeForm.trim()
          ]
            .filter(Boolean)
            .join(' • ');
        }
      } else if (editingItem) {
        payload.warehouseZoneId = deleteField();
        payload.rackCode = deleteField();
      }
      if (rowCodeForm.trim()) payload.rowCode = rowCodeForm.trim().slice(0, 80);
      else if (editingItem) payload.rowCode = deleteField();
      if (shelfLevelForm.trim()) payload.shelfLevel = shelfLevelForm.trim().slice(0, 80);
      else if (editingItem) payload.shelfLevel = deleteField();
      if (binCodeForm.trim()) payload.binCode = binCodeForm.trim().slice(0, 80);
      else if (editingItem) payload.binCode = deleteField();
    } else if (editingItem) {
      payload.warehouseId = deleteField();
      payload.warehouseZoneId = deleteField();
      payload.rackCode = deleteField();
      payload.rowCode = deleteField();
      payload.shelfLevel = deleteField();
      payload.binCode = deleteField();
    }

    if (classification === 'chemical') {
      payload.chemicalForm = chemicalForm;
      payload.dangerousGoodsType = dangerousGoodsType;
    } else if (editingItem) {
      payload.chemicalForm = deleteField();
      payload.dangerousGoodsType = deleteField();
    }

    if (requiresToteChemDetails || (classification === 'chemical' && chemicalName.trim())) {
      payload.chemicalInsideConfirmed = requiresToteChemDetails;
      if (chemicalName.trim()) {
        payload.chemicalName = chemicalName.trim();
      } else if (editingItem) {
        payload.chemicalName = deleteField();
      }
      if (!isNaN(parsedChemAmount) && parsedChemAmount >= 0) {
        payload.remainingChemicalAmount = parsedChemAmount;
        payload.remainingChemicalUnit = remainingChemicalUnit;
      } else if (editingItem) {
        payload.remainingChemicalAmount = deleteField();
        payload.remainingChemicalUnit = deleteField();
      }
    } else if (editingItem) {
      payload.chemicalInsideConfirmed = false;
      payload.chemicalName = deleteField();
      payload.remainingChemicalAmount = deleteField();
      payload.remainingChemicalUnit = deleteField();
    }

    if (customsDeclarationNumber.trim() || importCustomsNumber.trim()) {
      payload.customsDeclarationNumber = customsDeclarationNumber.trim() || importCustomsNumber.trim();
    }
    if (shipmentOwner.trim()) {
      payload.shipmentOwner = shipmentOwner.trim();
    } else if (editingItem) {
      payload.shipmentOwner = '';
    }
    if (invoiceNumber.trim()) payload.invoiceNumber = invoiceNumber.trim();
    if (vesselName.trim()) payload.vesselName = vesselName.trim();
    if (originCountry.trim()) payload.originCountry = originCountry.trim();
    if (cifPriceUsd && !isNaN(parseFloat(cifPriceUsd))) payload.cifPriceUsd = parseFloat(cifPriceUsd);
    if (cifPriceThb && !isNaN(parseFloat(cifPriceThb))) payload.cifPriceThb = parseFloat(cifPriceThb);
    if (exportDestination.trim()) payload.exportDestination = exportDestination.trim();
    const cleanFormPhotos = photoUrls.map((u) => u.trim()).filter(Boolean).slice(0, MAX_INVENTORY_PHOTOS);
    payload.photoUrls = cleanFormPhotos;
    payload.photoUrl = cleanFormPhotos[0] || '';
    if (latitude && !isNaN(parseFloat(latitude))) payload.latitude = parseFloat(latitude);
    if (longitude && !isNaN(parseFloat(longitude))) payload.longitude = parseFloat(longitude);

    if (status === 'drawback') {
      const effectivePaidDate = drawbackTaxPaidDate || new Date().toISOString().split('T')[0];
      payload.drawbackStage = drawbackStage;
      payload.isExported = drawbackStage === 'exported_on_privilege';
      if (drawbackTaxPaidImportNo.trim()) payload.drawbackTaxPaidImportNo = drawbackTaxPaidImportNo.trim();
      if (effectivePaidDate) payload.drawbackTaxPaidDate = effectivePaidDate;
      payload.drawbackPrivilegeExpiryDate = drawbackPrivilegeExpiryDate || addTwelveMonthsDate(effectivePaidDate);
      if (drawbackTaxAmountThb && !isNaN(parseFloat(drawbackTaxAmountThb))) {
        payload.drawbackTaxAmountThb = parseFloat(drawbackTaxAmountThb);
      }
      if (drawbackExportNo.trim()) {
        payload.drawbackExportNo = drawbackExportNo.trim();
        payload.exportCustomsNumber = drawbackExportNo.trim();
        payload.exportDeclarationNumber = drawbackExportNo.trim();
      }
      if (drawbackExportDate) payload.drawbackExportDate = drawbackExportDate;
      if (drawbackReturnImportNo.trim()) payload.drawbackReturnImportNo = drawbackReturnImportNo.trim();
      if (drawbackReturnDate) payload.drawbackReturnDate = drawbackReturnDate;
      if (drawbackNotes.trim()) payload.drawbackNotes = drawbackNotes.trim();
    } else if (status === 'exported') {
      payload.isExported = true;
    } else if (editingItem) {
      payload.isExported = false;
    }

    try {
      if (editingItem?.id) {
        if (!editingItem.physicalCheckTaskId) {
          const matchingTask = tasks.find(
            (t) =>
              t.status !== 'rejected' &&
              Array.isArray(t.assetIds) &&
              t.assetIds.includes(editingItem.id) &&
              ((currentUser?.uid && t.assignedTo === currentUser.uid) ||
                (!t.assignedTo && currentUser?.company && t.company === currentUser.company))
          );
          if (matchingTask?.id) {
            payload.physicalCheckTaskId = matchingTask.id;
          }
        }
        await updateDoc(doc(db, 'assets', editingItem.id), payload);
        showToast(`Inventory Item ${payload.itemNumber} updated`, 'success');
      } else {
        await addDoc(collection(db, 'assets'), payload);
        showToast(`New inventory item ${payload.itemNumber} registered`, 'success');
      }
      setIsFormModalOpen(false);
    } catch (err) {
      handleFirestoreError(err, editingItem ? OperationType.UPDATE : OperationType.CREATE, 'assets');
      showToast('Failed to save inventory item', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete Item
  const handleDeleteItem = (id: string, itemNum: string) => {
    if (!isAdminUser) {
      showToast('Only Admin can delete inventory items', 'error');
      return;
    }
    setConfirmDialog({
      title: `Delete Item ${itemNum}?`,
      message: `Are you sure you want to remove inventory item ${itemNum} from the database?`,
      confirmLabel: 'Delete Item',
      variant: 'danger',
      onConfirm: async () => {
        setIsBulkActionLoading(true);
        try {
          await deleteDoc(doc(db, 'assets', id));
          setCheckedItemIds(prev => prev.filter(x => x !== id));
          showToast(`Item ${itemNum} deleted`, 'success');
        } catch (err: any) {
          showToast(`Failed to delete item: ${err?.message || 'Permission error'}`, 'error');
          handleFirestoreError(err, OperationType.DELETE, `assets/${id}`);
        } finally {
          setIsBulkActionLoading(false);
        }
      }
    });
  };

  const getItemDeclarationKey = (item: InventoryAsset) => {
    const raw = (item.customsDeclarationNumber || item.importCustomsNumber || '').trim();
    if (!raw || raw.toUpperCase() === 'N/A') return 'Unassigned Declaration';
    return raw;
  };

  // Save Shipment Owner Name across all items in a Declaration group
  const handleSaveGroupOwner = async (
    declarationKey: string,
    groupItems: InventoryAsset[],
    ownerInput: string
  ) => {
    const trimmedOwner = ownerInput.trim();
    setIsBulkActionLoading(true);
    try {
      await Promise.all(
        groupItems.map((it) =>
          updateDoc(doc(db, 'assets', it.id), {
            shipmentOwner: trimmedOwner
          })
        )
      );
      setEditingGroupOwnerKey(null);
      setEditingGroupOwnerValue('');
      showToast(
        trimmedOwner
          ? `Set owner "${trimmedOwner}" for Declaration ${declarationKey} (${groupItems.length} items)`
          : `Cleared owner name for Declaration ${declarationKey}`,
        'success'
      );
    } catch (err: any) {
      showToast(`Failed to update shipment owner: ${err?.message || 'Permission error'}`, 'error');
      handleFirestoreError(err, OperationType.UPDATE, 'assets');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  // Delete only items belonging to one Declaration group (preserves other declarations)
  const handleDeleteDeclarationGroup = (declarationKey: string, groupItems: InventoryAsset[]) => {
    if (!isAdminUser) {
      showToast('Only Admin can delete declaration groups', 'error');
      return;
    }
    setConfirmDialog({
      title: `Delete Declaration ${declarationKey}?`,
      message: `This will remove only the ${groupItems.length} item(s) under Declaration ${declarationKey}. Other declarations in your registry will remain untouched.`,
      confirmLabel: `Delete Declaration (${groupItems.length})`,
      variant: 'danger',
      onConfirm: async () => {
        setIsBulkActionLoading(true);
        try {
          await Promise.all(groupItems.map((it) => deleteDoc(doc(db, 'assets', it.id))));
          setCheckedItemIds((prev) => prev.filter((id) => !groupItems.some((g) => g.id === id)));
          if (selectedDeclarationFilter === declarationKey) {
            setSelectedDeclarationFilter('all');
          }
          showToast(`Deleted ${groupItems.length} item(s) from Declaration ${declarationKey}`, 'success');
        } catch (err: any) {
          showToast(`Failed to delete declaration items: ${err?.message || 'Permission error'}`, 'error');
          handleFirestoreError(err, OperationType.DELETE, 'assets');
        } finally {
          setIsBulkActionLoading(false);
        }
      }
    });
  };

  // View Import Customs Clearance PDF Evidence in-app
  const handleViewEvidencePdf = async (opts: {
    declarationNo?: string;
    docId?: string;
    staticUrl?: string;
    fileName?: string;
    key?: string;
  }) => {
    const loadKey = opts.key || opts.declarationNo || 'pdf';
    setIsLoadingEvidencePdf(loadKey);
    try {
      const resolved = await resolveCustomsPdfUrl({
        docId: opts.docId,
        staticUrl: opts.staticUrl,
        declarationNo: opts.declarationNo,
        fileName: opts.fileName
      });
      if (!resolved) {
        showToast(`No กศก.99/1 PDF evidence uploaded yet for ${opts.declarationNo || 'this item'}`, 'info');
        return;
      }
      setEvidencePdfModal({
        title: `Thai Customs Declaration ${opts.declarationNo || ''} (กศก.99/1)`,
        fileName: resolved.fileName,
        url: resolved.url,
        isObjectUrl: resolved.isObjectUrl
      });
    } finally {
      setIsLoadingEvidencePdf(null);
    }
  };

  // Download Import Customs Clearance PDF Evidence (e.g. when declaring for export)
  const handleDownloadEvidencePdf = async (opts: {
    declarationNo?: string;
    docId?: string;
    staticUrl?: string;
    fileName?: string;
    key?: string;
  }) => {
    const loadKey = opts.key || opts.declarationNo || 'pdf';
    setIsLoadingEvidencePdf(loadKey);
    try {
      const ok = await downloadCustomsPdfEvidence({
        docId: opts.docId,
        staticUrl: opts.staticUrl,
        declarationNo: opts.declarationNo,
        fileName: opts.fileName
      });
      if (ok) {
        showToast(`Downloaded Customs Clearance PDF (${opts.declarationNo || opts.fileName || 'กศก.99/1'})`, 'success');
      } else {
        showToast(`No กศก.99/1 PDF evidence stored yet for ${opts.declarationNo || 'this item'}`, 'info');
      }
    } finally {
      setIsLoadingEvidencePdf(null);
    }
  };

  // Attach / Update Import Customs Clearance PDF directly on an existing declaration group
  const handleAttachPdfToGroup = async (
    declarationKey: string,
    groupItems: InventoryAsset[],
    file: File
  ) => {
    if (!isSupervisorUser) return;
    setIsBulkActionLoading(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read PDF file'));
        reader.readAsDataURL(file);
      });

      const first = groupItems[0];
      const saved = await persistCustomsPdfDocument({
        declarationNo: declarationKey,
        fileName: file.name,
        mimeType: 'application/pdf',
        base64Data,
        invoiceNumber: first?.invoiceNumber,
        vesselName: first?.vesselName,
        portOfImport: first?.portOfImport,
        customsReleasePlace: first?.customsReleasePlace,
        uploadedBy: currentUser?.uid || 'supervisor',
        uploadedByName: currentUser?.name || 'Supervisor'
      });

      await Promise.all(
        groupItems.map((it) =>
          updateDoc(doc(db, 'assets', it.id), {
            customsPdfDocId: saved.docId,
            customsPdfFileName: saved.fileName
          })
        )
      );
      showToast(`Saved PDF "${file.name}" as evidence for Declaration ${declarationKey}`, 'success');
    } catch (err: any) {
      showToast(`Failed to attach PDF: ${err?.message || 'Error'}`, 'error');
    } finally {
      setIsBulkActionLoading(false);
    }
  };

  // Normalization helper for codes, entry numbers, and serials (ignores hyphens, spaces, slashes)
  const normalizeCode = (val?: string) => (val || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const rawQuery = searchTerm.toLowerCase().trim();
  const normalizedQuery = normalizeCode(searchTerm);

  const visibleBaseItems = items.filter(
    (item) => isSupervisorUser || isAssignedToCurrentUser(item)
  );

  // Build declaration summary tabs/chips for quick separation across declarations
  const declarationSummaryMap = new Map<
    string,
    {
      key: string;
      count: number;
      owners: string[];
      vesselName?: string;
      invoiceNumber?: string;
    }
  >();
  for (const item of visibleBaseItems) {
    const key = getItemDeclarationKey(item);
    const existing = declarationSummaryMap.get(key) || {
      key,
      count: 0,
      owners: [],
      vesselName: item.vesselName,
      invoiceNumber: item.invoiceNumber
    };
    existing.count += 1;
    const owner = (item.shipmentOwner || '').trim();
    if (owner && !existing.owners.includes(owner)) {
      existing.owners.push(owner);
    }
    if (!existing.vesselName && item.vesselName) existing.vesselName = item.vesselName;
    if (!existing.invoiceNumber && item.invoiceNumber) existing.invoiceNumber = item.invoiceNumber;
    declarationSummaryMap.set(key, existing);
  }
  const declarationSummaryList = Array.from(declarationSummaryMap.values());

  // Check if search matches any customs declaration / import entry number
  const declarationMatches = rawQuery ? items.filter(item => {
    const directDec = (item.customsDeclarationNumber || item.importCustomsNumber || '').toLowerCase();
    const normDec = normalizeCode(item.customsDeclarationNumber || item.importCustomsNumber);
    return directDec.includes(rawQuery) || (normalizedQuery.length >= 4 && normDec.includes(normalizedQuery));
  }) : [];

  const isCustomsDeclarationSearch = declarationMatches.length > 0;

  const isExportedItem = (item: InventoryAsset) =>
    item.status === 'exported' || Boolean(item.isExported);

  const getItemAssignmentInfo = (item: InventoryAsset): {
    isAssigned: boolean;
    workStatus: 'acknowledge' | 'in-progress' | 'completed';
    assignedWorkerName: string;
    assignerUid: string;
    assignerName: string;
    assignerRoleLabel: string;
    linkedTask?: AssignedTaskRef;
    hasWorkerAck: boolean;
  } => {
    const matchingTasks = tasks
      .filter((t) => Array.isArray(t.assetIds) && t.assetIds.includes(item.id) && t.status !== 'rejected')
      .sort((a, b) => {
        const rank = (s: string) => (s === 'in-progress' ? 0 : s === 'pending' ? 1 : 2);
        const rankDiff = rank(a.status) - rank(b.status);
        if (rankDiff !== 0) return rankDiff;
        const aTime = new Date(a.createdAt || a.date || 0).getTime();
        const bTime = new Date(b.createdAt || b.date || 0).getTime();
        return bTime - aTime;
      });
    const linkedTask = matchingTasks[0];

    const assignerUser = linkedTask?.assignedBy
      ? workers.find((w) => w.uid === linkedTask.assignedBy)
      : item.physicalCheckAssignedBy
      ? workers.find((w) => w.name?.toLowerCase() === item.physicalCheckAssignedBy?.trim().toLowerCase())
      : undefined;
    const assignerUid = assignerUser?.uid || linkedTask?.assignedBy || '';
    const assignerName = (
      assignerUser?.name ||
      linkedTask?.assignedByName ||
      item.physicalCheckAssignedBy ||
      ''
    ).trim();
    const rawAssignerRole = (assignerUser?.role || linkedTask?.assignedByRole || '').toLowerCase();
    const assignerRoleLabel =
      rawAssignerRole === 'admin'
        ? 'Admin'
        : rawAssignerRole === 'hse-officer'
        ? 'HSE Officer'
        : rawAssignerRole === 'supplier-admin'
        ? 'Supplier Admin'
        : 'Supervisor';

    const isAssigned = Boolean(
      item.physicalCheckAssignedTo ||
      item.physicalCheckAssignedName ||
      linkedTask
    );

    const workerFromUid = item.physicalCheckAssignedTo
      ? workers.find((w) => w.uid === item.physicalCheckAssignedTo)
      : undefined;
    const workerFromTaskUid = linkedTask?.assignedTo
      ? workers.find((w) => w.uid === linkedTask.assignedTo)
      : undefined;

    const assignedWorkerName = (
      item.physicalCheckAssignedName ||
      workerFromUid?.name ||
      workerFromTaskUid?.name ||
      linkedTask?.company ||
      (isAssigned ? 'Assigned Worker' : '')
    ).trim();

    const assignedTs = item.physicalCheckAssignedAt ? new Date(item.physicalCheckAssignedAt).getTime() : 0;
    const taskCompletedTs = linkedTask?.completedAt
      ? new Date(linkedTask.completedAt).getTime()
      : linkedTask?.createdAt
      ? new Date(linkedTask.createdAt).getTime()
      : 0;
    const taskCreatedTs = linkedTask?.createdAt ? new Date(linkedTask.createdAt).getTime() : 0;
    const isReassignedAfterTask =
      Boolean(item.physicalCheckAssignedTo || item.physicalCheckAssignedName) &&
      !item.physicalCheckedAt &&
      !item.cargoCondition &&
      assignedTs > 0 &&
      (assignedTs > taskCompletedTs ||
        (Boolean(linkedTask?.assignedTo) &&
          Boolean(item.physicalCheckAssignedTo) &&
          linkedTask?.assignedTo !== item.physicalCheckAssignedTo &&
          assignedTs >= taskCreatedTs));

    const isCheckCompleted = Boolean(item.physicalCheckedAt || item.cargoCondition);
    const isTaskCompleted =
      !isReassignedAfterTask &&
      (linkedTask?.status === 'completed' || linkedTask?.status === 'verified');
    const isTaskInProgress =
      !isReassignedAfterTask &&
      (linkedTask?.status === 'in-progress' ||
        Boolean(linkedTask?.steps?.some((s) => s.status === 'in-progress' || s.status === 'completed')));
    const hasWorkerAck =
      !isReassignedAfterTask &&
      Boolean(
        (linkedTask?.workerSafetyVerification?.acknowledgedEquipment?.length || 0) > 0 ||
        (linkedTask?.workerSafetyVerification?.verifiedItems?.length || 0) > 0 ||
        linkedTask?.workerSafetyVerification?.isFullyVerified
      );

    let workStatus: 'acknowledge' | 'in-progress' | 'completed' = 'acknowledge';
    if (isCheckCompleted || isTaskCompleted) {
      workStatus = 'completed';
    } else if (isTaskInProgress || Boolean(item.lastScannedAt) || (!isReassignedAfterTask && item.status === 'in-use')) {
      workStatus = 'in-progress';
    } else {
      workStatus = 'acknowledge';
    }

    return {
      isAssigned,
      workStatus,
      assignedWorkerName,
      assignerUid,
      assignerName,
      assignerRoleLabel,
      linkedTask,
      hasWorkerAck
    };
  };

  const getItemChatEntries = (item: InventoryAsset, linkedTaskId?: string) => {
    const matched = chatMessages.filter(
      (msg) =>
        msg.assetId === item.id ||
        (Boolean(linkedTaskId) && msg.taskId === linkedTaskId) ||
        (Boolean(item.physicalCheckTaskId) && msg.taskId === item.physicalCheckTaskId)
    );

    const entries: Array<{
      key: string;
      senderName: string;
      senderRole: 'Admin / Supervisor' | 'Worker';
      text: string;
      timestamp: string;
      isMine: boolean;
      isAssignerSide: boolean;
    }> = [];

    matched.forEach((msg) => {
      const senderWorker = workers.find((w) => w.uid === msg.userId);
      const senderRoleRaw = (senderWorker?.role || '').toLowerCase();
      const isSupervisorSender =
        ['admin', 'supervisor', 'hse-officer', 'supplier-admin'].includes(senderRoleRaw) ||
        (Boolean(item.physicalCheckAssignedTo) && msg.targetUserId === item.physicalCheckAssignedTo && msg.userId !== item.physicalCheckAssignedTo);

      entries.push({
        key: `${msg.id}-msg`,
        senderName: msg.userName || 'User',
        senderRole: isSupervisorSender ? 'Admin / Supervisor' : 'Worker',
        text: msg.description,
        timestamp: msg.createdAt,
        isMine: Boolean(currentUser?.uid && msg.userId === currentUser.uid),
        isAssignerSide: isSupervisorSender
      });

      if (msg.supervisorReply && msg.supervisorReply.trim()) {
        entries.push({
          key: `${msg.id}-reply`,
          senderName: msg.repliedByName || msg.targetUserName || 'Admin / Supervisor',
          senderRole: 'Admin / Supervisor',
          text: msg.supervisorReply,
          timestamp: msg.repliedAt || msg.createdAt,
          isMine: Boolean(isSupervisorUser && (!currentUser?.name || !msg.repliedByName || msg.repliedByName === currentUser.name)),
          isAssignerSide: true
        });
      }
    });

    return entries.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
  };

  const handleSendInlineChatMessage = async (
    item: InventoryAsset,
    info: ReturnType<typeof getItemAssignmentInfo>
  ) => {
    const text = (inlineChatDrafts[item.id] || '').trim();
    if (!text || !currentUser?.uid) return;

    const targetUid = isSupervisorUser
      ? item.physicalCheckAssignedTo || info.linkedTask?.assignedTo || ''
      : info.assignerUid || '';
    const targetName = isSupervisorUser
      ? info.assignedWorkerName || 'Assigned Worker'
      : info.assignerName || 'Admin / Supervisor';

    setSendingInlineChatId(item.id);
    try {
      await addDoc(collection(db, 'feedback'), {
        userId: currentUser.uid,
        userName: currentUser.name || currentUser.email || (isSupervisorUser ? 'Supervisor' : 'Worker'),
        type: 'other',
        description: text,
        status: 'pending',
        taskId: info.linkedTask?.id || item.physicalCheckTaskId || '',
        taskTitle: info.linkedTask?.title || `${item.itemNumber || ''} ${item.name}`.trim(),
        assetId: item.id,
        assetName: `${item.itemNumber ? `[${item.itemNumber}] ` : ''}${item.name}`,
        targetUserId: targetUid,
        targetUserName: targetName,
        createdAt: new Date().toISOString(),
        company: currentUser.company || ''
      });
      setInlineChatDrafts((prev) => ({ ...prev, [item.id]: '' }));
      setCollapsedChatIds((prev) => ({ ...prev, [item.id]: false }));
      showToast(`Message sent to ${targetName}`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'feedback');
      showToast('Failed to send message', 'error');
    } finally {
      setSendingInlineChatId(null);
    }
  };

  const handleSendAssignerReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTargetModal || !replyDraftText.trim() || !currentUser?.uid) return;
    setIsSendingAssignerReply(true);
    const targetUid = isSupervisorUser
      ? replyTargetModal.workerUid || ''
      : replyTargetModal.assignerUid || '';
    const targetName = isSupervisorUser
      ? replyTargetModal.workerName || 'Assigned Worker'
      : replyTargetModal.assignerName || 'Supervisor';
    try {
      await addDoc(collection(db, 'feedback'), {
        userId: currentUser.uid,
        userName: currentUser.name || currentUser.email || (isSupervisorUser ? 'Supervisor' : 'Worker'),
        type: 'other',
        description: replyDraftText.trim(),
        status: 'pending',
        taskId: replyTargetModal.taskId || '',
        taskTitle: replyTargetModal.taskTitle || '',
        assetId: replyTargetModal.item.id,
        assetName: `${replyTargetModal.item.itemNumber ? `[${replyTargetModal.item.itemNumber}] ` : ''}${replyTargetModal.item.name}`,
        targetUserId: targetUid,
        targetUserName: targetName,
        createdAt: new Date().toISOString(),
        company: currentUser.company || ''
      });
      showToast(`Message sent to ${targetName}`, 'success');
      setReplyDraftText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'feedback');
      showToast('Failed to send message', 'error');
    } finally {
      setIsSendingAssignerReply(false);
    }
  };

  // Filtered List (if logged in as worker, strictly show only items assigned to their name)
  const filteredItems = visibleBaseItems.filter(item => {
    const assignmentInfo = getItemAssignmentInfo(item);
    const hasOtherExplicitAssignee = hasExplicitOtherAssetAssignee(item);
    const matchesLinkedWorker = Boolean(
      !hasOtherExplicitAssignee &&
      currentUser?.uid &&
      assignmentInfo.linkedTask?.assignedTo &&
      assignmentInfo.linkedTask.assignedTo === currentUser.uid
    );

    if (!isSupervisorUser && !isAssignedToCurrentUser(item) && !matchesLinkedWorker) {
      return false;
    }

    if (
      selectedDeclarationFilter !== 'all' &&
      getItemDeclarationKey(item) !== selectedDeclarationFilter
    ) {
      return false;
    }

    const matchStatus = statusFilter === 'all' || item.status === statusFilter;
    const matchCategory = categoryFilter === 'all' || item.type === categoryFilter;
    const matchClassification =
      classificationFilter === 'all'
        ? true
        : classificationFilter === 'on_hand'
        ? !isExportedItem(item)
        : classificationFilter === 'exported'
        ? isExportedItem(item)
        : classificationFilter === 'drawback'
        ? isDrawbackItem(item) &&
          (drawbackStageFilter === 'all'
            ? true
            : drawbackStageFilter === 'expiring_soon'
            ? getDrawbackMeta(item).isExpiringSoon
            : drawbackStageFilter === 'expired'
            ? getDrawbackMeta(item).isExpired
            : getDrawbackMeta(item).resolvedStage === drawbackStageFilter)
        : classificationFilter === 'assigned_worker'
        ? assignmentInfo.isAssigned &&
          (assignedStatusFilter === 'all' || assignmentInfo.workStatus === assignedStatusFilter)
        : classificationFilter === 'chemical'
        ? item.classification === 'chemical' &&
          !isExportedItem(item) &&
          (chemicalFormFilter === 'all' || (item.chemicalForm || 'liquid_chemical') === chemicalFormFilter) &&
          (chemicalDgFilter === 'all' || (item.dangerousGoodsType || 'non_dangerous_goods') === chemicalDgFilter)
        : (item.classification || 'asset') === classificationFilter && !isExportedItem(item);

    const matchStatusFilter =
      statusFilter === 'drawback' ? isDrawbackItem(item) : matchStatus;

    if (!rawQuery) {
      return matchStatusFilter && matchCategory && matchClassification;
    }

    const chemicalSearchLabel =
      item.classification === 'chemical'
        ? `chemical ${item.chemicalForm === 'dry_chemical' ? 'dry chemical' : 'liquid chemical'} ${
            item.dangerousGoodsType === 'dangerous_goods' ? 'dangerous goods dg' : 'non-dangerous goods non-dg'
          }`
        : '';

    const drawbackSearchLabel = isDrawbackItem(item)
      ? `drawback 12m ${item.drawbackStage || ''} ${item.drawbackTaxPaidImportNo || ''} ${item.drawbackExportNo || ''} ${item.drawbackReturnImportNo || ''}`
      : '';

    // Direct substring match across all relevant fields
    const directMatch =
      (item.name || '').toLowerCase().includes(rawQuery) ||
      (item.chemicalName || '').toLowerCase().includes(rawQuery) ||
      (item.chemicalInsideConfirmed ? 'chemical inside' : '').includes(rawQuery) ||
      (item.itemNumber || '').toLowerCase().includes(rawQuery) ||
      (item.serialNumber || '').toLowerCase().includes(rawQuery) ||
      (item.shipmentOwner || '').toLowerCase().includes(rawQuery) ||
      (item.physicalCheckAssignedName || '').toLowerCase().includes(rawQuery) ||
      assignmentInfo.assignedWorkerName.toLowerCase().includes(rawQuery) ||
      (assignmentInfo.linkedTask?.title || '').toLowerCase().includes(rawQuery) ||
      chemicalSearchLabel.includes(rawQuery) ||
      drawbackSearchLabel.toLowerCase().includes(rawQuery) ||
      (item.hsCode || '').toLowerCase().includes(rawQuery) ||
      (item.importCustomsNumber || '').toLowerCase().includes(rawQuery) ||
      (item.customsDeclarationNumber || '').toLowerCase().includes(rawQuery) ||
      (item.exportCustomsNumber || '').toLowerCase().includes(rawQuery) ||
      (item.drawbackTaxPaidImportNo || '').toLowerCase().includes(rawQuery) ||
      (item.drawbackExportNo || '').toLowerCase().includes(rawQuery) ||
      (item.drawbackReturnImportNo || '').toLowerCase().includes(rawQuery) ||
      (item.invoiceNumber || '').toLowerCase().includes(rawQuery) ||
      (item.vesselName || '').toLowerCase().includes(rawQuery) ||
      (item.warehouseLocation || '').toLowerCase().includes(rawQuery) ||
      (item.areaRemark || '').toLowerCase().includes(rawQuery) ||
      (item.type || '').toLowerCase().includes(rawQuery) ||
      (item.description || '').toLowerCase().includes(rawQuery) ||
      (item.exportDestination || '').toLowerCase().includes(rawQuery);

    // Fuzzy normalized match (e.g. A0100691117009 matches A010-0-6911-17009, or CBN1A001 matches CBN1A-001)
    const normalizedMatch = normalizedQuery.length >= 3 && (
      normalizeCode(item.customsDeclarationNumber).includes(normalizedQuery) ||
      normalizeCode(item.importCustomsNumber).includes(normalizedQuery) ||
      normalizeCode(item.exportCustomsNumber).includes(normalizedQuery) ||
      normalizeCode(item.drawbackTaxPaidImportNo).includes(normalizedQuery) ||
      normalizeCode(item.drawbackExportNo).includes(normalizedQuery) ||
      normalizeCode(item.drawbackReturnImportNo).includes(normalizedQuery) ||
      normalizeCode(item.shipmentOwner).includes(normalizedQuery) ||
      normalizeCode(item.itemNumber).includes(normalizedQuery) ||
      normalizeCode(item.serialNumber).includes(normalizedQuery) ||
      normalizeCode(item.hsCode).includes(normalizedQuery) ||
      normalizeCode(item.invoiceNumber).includes(normalizedQuery) ||
      normalizeCode(item.name).includes(normalizedQuery) ||
      normalizeCode(item.areaRemark).includes(normalizedQuery)
    );

    const matchQuery = directMatch || normalizedMatch;
    if (!matchQuery) return false;

    return matchStatusFilter && matchCategory && matchClassification;
  });

  // Group filteredItems by Declaration No.
  const groupedFilteredMap = new Map<
    string,
    {
      key: string;
      items: InventoryAsset[];
      owners: string[];
      totalUsd: number;
      assetCount: number;
      msCount: number;
      chemicalCount: number;
      vesselName?: string;
      invoiceNumber?: string;
    }
  >();
  for (const item of filteredItems) {
    const key = getItemDeclarationKey(item);
    const group = groupedFilteredMap.get(key) || {
      key,
      items: [],
      owners: [],
      totalUsd: 0,
      assetCount: 0,
      msCount: 0,
      chemicalCount: 0,
      vesselName: item.vesselName,
      invoiceNumber: item.invoiceNumber
    };
    group.items.push(item);
    const owner = (item.shipmentOwner || '').trim();
    if (owner && !group.owners.includes(owner)) group.owners.push(owner);
    group.totalUsd += Number(item.cifPriceUsd) || 0;
    if (item.classification === 'ms_spare_part') group.msCount += 1;
    else if (item.classification === 'chemical') group.chemicalCount += 1;
    else group.assetCount += 1;
    if (!group.vesselName && item.vesselName) group.vesselName = item.vesselName;
    if (!group.invoiceNumber && item.invoiceNumber) group.invoiceNumber = item.invoiceNumber;
    groupedFilteredMap.set(key, group);
  }
  const groupedFilteredList = Array.from(groupedFilteredMap.values());

  const totalOnHandCount = visibleBaseItems.filter(i => !isExportedItem(i)).length;
  const totalAssetCount = visibleBaseItems.filter(i => (i.classification || 'asset') === 'asset' && !isExportedItem(i)).length;
  const totalMsCount = visibleBaseItems.filter(i => i.classification === 'ms_spare_part' && !isExportedItem(i)).length;
  const chemicalItemsOnHand = visibleBaseItems.filter(i => i.classification === 'chemical' && !isExportedItem(i));
  const totalChemicalCount = chemicalItemsOnHand.length;
  const chemicalDryCount = chemicalItemsOnHand.filter(i => (i.chemicalForm || 'liquid_chemical') === 'dry_chemical').length;
  const chemicalLiquidCount = chemicalItemsOnHand.filter(i => (i.chemicalForm || 'liquid_chemical') === 'liquid_chemical').length;
  const chemicalDgCount = chemicalItemsOnHand.filter(i => (i.dangerousGoodsType || 'non_dangerous_goods') === 'dangerous_goods').length;
  const chemicalNonDgCount = chemicalItemsOnHand.filter(i => (i.dangerousGoodsType || 'non_dangerous_goods') === 'non_dangerous_goods').length;
  const totalExportedCount = visibleBaseItems.filter(i => isExportedItem(i)).length;
  const drawbackItemsAll = visibleBaseItems.filter(i => isDrawbackItem(i));
  const totalDrawbackCount = drawbackItemsAll.length;
  const drawbackTaxPaidCount = drawbackItemsAll.filter(i => getDrawbackMeta(i).resolvedStage === 'tax_paid_privilege').length;
  const drawbackExportedCount = drawbackItemsAll.filter(i => getDrawbackMeta(i).resolvedStage === 'exported_on_privilege').length;
  const drawbackReturnedCount = drawbackItemsAll.filter(i => getDrawbackMeta(i).resolvedStage === 'returned_to_thailand').length;
  const drawbackExpiringSoonCount = drawbackItemsAll.filter(i => getDrawbackMeta(i).isExpiringSoon).length;
  const drawbackExpiredCount = drawbackItemsAll.filter(i => getDrawbackMeta(i).isExpired).length;
  const assignedItemsAll = visibleBaseItems.filter(i => getItemAssignmentInfo(i).isAssigned);
  const assignedAcknowledgeCount = assignedItemsAll.filter(i => getItemAssignmentInfo(i).workStatus === 'acknowledge').length;
  const assignedInProgressCount = assignedItemsAll.filter(i => getItemAssignmentInfo(i).workStatus === 'in-progress').length;
  const assignedCompletedCount = assignedItemsAll.filter(i => getItemAssignmentInfo(i).workStatus === 'completed').length;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Top Header & Actions */}
      <div className="flex items-center justify-between flex-wrap gap-3 bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200 shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl font-black text-slate-900 uppercase tracking-tight leading-tight">
                Inventory &amp; Customs Clearance Registry
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 font-medium">
                Thai Customs (กศก.99/1), M&amp;S Spare Parts vs Fixed Assets, dimensions, weight, HS Code &amp; Export Dispatch
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`px-3 py-1.5 rounded-lg transition-all whitespace-nowrap cursor-pointer ${viewMode === 'grid' ? 'bg-white shadow-xs text-indigo-700' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Card View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg transition-all whitespace-nowrap cursor-pointer ${viewMode === 'table' ? 'bg-white shadow-xs text-indigo-700' : 'text-slate-500 hover:text-slate-800'}`}
            >
              Table View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`px-3 py-1.5 rounded-lg transition-all whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${viewMode === 'map' ? 'bg-indigo-600 shadow-xs text-white' : 'text-slate-600 hover:text-indigo-700'}`}
              title="Open Interactive Warehouse & Rack Floor-Plan Map"
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Warehouse Map{warehouseMaps.length > 0 ? ` (${warehouseMaps.length})` : ''}</span>
            </button>
          </div>

          {isSupervisorUser && (
            <>
              {/* Upload Import Customs Clearance (กศก.99/1 / CSV) */}
              <button
                onClick={() => setIsImportCustomsModalOpen(true)}
                className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-200 ring-2 ring-emerald-300/70 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                title="Upload and parse Thai Customs Declaration กศก.99/1 PDF or CSV/Excel manifest"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-100" />
                <span>Upload Import Clearance (กศก.99/1 / CSV)</span>
              </button>

              {/* Move Out to Export */}
              <button
                onClick={() => {
                  if (checkedItemIds.length === 0) {
                    showToast('Tip: You can check specific items to dispatch, or proceed to manifest export', 'info');
                  }
                  setIsExportCustomsModalOpen(true);
                }}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-blue-200 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                title="Move items out to Export"
              >
                <Send className="w-4 h-4 text-cyan-200" />
                <span>Move Out to Export {checkedItemIds.length > 0 ? `(${checkedItemIds.length})` : ''}</span>
              </button>

              {/* Register New Item */}
              <button
                onClick={handleOpenAdd}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Register New Item
              </button>

              {/* Customs & Inventory History */}
              <button
                type="button"
                onClick={handleOpenInventoryHistory}
                className="px-4 py-2.5 bg-gradient-to-r from-slate-700 to-slate-900 hover:from-slate-800 hover:to-slate-950 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-slate-200 flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                title="View Import & Export Customs Clearance History, Receiving Manifests, and PDF Evidence"
              >
                <History className="w-4 h-4 text-amber-300" />
                <span>History</span>
              </button>

              {/* Delete All Items & Old Data Logs (Admin Only) */}
              {isAdminUser && (
                <button
                  type="button"
                  onClick={handleClearAllInventoryAndLogs}
                  disabled={isBulkActionLoading}
                  className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-300 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="Delete all items in Inventory Registry and clear old system data logs (Admin only)"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete All Items & Logs</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Stats Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <div 
          onClick={() => {
            setClassificationFilter('on_hand');
            setAssignedStatusFilter('all');
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'on_hand' ? 'bg-indigo-50/60 border-indigo-500 ring-2 ring-indigo-200' : 'bg-white border-slate-200 hover:border-slate-300'}`}
          title="On-hand inventory in stock (excluding exported items)"
        >
          <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider block">Total Items On Hand</span>
          <span className="text-2xl font-black text-slate-900 mt-1 block">{totalOnHandCount}</span>
          <span className="text-[10px] font-bold text-slate-400 mt-0.5 block">Excl. {totalExportedCount} exported</span>
        </div>

        <div 
          onClick={() => setClassificationFilter('asset')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'asset' ? 'bg-indigo-100/80 border-indigo-600 ring-2 ring-indigo-300' : 'bg-white border-slate-200 hover:border-indigo-200'}`}
        >
          <span className="text-[10px] font-black uppercase text-indigo-700 tracking-wider block flex items-center gap-1">
            <Box className="w-3 h-3 text-indigo-600" /> Capital Assets
          </span>
          <span className="text-2xl font-black text-indigo-900 mt-1 block">{totalAssetCount}</span>
        </div>

        <div 
          onClick={() => setClassificationFilter('ms_spare_part')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'ms_spare_part' ? 'bg-emerald-100/80 border-emerald-600 ring-2 ring-emerald-300' : 'bg-white border-slate-200 hover:border-emerald-200'}`}
        >
          <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider block flex items-center gap-1">
            <Layers className="w-3 h-3 text-emerald-600" /> M&S Spare Parts
          </span>
          <span className="text-2xl font-black text-emerald-900 mt-1 block">{totalMsCount}</span>
        </div>

        <div 
          onClick={() => {
            setClassificationFilter('chemical');
            setAssignedStatusFilter('all');
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'chemical' ? 'bg-purple-100/80 border-purple-600 ring-2 ring-purple-300' : 'bg-white border-slate-200 hover:border-purple-200'}`}
          title="Chemicals: Dry vs Liquid & Dangerous Goods vs Non-Dangerous Goods"
        >
          <span className="text-[10px] font-black uppercase text-purple-700 tracking-wider block flex items-center gap-1">
            <FlaskConical className="w-3 h-3 text-purple-600" /> Chemicals
          </span>
          <span className="text-2xl font-black text-purple-900 mt-1 block">{totalChemicalCount}</span>
          <span className="text-[10px] font-bold text-purple-600 mt-0.5 block">DG: {chemicalDgCount} • Non-DG: {chemicalNonDgCount}</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-black uppercase text-emerald-600 tracking-wider block">Available</span>
          <span className="text-2xl font-black text-emerald-700 mt-1 block">
            {items.filter(i => !isExportedItem(i) && i.status === 'available').length}
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-[10px] font-black uppercase text-amber-600 tracking-wider block">Customs Hold</span>
          <span className="text-2xl font-black text-amber-700 mt-1 block">
            {items.filter(i => !isExportedItem(i) && i.status === 'customs-hold').length}
          </span>
        </div>

        <div 
          onClick={() => {
            setClassificationFilter('drawback');
            setDrawbackStageFilter('all');
            setAssignedStatusFilter('all');
          }}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'drawback' ? 'bg-violet-100/80 border-violet-600 ring-2 ring-violet-300' : 'bg-white border-slate-200 hover:border-violet-200'}`}
          title="Free Zone 12-Month Tax-Paid Drawback Privilege Tracking"
        >
          <span className="text-[10px] font-black uppercase text-violet-700 tracking-wider block flex items-center gap-1">
            <RotateCcw className="w-3 h-3 text-violet-600" /> Drawback (12M)
          </span>
          <span className="text-2xl font-black text-violet-900 mt-1 block">{totalDrawbackCount}</span>
          <span className="text-[10px] font-bold text-violet-600 mt-0.5 block">
            Out: {drawbackExportedCount} • Ret: {drawbackReturnedCount}
          </span>
        </div>

        <div 
          onClick={() => setClassificationFilter('exported')}
          className={`p-4 rounded-2xl border transition-all cursor-pointer shadow-xs ${classificationFilter === 'exported' ? 'bg-blue-100/80 border-blue-600 ring-2 ring-blue-300' : 'bg-white border-slate-200 hover:border-blue-200'}`}
        >
          <span className="text-[10px] font-black uppercase text-blue-600 tracking-wider block flex items-center gap-1">
            <Send className="w-3 h-3 text-blue-600" /> Exported Out
          </span>
          <span className="text-2xl font-black text-blue-800 mt-1 block">{totalExportedCount}</span>
        </div>
      </div>

      {/* Filter and Search Bar with Classification Tabs */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3 shadow-xs">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          {/* Classification Filter Tabs */}
          <div className="flex flex-wrap gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              onClick={() => {
                setClassificationFilter('all');
                setAssignedStatusFilter('all');
                setDrawbackStageFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${classificationFilter === 'all' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
            >
              All Registry ({visibleBaseItems.length})
            </button>
            <button
              onClick={() => {
                setClassificationFilter('on_hand');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'on_hand' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-700 hover:bg-white/70'}`}
            >
              <Warehouse className="w-3.5 h-3.5" />
              <span>On Hand ({totalOnHandCount})</span>
            </button>
            <button
              onClick={() => {
                setClassificationFilter('asset');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'asset' ? 'bg-indigo-600 text-white shadow-xs' : 'text-indigo-700 hover:bg-indigo-50'}`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>Assets ({totalAssetCount})</span>
            </button>
            <button
              onClick={() => {
                setClassificationFilter('ms_spare_part');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'ms_spare_part' ? 'bg-emerald-600 text-white shadow-xs' : 'text-emerald-700 hover:bg-emerald-50'}`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>M&S Spare Parts ({totalMsCount})</span>
            </button>
            <button
              onClick={() => {
                setClassificationFilter('chemical');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'chemical' ? 'bg-purple-600 text-white shadow-xs' : 'text-purple-700 hover:bg-purple-50'}`}
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span>Chemical ({totalChemicalCount})</span>
            </button>
            <button
              onClick={() => setClassificationFilter('assigned_worker')}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'assigned_worker' ? 'bg-amber-600 text-white shadow-xs' : 'text-amber-800 hover:bg-amber-50'}`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Assigned to Worker ({assignedItemsAll.length})</span>
            </button>
            <button
              onClick={() => {
                setClassificationFilter('drawback');
                setDrawbackStageFilter('all');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'drawback' ? 'bg-violet-600 text-white shadow-xs' : 'text-violet-700 hover:bg-violet-50'}`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Drawback 12M ({totalDrawbackCount})</span>
            </button>
            <button
              onClick={() => {
                setClassificationFilter('exported');
                setAssignedStatusFilter('all');
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${classificationFilter === 'exported' ? 'bg-blue-600 text-white shadow-xs' : 'text-blue-700 hover:bg-blue-50'}`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Exported ({totalExportedCount})</span>
            </button>
          </div>

          <div className="flex items-center gap-3 flex-wrap text-xs">
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="available">Available</option>
                <option value="in-use">In-Use</option>
                <option value="in-transit">In Transit</option>
                <option value="customs-hold">Customs Hold</option>
                <option value="drawback">Drawback (12M Tax-Paid Privilege)</option>
                <option value="exported">Exported Out</option>
                <option value="maintenance">Maintenance</option>
                <option value="retired">Retired</option>
              </select>
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-700 outline-none"
            >
              <option value="all">All Categories</option>
              <option value="Equipment">Equipment</option>
              <option value="Tool">Tool</option>
              <option value="Machinery">Machinery</option>
              <option value="Vehicle">Vehicle</option>
              <option value="Chemical / Hazardous">Chemical / Hazardous</option>
              <option value="Electrical / Instrumentation">Electrical / Instrumentation</option>
              <option value="Spare Parts">Spare Parts</option>
            </select>

            <button
              type="button"
              onClick={() => setGroupByDeclaration((prev) => !prev)}
              className={`px-3 py-2 rounded-xl border text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                groupByDeclaration
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
              title="Group items cleanly by Declaration No. and Shipment Owner"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{groupByDeclaration ? 'Grouped by Declaration' : 'Group by Declaration'}</span>
            </button>
          </div>
        </div>

        {/* Chemical Mode Sub-Filters: Dry vs Liquid & Dangerous Goods vs Non-Dangerous Goods */}
        {classificationFilter === 'chemical' && (
          <div className="flex items-center justify-between gap-3 flex-wrap bg-purple-50/80 border border-purple-200 rounded-xl px-3 py-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 flex items-center gap-1 mr-1">
                <FlaskConical className="w-3.5 h-3.5 text-purple-700" />
                Chemical Form (ประเภท):
              </span>
              <button
                type="button"
                onClick={() => setChemicalFormFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  chemicalFormFilter === 'all'
                    ? 'bg-purple-800 text-white border-purple-800 shadow-xs'
                    : 'bg-white text-purple-800 border-purple-200 hover:bg-purple-50'
                }`}
              >
                All ({totalChemicalCount})
              </button>
              <button
                type="button"
                onClick={() => setChemicalFormFilter('dry_chemical')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  chemicalFormFilter === 'dry_chemical'
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                }`}
              >
                <Box className="w-3 h-3" />
                <span>Dry Chemical ({chemicalDryCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setChemicalFormFilter('liquid_chemical')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  chemicalFormFilter === 'liquid_chemical'
                    ? 'bg-cyan-600 text-white border-cyan-600 shadow-xs'
                    : 'bg-white text-cyan-800 border-cyan-300 hover:bg-cyan-50'
                }`}
              >
                <Droplets className="w-3 h-3" />
                <span>Liquid Chemical ({chemicalLiquidCount})</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 flex items-center gap-1 mr-1">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                Goods Class (ชนิด):
              </span>
              <button
                type="button"
                onClick={() => setChemicalDgFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  chemicalDgFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All ({totalChemicalCount})
              </button>
              <button
                type="button"
                onClick={() => setChemicalDgFilter('dangerous_goods')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  chemicalDgFilter === 'dangerous_goods'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Dangerous Goods ({chemicalDgCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setChemicalDgFilter('non_dangerous_goods')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  chemicalDgFilter === 'non_dangerous_goods'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>Non-Dangerous Goods ({chemicalNonDgCount})</span>
              </button>
            </div>
          </div>
        )}

        {/* Worker Assignment Workflow Status Bar (shown when Assigned to Worker tab is active) */}
        {classificationFilter === 'assigned_worker' && (
          <div className="flex items-center justify-between gap-2 flex-wrap bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-900 flex items-center gap-1 mr-1">
                <UserCheck className="w-3.5 h-3.5 text-amber-700" />
                Worker Job Status:
              </span>
              <button
                type="button"
                onClick={() => setAssignedStatusFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  assignedStatusFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Assigned ({assignedItemsAll.length})
              </button>
              <button
                type="button"
                onClick={() => setAssignedStatusFilter('acknowledge')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  assignedStatusFilter === 'acknowledge'
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                }`}
              >
                <Clock className="w-3 h-3" />
                <span>Acknowledge ({assignedAcknowledgeCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setAssignedStatusFilter('in-progress')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  assignedStatusFilter === 'in-progress'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-indigo-800 border-indigo-300 hover:bg-indigo-50'
                }`}
              >
                <RefreshCw className="w-3 h-3" />
                <span>In-Progress ({assignedInProgressCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setAssignedStatusFilter('completed')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border flex items-center gap-1 ${
                  assignedStatusFilter === 'completed'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Completed ({assignedCompletedCount})</span>
              </button>
            </div>
            <span className="text-[10px] font-bold text-amber-800">
              Separating items assigned to workers for physical check &amp; warehouse tasks
            </span>
          </div>
        )}

        {/* Free Zone 12-Month Drawback Tax-Paid Privilege Tracker Sub-Bar */}
        {(classificationFilter === 'drawback' || statusFilter === 'drawback') && (
          <div className="flex items-center justify-between gap-2.5 flex-wrap bg-violet-50/90 border border-violet-200 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-violet-950 flex items-center gap-1 mr-1">
                <RotateCcw className="w-3.5 h-3.5 text-violet-700" />
                12M Drawback Stage:
              </span>
              <button
                type="button"
                onClick={() => setDrawbackStageFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  drawbackStageFilter === 'all'
                    ? 'bg-violet-800 text-white border-violet-800 shadow-xs'
                    : 'bg-white text-violet-800 border-violet-200 hover:bg-violet-100'
                }`}
              >
                All Drawback ({totalDrawbackCount})
              </button>
              <button
                type="button"
                onClick={() => setDrawbackStageFilter('tax_paid_privilege')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  drawbackStageFilter === 'tax_paid_privilege'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-white text-indigo-800 border-indigo-200 hover:bg-indigo-50'
                }`}
              >
                Tax-Paid Ready ({drawbackTaxPaidCount})
              </button>
              <button
                type="button"
                onClick={() => setDrawbackStageFilter('exported_on_privilege')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  drawbackStageFilter === 'exported_on_privilege'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-blue-800 border-blue-200 hover:bg-blue-50'
                }`}
              >
                Exported Using Privilege ({drawbackExportedCount})
              </button>
              <button
                type="button"
                onClick={() => setDrawbackStageFilter('returned_to_thailand')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                  drawbackStageFilter === 'returned_to_thailand'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                }`}
              >
                Returned to Thailand • Tax-Free ({drawbackReturnedCount})
              </button>
              {(drawbackExpiringSoonCount > 0 || drawbackExpiredCount > 0) && (
                <>
                  <button
                    type="button"
                    onClick={() => setDrawbackStageFilter('expiring_soon')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                      drawbackStageFilter === 'expiring_soon'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                    }`}
                  >
                    Expiring ≤30d ({drawbackExpiringSoonCount})
                  </button>
                  {drawbackExpiredCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setDrawbackStageFilter('expired')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer border ${
                        drawbackStageFilter === 'expired'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                          : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                      }`}
                    >
                      Expired ({drawbackExpiredCount})
                    </button>
                  )}
                </>
              )}
            </div>
            <span className="text-[10px] font-bold text-violet-900">
              Free Zone items with import tax paid qualify for 12-month export &amp; tax-free back-load return to Thailand
            </span>
          </div>
        )}

        {/* Declaration No. & Shipment Owner Separation Chips */}
        {declarationSummaryList.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1 pb-1 border-t border-slate-100">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1">
              Declaration Groups:
            </span>
            <button
              type="button"
              onClick={() => setSelectedDeclarationFilter('all')}
              className={`px-3 py-1 rounded-xl text-[11px] font-black transition-all cursor-pointer border ${
                selectedDeclarationFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              All Declarations ({visibleBaseItems.length})
            </button>
            {declarationSummaryList.map((dec) => {
              const isActive = selectedDeclarationFilter === dec.key;
              return (
                <button
                  key={dec.key}
                  type="button"
                  onClick={() =>
                    setSelectedDeclarationFilter((prev) => (prev === dec.key ? 'all' : dec.key))
                  }
                  className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white hover:bg-indigo-50 text-slate-800 border-slate-200'
                  }`}
                >
                  <span className="font-mono font-black">{dec.key}</span>
                  {dec.owners.length > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-black ${
                        isActive
                          ? 'bg-emerald-400/20 text-emerald-100'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      Owner: {dec.owners.join(', ')}
                    </span>
                  )}
                  <span
                    className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {dec.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Search input & Selection / Bulk Delete actions */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <div className="relative flex-1 min-w-0 sm:min-w-[260px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by item #, owner name, serial #, declaration (A010-0-6911-16936), HS Code, area remark..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 rounded-md hover:bg-slate-200/70 transition-colors"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {filteredItems.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const allFilteredSelected =
                    filteredItems.length > 0 &&
                    filteredItems.every(i => checkedItemIds.includes(i.id));
                  if (allFilteredSelected) {
                    setCheckedItemIds([]);
                  } else {
                    setCheckedItemIds(filteredItems.map(i => i.id));
                  }
                }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {filteredItems.every(i => checkedItemIds.includes(i.id)) ? (
                  <>
                    <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Deselect All</span>
                  </>
                ) : (
                  <>
                    <Square className="w-3.5 h-3.5 text-slate-500" />
                    <span>Select All ({filteredItems.length})</span>
                  </>
                )}
              </button>

              {isAdminUser && checkedItemIds.length === 0 && (
                <button
                  type="button"
                  onClick={handleDeleteVisibleList}
                  disabled={isBulkActionLoading}
                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Delete all items currently shown in the list (Admin only)"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>Delete List ({filteredItems.length})</span>
                </button>
              )}
            </div>
          )}

          {checkedItemIds.length > 0 && (
            <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl text-xs animate-in fade-in flex-wrap">
              <span className="font-bold text-indigo-900">{checkedItemIds.length} selected:</span>
              {isSupervisorUser && (
                <div className="flex items-center gap-1.5 bg-white border border-indigo-200 rounded-lg px-2 py-0.5">
                  <UserCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <select
                    value={batchWorkerUid}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setBatchWorkerUid(uid);
                      const found = workers.find(w => w.uid === uid);
                      if (found) setBatchWorkerName(found.name);
                    }}
                    className="text-[11px] font-bold text-slate-700 bg-transparent outline-none max-w-[140px]"
                  >
                    <option value="">Assign Worker...</option>
                    {workers.map(w => (
                      <option key={w.uid} value={w.uid}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Or name..."
                    value={batchWorkerName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBatchWorkerName(val);
                      const found = workers.find(w => w.name.toLowerCase() === val.trim().toLowerCase());
                      setBatchWorkerUid(found ? found.uid : '');
                    }}
                    className="text-[11px] font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 w-24 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleBatchAssignWorker}
                    disabled={isBulkActionLoading || !batchWorkerName.trim()}
                    className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded text-[10px] font-black uppercase disabled:opacity-50 cursor-pointer"
                  >
                    Confirm
                  </button>
                </div>
              )}
              {isSupervisorUser && (
                <button
                  type="button"
                  onClick={() => {
                    const selectedAssets = items.filter((i) => checkedItemIds.includes(i.id));
                    handleOpenDrawbackModal(selectedAssets);
                  }}
                  className="px-2.5 py-1 bg-violet-600 hover:bg-violet-700 text-white rounded-lg font-bold flex items-center gap-1 text-[11px] cursor-pointer"
                  title="Track 12-month Free Zone Tax-Paid Drawback & Back-load Return Clearance"
                >
                  <RotateCcw className="w-3 h-3" /> Drawback (12M)
                </button>
              )}
              {isSupervisorUser && (
                <button
                  type="button"
                  onClick={() => {
                    setMapPreselectItemIds([...checkedItemIds]);
                    setViewMode('map');
                  }}
                  className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold flex items-center gap-1 text-[11px] cursor-pointer"
                  title="Assign checked items to a Warehouse & Rack/Row on the Floor Map"
                >
                  <MapIcon className="w-3 h-3" /> Place on Map
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsExportCustomsModalOpen(true)}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold flex items-center gap-1 text-[11px] cursor-pointer"
              >
                <Send className="w-3 h-3" /> Move to Export
              </button>
              {isAdminUser && (
                <button
                  type="button"
                  onClick={handleBatchCutOut}
                  disabled={isBulkActionLoading}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-black flex items-center gap-1.5 text-[11px] shadow-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="Delete selected items (Admin only)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isBulkActionLoading ? 'Deleting...' : `Delete Selected (${checkedItemIds.length})`}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCheckedItemIds([])}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Import Customs Entry Match Notification & Cross-Classification Switcher */}
        {isCustomsDeclarationSearch && (
          <div className="p-3.5 bg-gradient-to-r from-emerald-50 via-teal-50 to-indigo-50 border-2 border-emerald-300 rounded-2xl flex items-center justify-between gap-3 flex-wrap shadow-xs animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-black shadow-xs shrink-0">
                <FileCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black text-emerald-950 uppercase tracking-wide">
                    Import Entry Match: {declarationMatches[0]?.customsDeclarationNumber || declarationMatches[0]?.importCustomsNumber || searchTerm}
                  </span>
                  <span className="text-[11px] font-mono font-bold bg-emerald-200 text-emerald-900 px-2.5 py-0.5 rounded-full">
                    {declarationMatches.length} items found in this entry
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                  Declaration includes {declarationMatches.filter(i => (i.classification || 'asset') === 'asset').length} Capital Assets, {declarationMatches.filter(i => i.classification === 'ms_spare_part').length} M&S Spare Parts, and {declarationMatches.filter(i => i.classification === 'chemical').length} Chemicals
                  {classificationFilter !== 'all' && (
                    <span className="ml-1 text-amber-700 font-bold">
                      • Currently showing {filteredItems.length} items (filtered by tab)
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 text-xs font-bold flex-wrap">
              <button
                type="button"
                onClick={() => setClassificationFilter('all')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  classificationFilter === 'all'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                }`}
              >
                Show All {declarationMatches.length} Items
              </button>
              <button
                type="button"
                onClick={() => setClassificationFilter('asset')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  classificationFilter === 'asset'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200'
                }`}
              >
                Assets ({declarationMatches.filter(i => (i.classification || 'asset') === 'asset').length})
              </button>
              <button
                type="button"
                onClick={() => setClassificationFilter('ms_spare_part')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  classificationFilter === 'ms_spare_part'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'bg-white hover:bg-teal-50 text-teal-800 border border-teal-200'
                }`}
              >
                M&S Spare Parts ({declarationMatches.filter(i => i.classification === 'ms_spare_part').length})
              </button>
              <button
                type="button"
                onClick={() => setClassificationFilter('chemical')}
                className={`px-3 py-1.5 rounded-xl transition-all cursor-pointer ${
                  classificationFilter === 'chemical'
                    ? 'bg-purple-600 text-white shadow-xs'
                    : 'bg-white hover:bg-purple-50 text-purple-800 border border-purple-200'
                }`}
              >
                Chemical ({declarationMatches.filter(i => i.classification === 'chemical').length})
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Items Display: Interactive Warehouse Map OR Grid View OR Table View */}
      {viewMode === 'map' ? (
        <WarehouseMapManager
          warehouseMaps={warehouseMaps}
          items={visibleBaseItems}
          isSupervisorUser={isSupervisorUser}
          currentUser={currentUser}
          initialFocusWarehouseId={mapFocusWarehouseId}
          initialFocusZoneId={mapFocusZoneId}
          initialPreselectedItemIds={mapPreselectItemIds}
          onClearInitialPreselection={() => setMapPreselectItemIds([])}
          onInspectItemInRegistry={(targetItem) => {
            setSearchTerm(targetItem.itemNumber || targetItem.name);
            setClassificationFilter('all');
            setViewMode('grid');
          }}
          showToast={showToast}
        />
      ) : viewMode === 'grid' ? (() => {
        const gridBody = (
        <div className="space-y-6">
          {(groupByDeclaration && groupedFilteredList.length > 0
            ? groupedFilteredList
            : filteredItems.length > 0
            ? [
                {
                  key: '__flat__',
                  items: filteredItems,
                  owners: [] as string[],
                  totalUsd: 0,
                  assetCount: 0,
                  msCount: 0,
                  chemicalCount: 0,
                  vesselName: undefined,
                  invoiceNumber: undefined
                }
              ]
            : []
          ).map((group) => {
            const isGroupedSection = group.key !== '__flat__';
            const isCollapsed = isGroupedSection && Boolean(collapsedDeclarations[group.key]);
            const allGroupChecked =
              group.items.length > 0 && group.items.every((g) => checkedItemIds.includes(g.id));
            const isEditingOwner = editingGroupOwnerKey === group.key;

            return (
              <div
                key={group.key}
                className={
                  isGroupedSection
                    ? 'bg-slate-50/70 rounded-3xl border-2 border-indigo-200/80 overflow-hidden shadow-xs'
                    : ''
                }
              >
                {isGroupedSection && (
                  <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-950 text-white p-4 px-5 flex items-center justify-between gap-3 flex-wrap border-b border-indigo-800">
                    <div className="flex items-center gap-3 flex-wrap min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedDeclarations((prev) => ({
                            ...prev,
                            [group.key]: !prev[group.key]
                          }))
                        }
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                        title={isCollapsed ? 'Expand Declaration Group' : 'Collapse Declaration Group'}
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>

                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-black uppercase tracking-widest text-cyan-300">
                            Declaration No.
                          </span>
                          <span className="font-mono font-black text-sm text-white bg-indigo-600/70 border border-indigo-400/50 px-2.5 py-0.5 rounded-lg">
                            {group.key}
                          </span>
                          <span className="text-[11px] font-bold text-slate-200 bg-white/10 px-2 py-0.5 rounded-md">
                            {group.items.length} item{group.items.length > 1 ? 's' : ''} ({group.assetCount} Assets • {group.msCount} M&amp;S{group.chemicalCount > 0 ? ` • ${group.chemicalCount} Chemical` : ''})
                          </span>
                          {group.totalUsd > 0 && (
                            <span className="text-[11px] font-mono font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                              CIF ${group.totalUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </div>
                        {(group.invoiceNumber || group.vesselName) && (
                          <p className="text-[11px] text-slate-300 mt-0.5">
                            {group.invoiceNumber ? `Inv/B/L: ${group.invoiceNumber}` : ''}
                            {group.invoiceNumber && group.vesselName ? ' • ' : ''}
                            {group.vesselName ? `Vessel: ${group.vesselName}` : ''}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Shipment Owner Name Input & Group Controls */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {isEditingOwner ? (
                        <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-emerald-400 shadow-sm">
                          <User className="w-3.5 h-3.5 text-emerald-600 ml-1 shrink-0" />
                          <input
                            type="text"
                            placeholder="Type shipment owner name..."
                            value={editingGroupOwnerValue}
                            onChange={(e) => setEditingGroupOwnerValue(e.target.value)}
                            className="text-xs font-bold text-slate-900 bg-transparent outline-none px-1.5 py-0.5 w-44"
                          />
                          <button
                            type="button"
                            disabled={isBulkActionLoading}
                            onClick={() =>
                              handleSaveGroupOwner(group.key, group.items, editingGroupOwnerValue)
                            }
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase cursor-pointer disabled:opacity-50"
                          >
                            Save Owner
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGroupOwnerKey(null);
                              setEditingGroupOwnerValue('');
                            }}
                            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 rounded-xl">
                          <User className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                          <span className="text-xs font-black text-emerald-100">
                            Owner: {group.owners.length > 0 ? group.owners.join(', ') : 'Not Set'}
                          </span>
                          {isSupervisorUser && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGroupOwnerKey(group.key);
                                setEditingGroupOwnerValue(group.owners[0] || '');
                              }}
                              className="ml-1 px-2 py-0.5 bg-white/15 hover:bg-white/25 text-white rounded-md text-[10px] font-black uppercase cursor-pointer"
                            >
                              {group.owners.length > 0 ? 'Edit' : 'Type Owner'}
                            </button>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isLoadingEvidencePdf === group.key}
                        onClick={() => {
                          const refItem = group.items.find((x) => x.customsPdfDocId || x.customsPdfUrl) || group.items[0];
                          handleViewEvidencePdf({
                            key: group.key,
                            declarationNo: group.key,
                            docId: refItem?.customsPdfDocId,
                            staticUrl: refItem?.customsPdfUrl,
                            fileName: refItem?.customsPdfFileName
                          });
                        }}
                        className="px-2.5 py-1.5 bg-rose-500/20 hover:bg-rose-500/35 text-rose-100 border border-rose-400/40 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title={`View stored Import กศก.99/1 PDF for ${group.key}`}
                      >
                        <Eye className="w-3.5 h-3.5 text-rose-300" />
                        <span>View กศก.99/1 PDF</span>
                      </button>

                      <button
                        type="button"
                        disabled={isLoadingEvidencePdf === group.key}
                        onClick={() => {
                          const refItem = group.items.find((x) => x.customsPdfDocId || x.customsPdfUrl) || group.items[0];
                          handleDownloadEvidencePdf({
                            key: group.key,
                            declarationNo: group.key,
                            docId: refItem?.customsPdfDocId,
                            staticUrl: refItem?.customsPdfUrl,
                            fileName: refItem?.customsPdfFileName
                          });
                        }}
                        className="px-2.5 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-100 border border-emerald-400/40 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title={`Download Import กศก.99/1 PDF to declare for export`}
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-300" />
                        <span>Download PDF</span>
                      </button>

                      {isSupervisorUser && (
                        <label
                          className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          title={`Attach or replace Import กศก.99/1 PDF evidence for ${group.key}`}
                        >
                          <Upload className="w-3.5 h-3.5 text-amber-300" />
                          <span>Attach PDF</span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleAttachPdfToGroup(group.key, group.items, file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const groupIds = group.items.map((g) => g.id);
                          if (allGroupChecked) {
                            setCheckedItemIds((prev) => prev.filter((id) => !groupIds.includes(id)));
                          } else {
                            setCheckedItemIds((prev) => Array.from(new Set([...prev, ...groupIds])));
                          }
                        }}
                        className="px-2.5 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {allGroupChecked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-cyan-300" />
                        ) : (
                          <Square className="w-3.5 h-3.5" />
                        )}
                        <span>{allGroupChecked ? 'Deselect Group' : 'Select Group'}</span>
                      </button>

                      {isAdminUser && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDeclarationGroup(group.key, group.items)}
                          disabled={isBulkActionLoading}
                          className="px-2.5 py-1.5 bg-rose-600/80 hover:bg-rose-600 text-white rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          title={`Delete only items in Declaration ${group.key} (Admin only)`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Group</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {!isCollapsed && (
                  <div
                    className={
                      isGroupedSection
                        ? 'p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4'
                        : 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4'
                    }
                  >
                    {group.items.map((item) => {
                      const isSelected = selectedItemIds.includes(item.id);
                      const isChecked = checkedItemIds.includes(item.id);
                      const isMs = item.classification === 'ms_spare_part';
                      const isChemical = item.classification === 'chemical';
                      const isDryChem = (item.chemicalForm || 'liquid_chemical') === 'dry_chemical';
                      const isDgChem = (item.dangerousGoodsType || 'non_dangerous_goods') === 'dangerous_goods';
                      const cardPhotos = getAssetPhotos(item);
                      const canEditItemPhotos = canUserEditPhysicalCheck(item);

                      return (
              <div
                key={item.id}
                className={`bg-white rounded-3xl border-2 transition-all overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-md ${
                  isChecked
                    ? 'border-indigo-600 ring-2 ring-indigo-200'
                    : isSelected
                    ? 'border-cyan-500 ring-2 ring-cyan-200'
                    : 'border-slate-200'
                }`}
              >
                <div>
                  {/* Photo & Header (Supports up to 4 photos + Tap to Zoom/Move + Direct Camera Snap) */}
                  <div className="bg-slate-100 border-b border-slate-200">
                    <div className="relative h-44 flex items-center justify-center overflow-hidden">
                      {cardPhotos.length > 0 ? (
                        <img
                          src={cardPhotos[0]}
                          alt={item.name}
                          className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-300"
                          onClick={() =>
                            setPhotoViewer({
                              photos: cardPhotos,
                              index: 0,
                              title: `${item.itemNumber || item.id} — ${item.name}`
                            })
                          }
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-slate-400 gap-1">
                          <Package className="w-10 h-10 stroke-[1.5]" />
                          <span className="text-[10px] font-bold uppercase tracking-wider">No Photo (0/{MAX_INVENTORY_PHOTOS})</span>
                        </div>
                      )}

                      {/* Checkbox for Batch Actions & Export */}
                      <div className="absolute top-3 left-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => handleToggleCheck(item.id, e)}
                          className={`w-6 h-6 rounded-lg flex items-center justify-center transition-all shadow-md ${
                            isChecked 
                              ? 'bg-indigo-600 text-white' 
                              : 'bg-white/90 text-slate-400 hover:text-slate-800'
                          }`}
                          title={isChecked ? 'Deselect item' : 'Select item for Export or Batch action'}
                        >
                          {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                        </button>

                        {/* Status Badge */}
                        <span
                          className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg shadow-sm border backdrop-blur-md ${
                            item.status === 'available'
                              ? 'bg-emerald-500/90 text-white border-emerald-400'
                              : item.status === 'in-use'
                              ? 'bg-indigo-600/90 text-white border-indigo-500'
                              : item.status === 'drawback'
                              ? 'bg-violet-600/95 text-white border-violet-400'
                              : item.status === 'exported'
                              ? 'bg-blue-600/90 text-white border-blue-500'
                              : item.status === 'in-transit'
                              ? 'bg-cyan-600/90 text-white border-cyan-500'
                              : item.status === 'customs-hold'
                              ? 'bg-amber-500/90 text-white border-amber-400'
                              : 'bg-rose-500/90 text-white border-rose-400'
                          }`}
                        >
                          {item.status === 'drawback' ? 'DRAWBACK 12M' : item.status}
                        </span>
                      </div>

                      {/* QR Code Action Button */}
                      <button
                        type="button"
                        onClick={() => setSelectedQrItem(item)}
                        className="absolute top-3 right-3 p-2 bg-white/90 hover:bg-white text-slate-800 rounded-xl shadow-md transition-all hover:scale-105 cursor-pointer"
                        title="View & Print Barcode / QR Label"
                      >
                        <QrCode className="w-4 h-4 text-indigo-700" />
                      </button>

                      {/* Bottom Photo Controls: Zoom, Download & Quick Snap (Max 4 Photos) */}
                      <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-1.5 pointer-events-none flex-wrap">
                        {cardPhotos.length > 0 ? (
                          <div className="pointer-events-auto flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setPhotoViewer({
                                  photos: cardPhotos,
                                  index: 0,
                                  title: `${item.itemNumber || item.id} — ${item.name}`
                                })
                              }
                              className="px-2.5 py-1 bg-slate-900/80 hover:bg-slate-900 text-white rounded-lg text-[10px] font-black flex items-center gap-1 shadow-md cursor-pointer"
                              title="Open Zoom In / Zoom Out & Move Photo Viewer"
                            >
                              <ZoomIn className="w-3 h-3 text-cyan-300" />
                              <span>Zoom • {cardPhotos.length}/{MAX_INVENTORY_PHOTOS}</span>
                            </button>
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const ok = await downloadAssetPhoto(
                                  cardPhotos[0],
                                  `${item.itemNumber || item.id}_${item.name}_1`
                                );
                                if (ok) {
                                  showToast(`Downloaded photo 1 for ${item.itemNumber || item.name}`, 'success');
                                }
                              }}
                              className="px-2 py-1 bg-emerald-600/95 hover:bg-emerald-700 active:scale-95 text-white rounded-lg text-[10px] font-black flex items-center gap-1 shadow-md cursor-pointer"
                              title="Download picture to mobile/device"
                            >
                              <Download className="w-3 h-3" />
                              <span>Save</span>
                            </button>
                          </div>
                        ) : (
                          <span />
                        )}

                        {canEditItemPhotos && cardPhotos.length < MAX_INVENTORY_PHOTOS && (
                          <label
                            className="pointer-events-auto px-2.5 py-1 bg-indigo-600/95 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black flex items-center gap-1 shadow-md cursor-pointer active:scale-95"
                            title={`Take / add photo (${cardPhotos.length}/${MAX_INVENTORY_PHOTOS})`}
                          >
                            <Camera className="w-3 h-3" />
                            <span>
                              {uploadingCardPhotoId === item.id
                                ? 'Saving...'
                                : `Snap (${cardPhotos.length}/${MAX_INVENTORY_PHOTOS})`}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => handleQuickCardPhotoUpload(item, e)}
                              disabled={uploadingCardPhotoId === item.id}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    </div>

                    {/* Up to 4 Photo Thumbnails Bar */}
                    {cardPhotos.length > 0 && (
                      <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 flex items-center gap-2 overflow-x-auto">
                        {cardPhotos.map((src, pIdx) => (
                          <div key={pIdx} className="relative w-11 h-11 rounded-lg overflow-hidden border border-slate-300 shrink-0 group">
                            <img
                              src={src}
                              alt={`${item.name} #${pIdx + 1}`}
                              onClick={() =>
                                setPhotoViewer({
                                  photos: cardPhotos,
                                  index: pIdx,
                                  title: `${item.itemNumber || item.id} — ${item.name}`
                                })
                              }
                              className="w-full h-full object-cover cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const ok = await downloadAssetPhoto(
                                  src,
                                  `${item.itemNumber || item.id}_${item.name}_${pIdx + 1}`
                                );
                                if (ok) {
                                  showToast(`Downloaded photo ${pIdx + 1} for ${item.itemNumber || item.name}`, 'success');
                                }
                              }}
                              className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-emerald-600/95 hover:bg-emerald-700 text-white flex items-center justify-center shadow-sm cursor-pointer active:scale-95"
                              title={`Download photo #${pIdx + 1}`}
                            >
                              <Download className="w-2.5 h-2.5" />
                            </button>
                            {canEditItemPhotos && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveCardPhoto(item, pIdx);
                                }}
                                disabled={uploadingCardPhotoId === item.id}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600/90 text-white flex items-center justify-center opacity-90 hover:opacity-100 cursor-pointer"
                                title="Delete photo"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        {canEditItemPhotos && cardPhotos.length < MAX_INVENTORY_PHOTOS && (
                          <label
                            className="w-11 h-11 rounded-lg border-2 border-dashed border-indigo-300 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 flex flex-col items-center justify-center shrink-0 cursor-pointer"
                            title="Add photo from gallery or camera"
                          >
                            <Plus className="w-4 h-4" />
                            <span className="text-[8px] font-black">{cardPhotos.length}/{MAX_INVENTORY_PHOTOS}</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={(e) => handleQuickCardPhotoUpload(item, e)}
                              disabled={uploadingCardPhotoId === item.id}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Body Content - Clearly arranged line by line for maximum readability */}
                  <div className="p-3.5 sm:p-5 space-y-3 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-mono font-black text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200 shadow-2xs">
                            {item.itemNumber || item.id}
                          </span>

                          {item.serialNumber && (
                            <span className="text-[10px] font-mono font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 shadow-2xs">
                              S/N: {item.serialNumber}
                            </span>
                          )}

                          {/* Click to Cycle Classification Badge: Asset -> M&S -> Chemical */}
                          <button
                            type="button"
                            onClick={(e) => handleToggleClassification(item, e)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95 ${
                              isChemical
                                ? 'bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-300'
                                : isMs
                                ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300'
                                : 'bg-indigo-100 hover:bg-indigo-200 text-indigo-800 border border-indigo-300'
                            }`}
                            title="Click to cycle between Asset, M&S Spare Part, and Chemical"
                          >
                            {isChemical ? (
                              <>
                                <FlaskConical className="w-3.5 h-3.5 text-purple-600" />
                                <span>Chemical</span>
                              </>
                            ) : isMs ? (
                              <>
                                <Layers className="w-3.5 h-3.5 text-emerald-600" />
                                <span>M&S (Spare Part)</span>
                              </>
                            ) : (
                              <>
                                <Box className="w-3.5 h-3.5 text-indigo-600" />
                                <span>Asset (Fixed)</span>
                              </>
                            )}
                          </button>

                          {isChemical && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => handleToggleChemicalForm(item, e)}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer border ${
                                  isDryChem
                                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border-amber-300'
                                    : 'bg-cyan-100 hover:bg-cyan-200 text-cyan-900 border-cyan-300'
                                }`}
                                title="Click to toggle between Dry Chemical and Liquid Chemical"
                              >
                                {isDryChem ? <Box className="w-3 h-3 text-amber-700" /> : <Droplets className="w-3 h-3 text-cyan-700" />}
                                <span>{isDryChem ? 'Dry Chemical' : 'Liquid Chemical'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleToggleDangerousGoods(item, e)}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer border ${
                                  isDgChem
                                    ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                                }`}
                                title="Click to toggle between Dangerous Goods and Non-Dangerous Goods"
                              >
                                {isDgChem ? <AlertTriangle className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3 text-emerald-600" />}
                                <span>{isDgChem ? 'Dangerous Goods' : 'Non-Dangerous Goods'}</span>
                              </button>
                            </>
                          )}
                        </div>

                        {/* Title: Full text wrapped gracefully with high contrast and clear line spacing */}
                        <h3 className="text-base font-black text-slate-900 leading-snug break-words tracking-tight mt-1">
                          {item.name}
                        </h3>
                      </div>

                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shrink-0">
                        {item.type}
                      </span>
                    </div>

                    {/* Tote Tank Chemical Inside Details & Remaining Chemical Volume/Percentage */}
                    {(() => {
                      const isToteTank = isToteTankItem(item.name, item.type);
                      const hasChemInside = Boolean(
                        item.chemicalInsideConfirmed || (isToteTank && isChemical)
                      );
                      const hasFilledDetails = Boolean(
                        item.chemicalName?.trim() && item.remainingChemicalAmount !== undefined
                      );
                      const isEditingInline = editingChemicalDetailsId === item.id;

                      if (!isToteTank && !hasChemInside && !hasFilledDetails && !isEditingInline) {
                        return null;
                      }

                      if (isToteTank && !hasChemInside && !isEditingInline) {
                        return (
                          <div className="p-2.5 rounded-2xl border border-dashed border-purple-300 bg-purple-50/40 flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[11px] font-bold text-purple-900 flex items-center gap-1.5">
                              <FlaskConical className="w-3.5 h-3.5 text-purple-600" />
                              <span>Tote Tank: Confirm if chemical is inside</span>
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleConfirmToteChemicalInside(item, e)}
                              className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors"
                            >
                              Confirm Chemical Inside
                            </button>
                          </div>
                        );
                      }

                      const needsRequiredDetails = hasChemInside && !hasFilledDetails;
                      const unitText = formatChemicalUnitLabel(item.remainingChemicalUnit);
                      const pctValue =
                        item.remainingChemicalUnit === 'percentage' && item.remainingChemicalAmount !== undefined
                          ? Math.min(100, Math.max(0, item.remainingChemicalAmount))
                          : null;

                      return (
                        <div
                          className={`p-3 rounded-2xl border space-y-2.5 shadow-2xs ${
                            needsRequiredDetails || isEditingInline
                              ? 'bg-purple-50 border-purple-300'
                              : 'bg-purple-50/70 border-purple-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                              <FlaskConical className="w-3.5 h-3.5 text-purple-700" />
                              <span>
                                {needsRequiredDetails
                                  ? 'Chemical Inside Confirmed — Fill Details Required'
                                  : 'Chemical Inside Tote Tank'}
                              </span>
                            </span>
                            {hasFilledDetails && !isEditingInline && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingChemicalDetailsId(item.id);
                                  setInlineChemicalName(item.chemicalName || '');
                                  setInlineRemainingAmount(
                                    item.remainingChemicalAmount !== undefined
                                      ? String(item.remainingChemicalAmount)
                                      : ''
                                  );
                                  setInlineRemainingUnit(item.remainingChemicalUnit || 'liters');
                                }}
                                className="px-2 py-0.5 bg-white hover:bg-purple-100 text-purple-800 border border-purple-300 rounded-md text-[10px] font-black uppercase cursor-pointer"
                              >
                                Edit Chemical Qty
                              </button>
                            )}
                          </div>

                          {needsRequiredDetails || isEditingInline ? (
                            <div className="space-y-2">
                              <div>
                                <label className="block text-[9px] font-black uppercase text-purple-900 tracking-wider mb-1">
                                  Chemical Name (ชื่อสารเคมี) *
                                </label>
                                <input
                                  type="text"
                                  placeholder="e.g. Methanol, Corrosion Inhibitor, HCl..."
                                  value={isEditingInline ? inlineChemicalName : ''}
                                  onFocus={() => {
                                    if (!isEditingInline) {
                                      setEditingChemicalDetailsId(item.id);
                                      setInlineChemicalName(item.chemicalName || '');
                                      setInlineRemainingAmount(
                                        item.remainingChemicalAmount !== undefined
                                          ? String(item.remainingChemicalAmount)
                                          : ''
                                      );
                                      setInlineRemainingUnit(item.remainingChemicalUnit || 'liters');
                                    }
                                  }}
                                  onChange={(e) => {
                                    if (!isEditingInline) setEditingChemicalDetailsId(item.id);
                                    setInlineChemicalName(e.target.value);
                                  }}
                                  className="w-full px-2.5 py-1.5 bg-white border border-purple-300 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-purple-500"
                                />
                              </div>

                              <div className="grid grid-cols-12 gap-2">
                                <div className="col-span-5">
                                  <label className="block text-[9px] font-black uppercase text-purple-900 tracking-wider mb-1">
                                    Remain Qty *
                                  </label>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    max={
                                      (isEditingInline ? inlineRemainingUnit : item.remainingChemicalUnit || 'liters') ===
                                      'percentage'
                                        ? 100
                                        : undefined
                                    }
                                    placeholder={
                                      (isEditingInline ? inlineRemainingUnit : 'liters') === 'percentage'
                                        ? '0 - 100'
                                        : 'e.g. 500'
                                    }
                                    value={isEditingInline ? inlineRemainingAmount : ''}
                                    onFocus={() => {
                                      if (!isEditingInline) {
                                        setEditingChemicalDetailsId(item.id);
                                        setInlineChemicalName(item.chemicalName || '');
                                        setInlineRemainingAmount(
                                          item.remainingChemicalAmount !== undefined
                                            ? String(item.remainingChemicalAmount)
                                            : ''
                                        );
                                        setInlineRemainingUnit(item.remainingChemicalUnit || 'liters');
                                      }
                                    }}
                                    onChange={(e) => {
                                      if (!isEditingInline) setEditingChemicalDetailsId(item.id);
                                      setInlineRemainingAmount(e.target.value);
                                    }}
                                    className="w-full px-2.5 py-1.5 bg-white border border-purple-300 rounded-xl text-xs font-mono font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                                  />
                                </div>

                                <div className="col-span-7">
                                  <label className="block text-[9px] font-black uppercase text-purple-900 tracking-wider mb-1">
                                    Unit (Liters / Gals / %) *
                                  </label>
                                  <select
                                    value={isEditingInline ? inlineRemainingUnit : item.remainingChemicalUnit || 'liters'}
                                    onChange={(e) => {
                                      if (!isEditingInline) {
                                        setEditingChemicalDetailsId(item.id);
                                        setInlineChemicalName(item.chemicalName || '');
                                      }
                                      setInlineRemainingUnit(e.target.value as 'liters' | 'gals' | 'percentage');
                                    }}
                                    className="w-full px-2 py-1.5 bg-white border border-purple-300 rounded-xl text-xs font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                                  >
                                    <option value="liters">Liters (L)</option>
                                    <option value="gals">Gallons (gals)</option>
                                    <option value="percentage">Percentage (%)</option>
                                  </select>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                {hasFilledDetails && (
                                  <button
                                    type="button"
                                    onClick={() => setEditingChemicalDetailsId(null)}
                                    className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[10px] font-bold cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isSavingChemicalDetails}
                                  onClick={() => handleSaveInlineChemicalDetails(item)}
                                  className="px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{isSavingChemicalDetails ? 'Saving...' : 'Save Chemical Info'}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                                <span className="font-black text-purple-950">{item.chemicalName}</span>
                                <span className="font-mono font-black text-purple-900 bg-white px-2 py-0.5 rounded-lg border border-purple-200">
                                  Remain: {item.remainingChemicalAmount} {unitText}
                                </span>
                              </div>
                              {pctValue !== null && (
                                <div className="w-full h-2 bg-purple-200/70 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-purple-600 rounded-full transition-all"
                                    style={{ width: `${pctValue}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Dimensions & Weight - Arranged in distinct clean rows so all measurements are completely visible */}
                    <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 divide-y divide-slate-200/80 shadow-2xs space-y-2.5">
                      <div className="flex items-start gap-2.5">
                        <div className="p-1.5 bg-white rounded-lg border border-slate-200 shadow-2xs shrink-0 mt-0.5">
                          <Box className="w-3.5 h-3.5 text-slate-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-[9px] font-black uppercase tracking-wider text-slate-500 block">
                            Dimensions (ขนาด) & Qty
                          </span>
                          <span className="text-xs font-bold text-slate-900 break-words block mt-0.5 leading-relaxed">
                            {item.dimensions || 'N/A'} • Qty: {item.quantity ?? 1} {item.unit || 'EA'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-start gap-2.5 pt-2.5">
                        <div className="p-1.5 bg-indigo-50 rounded-lg border border-indigo-200 shadow-2xs shrink-0 mt-0.5">
                          <Scale className="w-3.5 h-3.5 text-indigo-600" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-[9px] font-black uppercase tracking-wider text-indigo-500 block">
                            Weight (น้ำหนัก) & Origin (COO)
                          </span>
                          <span className="text-xs font-black text-indigo-950 font-mono break-words block mt-0.5 leading-relaxed">
                            {item.weight || 'N/A'}{item.originCountry ? ` • COO: ${item.originCountry}` : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Customs Clearance & Import/Export Documents - Clear line by line layout */}
                    <div className="space-y-2 text-xs bg-slate-50/70 p-3 rounded-2xl border border-slate-200 shadow-2xs">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                          HS CODE / CIF:
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-black text-slate-900 bg-white px-2 py-0.5 rounded-md border border-slate-200 shadow-2xs">
                            {item.hsCode || 'Not Assigned'}
                          </span>
                          {item.cifPriceUsd !== undefined && (
                            <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 text-[10px]">
                              ${item.cifPriceUsd.toLocaleString()} USD
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 shrink-0">
                          Declaration (กศก.99/1):
                        </span>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-mono font-black text-emerald-900 text-right break-all">
                            {item.customsDeclarationNumber || item.importCustomsNumber || 'N/A'}
                          </span>
                          {(item.customsPdfDocId ||
                            item.customsPdfUrl ||
                            getPresetCustomsPdfInfo(item.customsDeclarationNumber || item.importCustomsNumber)) && (() => {
                            const decNo = item.customsDeclarationNumber || item.importCustomsNumber || '';
                            const preset = getPresetCustomsPdfInfo(decNo);
                            return (
                              <div className="flex items-center gap-1 flex-wrap justify-end">
                                <button
                                  type="button"
                                  disabled={isLoadingEvidencePdf === item.id}
                                  onClick={() =>
                                    handleViewEvidencePdf({
                                      key: item.id,
                                      declarationNo: decNo,
                                      docId: item.customsPdfDocId,
                                      staticUrl: item.customsPdfUrl,
                                      fileName: item.customsPdfFileName || preset?.fileName
                                    })
                                  }
                                  className="text-[9px] font-black uppercase tracking-wider border px-2 py-0.5 rounded-md flex items-center gap-1 text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                                  title="View stored Thai Customs clearance PDF (กศก.99/1)"
                                >
                                  <Eye className="w-2.5 h-2.5 text-rose-600" />
                                  <span>View กศก.99/1 PDF</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isLoadingEvidencePdf === item.id}
                                  onClick={() =>
                                    handleDownloadEvidencePdf({
                                      key: item.id,
                                      declarationNo: decNo,
                                      docId: item.customsPdfDocId,
                                      staticUrl: item.customsPdfUrl,
                                      fileName: item.customsPdfFileName || preset?.fileName
                                    })
                                  }
                                  className="text-[9px] font-black uppercase tracking-wider border px-2 py-0.5 rounded-md flex items-center gap-1 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                                  title="Download Import Customs PDF evidence for export declaration"
                                >
                                  <Download className="w-2.5 h-2.5 text-emerald-600" />
                                  <span>PDF</span>
                                </button>
                              </div>
                            );
                          })()}
                          {item.receivingManifestNo && (
                            <span className="text-[9px] font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Manifest: {item.receivingManifestNo}
                            </span>
                          )}
                        </div>
                      </div>

                      {item.shipmentOwner && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 bg-emerald-50/70 -mx-1 px-2.5 py-1 rounded-lg border border-emerald-200">
                          <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 shrink-0 flex items-center gap-1">
                            <User className="w-3 h-3 text-emerald-600" />
                            Shipment Owner:
                          </span>
                          <span className="font-black text-emerald-950 text-right break-words">
                            {item.shipmentOwner}
                          </span>
                        </div>
                      )}

                      {item.invoiceNumber && (
                        <div className="flex items-start justify-between gap-2 pt-1.5 border-t border-slate-200/70">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 shrink-0">
                            Commercial Inv:
                          </span>
                          <span className="font-mono font-bold text-slate-800 text-right break-all">
                            {item.invoiceNumber}
                          </span>
                        </div>
                      )}

                      {(item.exportDestination || item.exportCustomsNumber) && (
                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 bg-blue-50/90 -mx-1 px-2.5 py-1.5 rounded-xl border border-blue-200">
                          <span className="text-[10px] font-black uppercase tracking-wider text-blue-700 shrink-0">
                            Export Dest:
                          </span>
                          <span className="font-black text-blue-950 text-right break-words">
                            {item.exportDestination || item.exportCustomsNumber}
                          </span>
                        </div>
                      )}

                      {/* Free Zone 12-Month Drawback Tax-Paid Privilege Panel */}
                      {isDrawbackItem(item) && (() => {
                        const dbMeta = getDrawbackMeta(item);
                        return (
                          <div className="p-2.5 rounded-xl border border-violet-300 bg-violet-50/85 space-y-1.5 -mx-1">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[10px] font-black uppercase tracking-wider text-violet-950 flex items-center gap-1">
                                <RotateCcw className="w-3 h-3 text-violet-700" />
                                Drawback 12M Privilege
                              </span>
                              <span
                                className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full border ${
                                  dbMeta.resolvedStage === 'returned_to_thailand'
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : dbMeta.resolvedStage === 'expired'
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : dbMeta.isExpiringSoon
                                    ? 'bg-amber-500 text-white border-amber-600'
                                    : dbMeta.resolvedStage === 'exported_on_privilege'
                                    ? 'bg-blue-600 text-white border-blue-700'
                                    : 'bg-violet-700 text-white border-violet-800'
                                }`}
                              >
                                {dbMeta.resolvedStage === 'returned_to_thailand'
                                  ? 'Returned to Thailand (No Tax)'
                                  : dbMeta.resolvedStage === 'expired'
                                  ? '12M Privilege Expired'
                                  : dbMeta.resolvedStage === 'exported_on_privilege'
                                  ? `Exported • ${dbMeta.daysLeft !== null ? `${dbMeta.daysLeft}d left` : '12M Active'}`
                                  : `Tax-Paid Active • ${dbMeta.daysLeft !== null ? `${dbMeta.daysLeft}d left` : '12M'}`}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 gap-1 text-[10px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-violet-800">Tax-Paid Import No.:</span>
                                <span className="font-mono font-black text-violet-950">
                                  {item.drawbackTaxPaidImportNo || 'Not Recorded'}
                                  {item.drawbackTaxPaidDate ? ` (${item.drawbackTaxPaidDate})` : ''}
                                </span>
                              </div>
                              {dbMeta.expiryDate && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-violet-800">12M Privilege Expiry:</span>
                                  <span className={`font-mono font-black ${dbMeta.isExpired ? 'text-rose-700' : dbMeta.isExpiringSoon ? 'text-amber-700' : 'text-violet-950'}`}>
                                    {dbMeta.expiryDate}
                                  </span>
                                </div>
                              )}
                              {item.drawbackExportNo && (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-blue-800">Export Clearance (Privilege):</span>
                                  <span className="font-mono font-black text-blue-950">
                                    {item.drawbackExportNo}
                                    {item.drawbackExportDate ? ` (${item.drawbackExportDate})` : ''}
                                  </span>
                                </div>
                              )}
                              {item.drawbackReturnImportNo && (
                                <div className="flex items-center justify-between gap-2 bg-emerald-100/80 px-2 py-1 rounded-lg border border-emerald-300">
                                  <span className="font-bold text-emerald-900">Back-Load Return (TH):</span>
                                  <span className="font-mono font-black text-emerald-950">
                                    {item.drawbackReturnImportNo}
                                    {item.drawbackReturnDate ? ` (${item.drawbackReturnDate})` : ''}
                                  </span>
                                </div>
                              )}
                            </div>

                            {isSupervisorUser && (
                              <div className="flex items-center justify-end gap-1.5 pt-1">
                                {dbMeta.resolvedStage === 'exported_on_privilege' && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDrawbackModal([item], 'returned_to_thailand')}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" /> Record Return to TH
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenDrawbackModal([item])}
                                  className="px-2.5 py-1 bg-white hover:bg-violet-100 text-violet-800 border border-violet-300 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer"
                                >
                                  Edit Drawback
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Area Remark & GPS Location & Cargo Receiving Checklist (Worker Physical Check) */}
                    <div className="p-3 bg-amber-50/90 border border-amber-200/90 rounded-2xl space-y-2.5 shadow-2xs">
                      <div className="flex items-start gap-2.5 text-xs text-amber-950 font-bold">
                        <div className="p-1.5 bg-amber-100 rounded-lg shrink-0 mt-0.5">
                          <MapPin className="w-4 h-4 text-amber-700" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="text-[9px] font-black uppercase tracking-wider text-amber-700 block">
                              Warehouse &amp; Storage Area / พิกัดจัดเก็บ
                            </span>
                            {item.warehouseId ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMapFocusWarehouseId(item.warehouseId || null);
                                  setMapFocusZoneId(item.warehouseZoneId || null);
                                  setViewMode('map');
                                }}
                                className="px-2 py-0.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="View exact rack/row location on Warehouse Map"
                              >
                                <MapIcon className="w-3 h-3" />
                                <span>View on Map</span>
                              </button>
                            ) : isSupervisorUser ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMapPreselectItemIds([item.id]);
                                  setViewMode('map');
                                }}
                                className="px-2 py-0.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                title="Assign this item to a Warehouse & Rack/Row on the Map"
                              >
                                <MapPin className="w-3 h-3" />
                                <span>Pin to Map</span>
                              </button>
                            ) : null}
                          </div>
                          <span className="break-words font-black text-amber-950 text-xs block mt-0.5 leading-snug">
                            {item.warehouseLocation ? `${item.warehouseLocation} — ` : ''}{item.areaRemark || 'Storage area unassigned'}
                          </span>
                          {(item.rackCode || item.rowCode || item.shelfLevel || item.binCode) && (
                            <div className="mt-1 text-[10px] font-mono font-bold text-indigo-800 flex items-center gap-1.5 flex-wrap">
                              {item.rackCode && <span>Rack: {item.rackCode}</span>}
                              {item.rowCode && <span>· {item.rowCode}</span>}
                              {item.shelfLevel && <span>· {item.shelfLevel}</span>}
                              {item.binCode && <span>· {item.binCode}</span>}
                            </div>
                          )}
                        </div>
                      </div>

                      {(item.latitude !== undefined && item.longitude !== undefined) && (
                        <div className="text-[10px] font-mono text-amber-900 pl-7 flex items-center justify-between pt-2 border-t border-amber-200/80">
                          <span>GPS: {item.latitude.toFixed(5)}, {item.longitude.toFixed(5)}</span>
                          <a
                            href={`https://www.google.com/maps?q=${item.latitude},${item.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-amber-950 underline hover:text-amber-900 font-black flex items-center gap-1 bg-amber-100/80 px-2 py-0.5 rounded-md hover:bg-amber-200 transition-colors"
                          >
                            <span>Open Map</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}

                      {/* Cargo Inspection & Damage Checklist Status (Physical Check Verification) */}
                      <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {item.physicalCheckedAt || item.cargoCondition ? (
                              <span className="text-[10px] font-black uppercase text-white bg-emerald-600 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Completed Done</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-black uppercase text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md flex items-center gap-1 border border-amber-300">
                                <Clock className="w-3.5 h-3.5 text-amber-700" />
                                <span>Pending Checking</span>
                              </span>
                            )}

                            {item.cargoCondition === 'no-damage' ? (
                              <span className="text-[10px] font-black uppercase text-emerald-800 bg-emerald-100/90 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-2xs">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                <span>No Damage</span>
                              </span>
                            ) : item.cargoCondition === 'minor-scratches' ? (
                              <span className="text-[10px] font-black uppercase text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                                <span>Minor Scratches</span>
                              </span>
                            ) : item.cargoCondition === 'damaged' ? (
                              <span className="text-[10px] font-black uppercase text-rose-800 bg-rose-100 border border-rose-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                                <span>Cargo Damaged</span>
                              </span>
                            ) : item.lastScannedAt ? (
                              <span className="text-[10px] font-bold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200">
                                QR Scanned (Awaiting Checklist)
                              </span>
                            ) : null}
                          </div>

                          {(item.physicalCheckedAt || item.physicalCheckedByName) && (
                            <span className="text-[10px] font-bold text-emerald-800">
                              Checked by: {item.physicalCheckedByName || item.scannedByName || item.physicalCheckAssignedName || 'Worker'}
                              {item.physicalCheckedAt ? ` • ${new Date(item.physicalCheckedAt).toLocaleString()}` : ''}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={!canUserEditPhysicalCheck(item)}
                          onClick={() => setSelectedCheckItem(item)}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer disabled:cursor-not-allowed"
                          title={
                            canUserEditPhysicalCheck(item)
                              ? 'Open Worker Physical Check: Photo, Dimensions, Weight, GPS Scan & Damage Checklist'
                              : `Locked: Only ${item.physicalCheckAssignedName || 'assigned worker'} can view & edit`
                          }
                        >
                          {canUserEditPhysicalCheck(item) ? (
                            <ClipboardCheck className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          <span>Physical Check</span>
                        </button>
                      </div>

                      {/* Assign Worker Name & Workflow Status (Acknowledge / In-Progress / Completed) */}
                      <div className="pt-2 border-t border-amber-200/80 space-y-2">
                        {(() => {
                          const info = getItemAssignmentInfo(item);
                          return (
                            <>
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5 text-[10px] flex-wrap">
                                  <UserCheck className={`w-3.5 h-3.5 shrink-0 ${info.isAssigned ? 'text-emerald-700' : 'text-amber-700'}`} />
                                  {info.isAssigned ? (
                                    <span className="font-black text-emerald-900 bg-emerald-100/90 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                      <Lock className="w-2.5 h-2.5 text-emerald-700" />
                                      <span>Assigned: {!isSupervisorUser ? (currentUser?.name || info.assignedWorkerName) : info.assignedWorkerName}</span>
                                    </span>
                                  ) : (
                                    <span className="font-bold text-amber-900">
                                      Physical Check Worker: <span className="underline">Unassigned</span>
                                    </span>
                                  )}

                                  {info.isAssigned && (
                                    <span
                                      className={`font-black uppercase tracking-wider px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${
                                        info.workStatus === 'completed'
                                          ? 'bg-emerald-600 text-white border-emerald-700'
                                          : info.workStatus === 'in-progress'
                                          ? 'bg-indigo-600 text-white border-indigo-700'
                                          : 'bg-amber-100 text-amber-900 border-amber-300'
                                      }`}
                                    >
                                      {info.workStatus === 'completed' ? (
                                        <>
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>Completed</span>
                                        </>
                                      ) : info.workStatus === 'in-progress' ? (
                                        <>
                                          <RefreshCw className="w-3 h-3" />
                                          <span>In-Progress</span>
                                        </>
                                      ) : (
                                        <>
                                          <Clock className="w-3 h-3" />
                                          <span>{info.hasWorkerAck ? 'Acknowledge (Confirmed)' : 'Acknowledge'}</span>
                                        </>
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {info.linkedTask && (
                                <div className="text-[10px] font-bold text-slate-600 bg-white/80 border border-amber-200 px-2 py-1 rounded-lg truncate">
                                  Task: {info.linkedTask.title}
                                </div>
                              )}
                              {(() => {
                                const chatEntries = getItemChatEntries(item, info.linkedTask?.id);
                                const isChatVisible =
                                  Boolean(info.assignerName || info.linkedTask || info.isAssigned) || chatEntries.length > 0;
                                if (!isChatVisible) return null;
                                const isCollapsed = Boolean(collapsedChatIds[item.id]);
                                const counterpartName = isSupervisorUser
                                  ? info.assignedWorkerName || 'Assigned Worker'
                                  : info.assignerName || 'Admin / Supervisor';
                                const draftVal = inlineChatDrafts[item.id] || '';
                                const isSendingHere = sendingInlineChatId === item.id;

                                return (
                                  <>
                                    <div className="flex items-center justify-between gap-2 flex-wrap bg-indigo-50/90 border border-indigo-200 px-2.5 py-1.5 rounded-xl">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <User className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                        <span className="text-[10px] font-bold text-indigo-950 truncate">
                                          Assigned by:{' '}
                                          <strong className="font-black">
                                            {info.assignerName || 'Admin / Supervisor'}
                                          </strong>{' '}
                                          <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 border border-indigo-200">
                                            {info.assignerRoleLabel}
                                          </span>
                                        </span>
                                      </div>
                                      {currentUser?.uid && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setReplyDraftText('');
                                            setReplyTargetModal({
                                              item,
                                              assignerUid: info.assignerUid,
                                              assignerName: info.assignerName || 'Admin / Supervisor',
                                              assignerRoleLabel: info.assignerRoleLabel,
                                              workerUid: item.physicalCheckAssignedTo || info.linkedTask?.assignedTo || '',
                                              workerName: info.assignedWorkerName || 'Assigned Worker',
                                              taskId: info.linkedTask?.id || item.physicalCheckTaskId || '',
                                              taskTitle: info.linkedTask?.title || `${item.itemNumber || ''} ${item.name}`.trim()
                                            });
                                          }}
                                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shadow-2xs transition-all active:scale-95 cursor-pointer shrink-0"
                                          title="Open full Reply & Chat modal"
                                        >
                                          <MessageSquare className="w-3 h-3" />
                                          <span>
                                            {isSupervisorUser ? 'Chat Worker' : 'Reply to Assigner'}
                                            {chatEntries.length > 0 ? ` (${chatEntries.length})` : ''}
                                          </span>
                                        </button>
                                      )}
                                    </div>

                                    {/* Inline Live Message Chat Box */}
                                    <div className="bg-white border border-indigo-200 rounded-xl overflow-hidden shadow-2xs">
                                      <div className="px-2.5 py-1.5 bg-indigo-950 text-white flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <MessageSquare className="w-3 h-3 text-cyan-300 shrink-0" />
                                          <span className="text-[10px] font-black uppercase tracking-wider truncate">
                                            Message Chat • {counterpartName}
                                          </span>
                                          <span className="text-[9px] font-black px-1.5 py-0.2 rounded-full bg-indigo-500/40 text-cyan-200 border border-indigo-400/30 shrink-0">
                                            {chatEntries.length}
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setCollapsedChatIds((prev) => ({
                                              ...prev,
                                              [item.id]: !prev[item.id]
                                            }))
                                          }
                                          className="text-[9px] font-bold text-indigo-200 hover:text-white flex items-center gap-0.5 cursor-pointer shrink-0"
                                        >
                                          {isCollapsed ? (
                                            <>
                                              <ChevronRight className="w-3 h-3" />
                                              <span>Show</span>
                                            </>
                                          ) : (
                                            <>
                                              <ChevronDown className="w-3 h-3" />
                                              <span>Hide</span>
                                            </>
                                          )}
                                        </button>
                                      </div>

                                      {!isCollapsed && (
                                        <>
                                          <div className="max-h-36 overflow-y-auto p-2 space-y-1.5 bg-slate-50/90">
                                            {chatEntries.length === 0 ? (
                                              <p className="text-[10px] text-slate-400 italic text-center py-2">
                                                No messages yet — send a message to {counterpartName}
                                              </p>
                                            ) : (
                                              chatEntries.map((entry) => (
                                                <div
                                                  key={entry.key}
                                                  className={`flex flex-col ${entry.isMine ? 'items-end' : 'items-start'}`}
                                                >
                                                  <div
                                                    className={`max-w-[90%] rounded-xl px-2.5 py-1.5 text-[11px] shadow-2xs ${
                                                      entry.isMine
                                                        ? 'bg-indigo-600 text-white rounded-br-xs'
                                                        : 'bg-white text-slate-800 border border-slate-200 rounded-bl-xs'
                                                    }`}
                                                  >
                                                    <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                                                      <span
                                                        className={`text-[9px] font-black ${
                                                          entry.isMine ? 'text-indigo-100' : 'text-indigo-700'
                                                        }`}
                                                      >
                                                        {entry.isMine ? 'You' : entry.senderName}
                                                      </span>
                                                      <span
                                                        className={`text-[8px] font-bold uppercase px-1 rounded ${
                                                          entry.isMine
                                                            ? 'bg-white/15 text-cyan-200'
                                                            : entry.isAssignerSide
                                                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                        }`}
                                                      >
                                                        {entry.senderRole}
                                                      </span>
                                                      {entry.timestamp && (
                                                        <span
                                                          className={`text-[8px] font-mono ${
                                                            entry.isMine ? 'text-indigo-200' : 'text-slate-400'
                                                          }`}
                                                        >
                                                          {new Date(entry.timestamp).toLocaleTimeString([], {
                                                            hour: '2-digit',
                                                            minute: '2-digit'
                                                          })}
                                                        </span>
                                                      )}
                                                    </div>
                                                    <p className="font-medium leading-snug break-words whitespace-pre-wrap">
                                                      {entry.text}
                                                    </p>
                                                  </div>
                                                </div>
                                              ))
                                            )}
                                          </div>

                                          {currentUser?.uid && (
                                            <form
                                              onSubmit={(e) => {
                                                e.preventDefault();
                                                handleSendInlineChatMessage(item, info);
                                              }}
                                              className="p-1.5 bg-white border-t border-slate-200 flex items-center gap-1.5"
                                            >
                                              <input
                                                type="text"
                                                value={draftVal}
                                                onChange={(e) =>
                                                  setInlineChatDrafts((prev) => ({
                                                    ...prev,
                                                    [item.id]: e.target.value
                                                  }))
                                                }
                                                placeholder={`Message ${counterpartName}...`}
                                                className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                                              />
                                              <button
                                                type="submit"
                                                disabled={isSendingHere || !draftVal.trim()}
                                                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shrink-0 transition-all active:scale-95"
                                              >
                                                {isSendingHere ? (
                                                  <Loader2 className="w-3 h-3 animate-spin" />
                                                ) : (
                                                  <Send className="w-3 h-3" />
                                                )}
                                                <span>Send</span>
                                              </button>
                                            </form>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  </>
                                );
                              })()}
                            </>
                          );
                        })()}
                        <div className="flex items-center justify-end gap-2 flex-wrap">

                          {isSupervisorUser && (
                            <button
                              type="button"
                              onClick={() => {
                                if (inlineAssignTargetId === item.id) {
                                  setInlineAssignTargetId(null);
                                } else {
                                  setInlineAssignTargetId(item.id);
                                  setInlineWorkerUid(item.physicalCheckAssignedTo || '');
                                  setInlineWorkerName(item.physicalCheckAssignedName || '');
                                }
                              }}
                              className="px-2 py-0.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md text-[10px] font-black uppercase tracking-wider cursor-pointer transition-colors"
                            >
                              {inlineAssignTargetId === item.id
                                ? 'Close'
                                : item.physicalCheckAssignedName
                                ? 'Reassign Worker'
                                : 'Assign Worker'}
                            </button>
                          )}
                        </div>

                        {isSupervisorUser && inlineAssignTargetId === item.id && (
                          <div className="bg-white p-2 rounded-xl border border-indigo-200 space-y-1.5 shadow-xs animate-in fade-in">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <select
                                value={inlineWorkerUid}
                                onChange={(e) => {
                                  const uid = e.target.value;
                                  setInlineWorkerUid(uid);
                                  const found = workers.find(w => w.uid === uid);
                                  if (found) setInlineWorkerName(found.name);
                                }}
                                className="flex-1 min-w-[130px] px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none"
                              >
                                <option value="">-- Select Worker --</option>
                                {workers.map(w => (
                                  <option key={w.uid} value={w.uid}>
                                    {w.name} ({w.role || 'worker'})
                                  </option>
                                ))}
                              </select>

                              <input
                                type="text"
                                list={`worker-list-${item.id}`}
                                placeholder="Or type worker name..."
                                value={inlineWorkerName}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setInlineWorkerName(val);
                                  const found = workers.find(w => w.name.toLowerCase() === val.trim().toLowerCase());
                                  setInlineWorkerUid(found ? found.uid : '');
                                }}
                                className="flex-1 min-w-[130px] px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-800 outline-none"
                              />
                              <datalist id={`worker-list-${item.id}`}>
                                {workers.map(w => (
                                  <option key={w.uid} value={w.name} />
                                ))}
                              </datalist>
                            </div>

                            <div className="flex items-center justify-end gap-1.5">
                              {item.physicalCheckAssignedName && (
                                <button
                                  type="button"
                                  disabled={isBulkActionLoading}
                                  onClick={() => handleClearAssignedWorker(item)}
                                  className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-[10px] font-bold cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isBulkActionLoading || !inlineWorkerName.trim()}
                                onClick={() => handleConfirmAssignWorker(item, inlineWorkerUid, inlineWorkerName)}
                                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                              >
                                <Check className="w-3 h-3" />
                                <span>Confirm Assign</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Last Worker Scan Information */}
                    {item.lastScannedAt && (
                      <div className="text-[10px] text-slate-500 font-medium flex items-center justify-between px-1 pt-1.5 border-t border-slate-100">
                        <span>Last Scanned: {new Date(item.lastScannedAt).toLocaleDateString()}</span>
                        {item.scannedByName && <span className="font-bold text-slate-700">by {item.scannedByName}</span>}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="p-4 bg-slate-50/60 border-t border-slate-100 flex items-center justify-between gap-2">
                  {isSelectionMode ? (
                    <button
                      type="button"
                      onClick={() => onToggleSelectItem && onToggleSelectItem(item.id)}
                      className={`w-full py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                        isSelected ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isSelected ? 'Attached to Task' : 'Attach to Task'}
                    </button>
                  ) : (
                    <>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedCheckItem(item)}
                          className="px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 rounded-xl transition-colors flex items-center gap-1"
                          title="Worker Physical Check & Cargo Damage Checklist"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" /> Check
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedQrItem(item)}
                          className="px-2.5 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors flex items-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5" /> Tag
                        </button>
                        {isSupervisorUser && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenDrawbackModal([item])}
                              className="px-2.5 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-50 rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
                              title="Configure 12-Month Drawback Tax-Paid Privilege or Record Return to Thailand"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Drawback
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCheckedItemIds([item.id]);
                                setIsExportCustomsModalOpen(true);
                              }}
                              className="px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50 rounded-xl transition-colors flex items-center gap-1"
                              title="Move this item out to Export"
                            >
                              <Send className="w-3.5 h-3.5" /> Export
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {canUserEditPhysicalCheck(item) && (
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-white rounded-lg transition-colors cursor-pointer"
                            title="Edit Item"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        {isAdminUser && (
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id, item.itemNumber || item.name)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-white rounded-lg transition-colors cursor-pointer"
                            title="Cut Out / Delete Item (Admin only)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
                    );
                  })}
                </div>
                )}
              </div>
            );
          })}

          {filteredItems.length === 0 && (
            <div className="col-span-full py-16 text-center bg-white rounded-3xl border border-slate-200 p-8">
              <Package className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-black text-slate-800 uppercase tracking-tight">No Inventory Items Found</h3>
              {isCustomsDeclarationSearch ? (
                <div className="max-w-md mx-auto mt-2 p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-950">
                  <p className="font-bold">
                    Found {declarationMatches.length} items in Import Entry {declarationMatches[0]?.customsDeclarationNumber || declarationMatches[0]?.importCustomsNumber}, but they are hidden by your current tab or status filter ({classificationFilter}).
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setClassificationFilter('all');
                      setStatusFilter('all');
                      setCategoryFilter('all');
                    }}
                    className="mt-2.5 px-4 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs shadow-xs"
                  >
                    Reset Tab Filters & Show All {declarationMatches.length} Items
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500 mt-1">Try adjusting your filters or upload a customs clearance declaration</p>
              )}
              <div className="flex items-center justify-center gap-3 mt-4 flex-wrap">
                <button
                  type="button"
                  onClick={handleOpenInventoryHistory}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-amber-300" /> View History
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportCustomsModalOpen(true)}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> Upload Customs Clearance (กศก.99/1 / CSV)
                </button>
                <button
                  type="button"
                  onClick={handleOpenAdd}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  + Register First Item
                </button>
              </div>
            </div>
          )}
        </div>
        );
        return !isSupervisorUser ? (
          <MobileZoomPanWrapper title="Inventory Zoom & Move">{gridBody}</MobileZoomPanWrapper>
        ) : (
          gridBody
        );
      })() : (
        /* Table View */
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-400 font-black uppercase tracking-wider text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-3 px-3 w-10 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (checkedItemIds.length === filteredItems.length) {
                          setCheckedItemIds([]);
                        } else {
                          setCheckedItemIds(filteredItems.map(i => i.id));
                        }
                      }}
                      className="text-slate-400 hover:text-slate-800"
                    >
                      {checkedItemIds.length === filteredItems.length && filteredItems.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-indigo-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-3">Photo & Item No</th>
                  <th className="py-3 px-3">Classification (Click to Choose)</th>
                  <th className="py-3 px-3">Item Name & Category</th>
                  <th className="py-3 px-3">Dimensions & Weight</th>
                  <th className="py-3 px-3">Customs (กศก.99/1) & HS Code</th>
                  <th className="py-3 px-3">Area Remark & GPS</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {(groupByDeclaration && groupedFilteredList.length > 0
                  ? groupedFilteredList
                  : filteredItems.length > 0
                  ? [
                      {
                        key: '__flat__',
                        items: filteredItems,
                        owners: [] as string[],
                        totalUsd: 0,
                        assetCount: 0,
                        msCount: 0,
                        chemicalCount: 0,
                        vesselName: undefined,
                        invoiceNumber: undefined
                      }
                    ]
                  : []
                ).map((group) => {
                  const isGroupedSection = group.key !== '__flat__';
                  const isCollapsed = isGroupedSection && Boolean(collapsedDeclarations[group.key]);
                  const isEditingOwner = editingGroupOwnerKey === group.key;

                  return (
                    <React.Fragment key={group.key}>
                      {isGroupedSection && (
                        <tr className="bg-indigo-50/90 border-y-2 border-indigo-200">
                          <td colSpan={9} className="py-2.5 px-4">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCollapsedDeclarations((prev) => ({
                                      ...prev,
                                      [group.key]: !prev[group.key]
                                    }))
                                  }
                                  className="p-1 rounded bg-white border border-indigo-200 text-indigo-700 cursor-pointer"
                                >
                                  {isCollapsed ? (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <span className="font-mono font-black text-xs text-indigo-950 bg-white px-2.5 py-0.5 rounded-lg border border-indigo-200">
                                  Declaration: {group.key}
                                </span>
                                <span className="text-[11px] font-bold text-indigo-900">
                                  {group.items.length} items ({group.assetCount} Assets • {group.msCount} M&amp;S{group.chemicalCount > 0 ? ` • ${group.chemicalCount} Chemical` : ''})
                                </span>
                                {group.totalUsd > 0 && (
                                  <span className="text-[11px] font-mono font-bold text-emerald-800 bg-emerald-100/80 px-2 py-0.5 rounded border border-emerald-200">
                                    CIF ${group.totalUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap">
                                {isEditingOwner ? (
                                  <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-emerald-400">
                                    <User className="w-3 h-3 text-emerald-600 ml-1" />
                                    <input
                                      type="text"
                                      placeholder="Type owner name..."
                                      value={editingGroupOwnerValue}
                                      onChange={(e) => setEditingGroupOwnerValue(e.target.value)}
                                      className="text-xs font-bold text-slate-900 outline-none px-1 w-36"
                                    />
                                    <button
                                      type="button"
                                      disabled={isBulkActionLoading}
                                      onClick={() =>
                                        handleSaveGroupOwner(group.key, group.items, editingGroupOwnerValue)
                                      }
                                      className="px-2 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-black uppercase cursor-pointer"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingGroupOwnerKey(null);
                                        setEditingGroupOwnerValue('');
                                      }}
                                      className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 bg-emerald-100/80 border border-emerald-300 px-2.5 py-0.5 rounded-lg text-[11px] font-black text-emerald-950">
                                    <User className="w-3 h-3 text-emerald-700" />
                                    <span>Owner: {group.owners.length > 0 ? group.owners.join(', ') : 'Not Set'}</span>
                                    {isSupervisorUser && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingGroupOwnerKey(group.key);
                                          setEditingGroupOwnerValue(group.owners[0] || '');
                                        }}
                                        className="ml-1 px-1.5 py-0.5 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 rounded text-[9px] font-black uppercase cursor-pointer"
                                      >
                                        {group.owners.length > 0 ? 'Edit' : 'Type Owner'}
                                      </button>
                                    )}
                                  </div>
                                )}

                                {isAdminUser && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteDeclarationGroup(group.key, group.items)}
                                    disabled={isBulkActionLoading}
                                    className="px-2 py-0.5 bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 rounded-lg text-[10px] font-black cursor-pointer"
                                    title="Delete Declaration Group (Admin only)"
                                  >
                                    Delete Group
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {!isCollapsed &&
                        group.items.map((item) => {
                          const isChecked = checkedItemIds.includes(item.id);
                          const isMs = item.classification === 'ms_spare_part';
                          const isChemical = item.classification === 'chemical';
                          const isDryChem = (item.chemicalForm || 'liquid_chemical') === 'dry_chemical';
                          const isDgChem = (item.dangerousGoodsType || 'non_dangerous_goods') === 'dangerous_goods';
                          const rowPhotos = getAssetPhotos(item);

                          return (
                    <tr key={item.id} className={`hover:bg-slate-50/70 transition-colors ${isChecked ? 'bg-indigo-50/30' : ''}`}>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={(e) => handleToggleCheck(item.id, e)}
                          className="text-slate-400 hover:text-indigo-600"
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="relative w-10 h-10 rounded-lg bg-slate-100 overflow-hidden shrink-0 border border-slate-200 cursor-pointer"
                            onClick={() =>
                              rowPhotos.length > 0 &&
                              setPhotoViewer({
                                photos: rowPhotos,
                                index: 0,
                                title: `${item.itemNumber || item.id} — ${item.name}`
                              })
                            }
                          >
                            {rowPhotos.length > 0 ? (
                              <>
                                <img src={rowPhotos[0]} alt="" className="w-full h-full object-cover" />
                                {rowPhotos.length > 1 && (
                                  <span className="absolute bottom-0 right-0 px-1 bg-slate-900/80 text-white text-[8px] font-black rounded-tl">
                                    {rowPhotos.length}/4
                                  </span>
                                )}
                              </>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-400">
                                <Package className="w-5 h-5" />
                              </div>
                            )}
                          </div>
                          <div>
                            <span className="font-mono font-black text-slate-900 block">{item.itemNumber || item.id}</span>
                            {item.serialNumber && (
                              <span className="text-[10px] font-mono font-bold text-amber-800 block">
                                S/N: {item.serialNumber}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col items-start gap-1">
                          <button
                            type="button"
                            onClick={(e) => handleToggleClassification(item, e)}
                            className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-all cursor-pointer shadow-2xs ${
                              isChemical
                                ? 'bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-300'
                                : isMs
                                ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300'
                                : 'bg-indigo-100 hover:bg-indigo-200 text-indigo-800 border border-indigo-300'
                            }`}
                            title="Click to cycle between Asset, M&S Spare Part, and Chemical"
                          >
                            {isChemical ? (
                              <>
                                <FlaskConical className="w-3 h-3 text-purple-600" />
                                <span>Chemical</span>
                              </>
                            ) : isMs ? (
                              <>
                                <Layers className="w-3 h-3 text-emerald-600" />
                                <span>M&S Part</span>
                              </>
                            ) : (
                              <>
                                <Box className="w-3 h-3 text-indigo-600" />
                                <span>Asset</span>
                              </>
                            )}
                          </button>

                          {isChemical && (
                            <div className="flex flex-wrap gap-1">
                              <button
                                type="button"
                                onClick={(e) => handleToggleChemicalForm(item, e)}
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase cursor-pointer border ${
                                  isDryChem
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : 'bg-cyan-100 text-cyan-900 border-cyan-300'
                                }`}
                                title="Click to toggle Dry / Liquid Chemical"
                              >
                                {isDryChem ? 'Dry' : 'Liquid'}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleToggleDangerousGoods(item, e)}
                                className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase cursor-pointer border ${
                                  isDgChem
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                }`}
                                title="Click to toggle Dangerous Goods / Non-Dangerous Goods"
                              >
                                {isDgChem ? 'DG' : 'Non-DG'}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span className="font-black text-slate-900 block">{item.name}</span>
                        <span className="text-[10px] text-slate-500 font-bold uppercase block">
                          {item.type} • Qty: {item.quantity ?? 1} {item.unit || 'EA'}
                          {item.originCountry ? ` • COO: ${item.originCountry}` : ''}
                        </span>
                        {(item.chemicalInsideConfirmed || item.chemicalName || item.remainingChemicalAmount !== undefined) && (
                          <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-50 border border-purple-200 text-[10px] font-black text-purple-900">
                            <FlaskConical className="w-3 h-3 text-purple-600" />
                            <span>
                              {item.chemicalName || 'Chemical Name Required'}
                              {item.remainingChemicalAmount !== undefined
                                ? ` • ${item.remainingChemicalAmount} ${formatChemicalUnitLabel(item.remainingChemicalUnit)}`
                                : ' • Remain Qty Required'}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 space-y-0.5">
                        <div className="font-bold text-slate-800">{item.dimensions || 'N/A'}</div>
                        <div className="text-[10px] font-black text-indigo-700">{item.weight || 'N/A'}</div>
                      </td>
                      <td className="py-3 px-3 space-y-0.5">
                        <div className="font-mono font-black text-slate-900">
                          HS: {item.hsCode || 'N/A'}
                          {item.cifPriceUsd !== undefined && (
                            <span className="ml-1.5 text-[10px] text-emerald-700">
                              (${item.cifPriceUsd.toLocaleString()})
                            </span>
                          )}
                        </div>
                        <div className="text-[9px] text-emerald-800 font-bold">
                          DEC: {item.customsDeclarationNumber || item.importCustomsNumber || 'N/A'}
                        </div>
                        {item.shipmentOwner && (
                          <div className="text-[9px] text-emerald-950 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-black inline-flex items-center gap-1">
                            <User className="w-2.5 h-2.5 text-emerald-600" />
                            <span>Owner: {item.shipmentOwner}</span>
                          </div>
                        )}
                        {(item.customsPdfDocId ||
                          item.customsPdfUrl ||
                          getPresetCustomsPdfInfo(item.customsDeclarationNumber || item.importCustomsNumber)) && (() => {
                          const decNo = item.customsDeclarationNumber || item.importCustomsNumber || '';
                          const preset = getPresetCustomsPdfInfo(decNo);
                          return (
                            <div className="flex items-center gap-1 flex-wrap mt-0.5">
                              <button
                                type="button"
                                disabled={isLoadingEvidencePdf === item.id}
                                onClick={() =>
                                  handleViewEvidencePdf({
                                    key: item.id,
                                    declarationNo: decNo,
                                    docId: item.customsPdfDocId,
                                    staticUrl: item.customsPdfUrl,
                                    fileName: item.customsPdfFileName || preset?.fileName
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[9px] font-black border px-1.5 py-0.5 rounded text-rose-700 bg-rose-50 hover:bg-rose-100 border-rose-200 transition-colors cursor-pointer disabled:opacity-50"
                                title="View stored Thai Customs declaration กศก.99/1 PDF"
                              >
                                <Eye className="w-2.5 h-2.5 text-rose-600" />
                                <span>กศก.99/1 PDF</span>
                              </button>
                              <button
                                type="button"
                                disabled={isLoadingEvidencePdf === item.id}
                                onClick={() =>
                                  handleDownloadEvidencePdf({
                                    key: item.id,
                                    declarationNo: decNo,
                                    docId: item.customsPdfDocId,
                                    staticUrl: item.customsPdfUrl,
                                    fileName: item.customsPdfFileName || preset?.fileName
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[9px] font-black border px-1.5 py-0.5 rounded text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200 transition-colors cursor-pointer disabled:opacity-50"
                                title="Download Import PDF evidence to declare to customs"
                              >
                                <Download className="w-2.5 h-2.5 text-emerald-600" />
                                <span>DL</span>
                              </button>
                            </div>
                          );
                        })()}
                        {item.exportDestination && (
                          <div className="text-[9px] text-blue-800 font-bold">
                            EXP: {item.exportDestination}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900 leading-snug">
                          {item.warehouseLocation ? <span className="text-amber-800 font-black block text-[10px]">{item.warehouseLocation}</span> : null}
                          {item.areaRemark || 'N/A'}
                        </div>
                        {(item.rackCode || item.rowCode || item.shelfLevel) && (
                          <div className="text-[10px] font-mono font-bold text-indigo-700 mt-0.5">
                            {[item.rackCode, item.rowCode, item.shelfLevel, item.binCode].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        {item.warehouseId && (
                          <button
                            type="button"
                            onClick={() => {
                              setMapFocusWarehouseId(item.warehouseId || null);
                              setMapFocusZoneId(item.warehouseZoneId || null);
                              setViewMode('map');
                            }}
                            className="mt-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <MapIcon className="w-3 h-3" />
                            <span>Locate on Map</span>
                          </button>
                        )}
                        {(item.latitude !== undefined && item.longitude !== undefined) && (
                          <div className="text-[9px] font-mono text-slate-500 mt-0.5">
                            {item.latitude.toFixed(4)}, {item.longitude.toFixed(4)}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {item.cargoCondition === 'no-damage' ? (
                            <span className="text-[9px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                              <ShieldCheck className="w-3 h-3 text-emerald-600" /> No Damage
                            </span>
                          ) : item.cargoCondition === 'minor-scratches' ? (
                            <span className="text-[9px] font-black text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              ⚠️ Minor Scratches
                            </span>
                          ) : item.cargoCondition === 'damaged' ? (
                            <span className="text-[9px] font-black text-rose-800 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                              ❌ Damaged
                            </span>
                          ) : (
                            <span className="text-[9px] text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-black">
                              ⏳ Pending Checking
                            </span>
                          )}
                          {(() => {
                            const info = getItemAssignmentInfo(item);
                            if (!info.isAssigned) return null;
                            return (
                              <>
                                <span className="text-[9px] font-black text-indigo-800 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded inline-flex items-center gap-0.5">
                                  <UserCheck className="w-2.5 h-2.5 text-indigo-600" />
                                  {info.assignedWorkerName}
                                </span>
                                <span
                                  className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded border inline-flex items-center gap-0.5 ${
                                    info.workStatus === 'completed'
                                      ? 'bg-emerald-600 text-white border-emerald-700'
                                      : info.workStatus === 'in-progress'
                                      ? 'bg-indigo-600 text-white border-indigo-700'
                                      : 'bg-amber-100 text-amber-900 border-amber-300'
                                  }`}
                                >
                                  {info.workStatus === 'completed'
                                    ? 'Completed'
                                    : info.workStatus === 'in-progress'
                                    ? 'In-Progress'
                                    : info.hasWorkerAck
                                    ? 'Acknowledge (Confirmed)'
                                    : 'Acknowledge'}
                                </span>
                              </>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${
                              item.status === 'available'
                                ? 'bg-emerald-100 text-emerald-800'
                                : item.status === 'in-use'
                                ? 'bg-indigo-100 text-indigo-800'
                                : item.status === 'drawback'
                                ? 'bg-violet-100 text-violet-800 border border-violet-300'
                                : item.status === 'exported'
                                ? 'bg-blue-100 text-blue-800'
                                : item.status === 'in-transit'
                                ? 'bg-cyan-100 text-cyan-800'
                                : item.status === 'customs-hold'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {item.status === 'drawback' ? 'DRAWBACK 12M' : item.status}
                          </span>
                          {isDrawbackItem(item) && (
                            <span className="text-[9px] font-mono font-bold text-violet-800">
                              {item.drawbackTaxPaidImportNo ? `TaxPaid: ${item.drawbackTaxPaidImportNo}` : ''}
                              {item.drawbackExportNo ? ` • Exp: ${item.drawbackExportNo}` : ''}
                              {item.drawbackReturnImportNo ? ` • Ret: ${item.drawbackReturnImportNo}` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setSelectedCheckItem(item)}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg"
                            title="Worker Physical Check & Cargo Damage Checklist"
                          >
                            <ClipboardCheck className="w-4 h-4" />
                          </button>
                          {isSupervisorUser && (
                            <>
                              <button
                                onClick={() => handleOpenDrawbackModal([item])}
                                className="p-1.5 text-violet-600 hover:bg-violet-50 rounded-lg cursor-pointer"
                                title="Drawback 12-Month Privilege & Return Tracking"
                              >
                                <RotateCcw className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => {
                                  setCheckedItemIds([item.id]);
                                  setIsExportCustomsModalOpen(true);
                                }}
                                className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg"
                                title="Move Out to Export"
                              >
                                <Send className="w-4 h-4" />
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => setSelectedQrItem(item)}
                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg"
                            title="Print QR Label"
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                          {canUserEditPhysicalCheck(item) && (
                            <button
                              onClick={() => handleOpenEdit(item)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
                              title="Edit"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {isAdminUser && (
                            <button
                              onClick={() => handleDeleteItem(item.id, item.itemNumber || item.name)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                              title="Cut Out / Delete (Admin only)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                          );
                        })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Form Modal */}
      {isFormModalOpen && createPortal(
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[4000] flex items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col border-0 sm:border sm:border-slate-200">
            <div className="px-4 py-3.5 sm:p-6 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black shrink-0">
                  <Package className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-lg font-black uppercase text-slate-900 tracking-tight truncate">
                    {editingItem ? 'Edit Inventory Item' : 'Register New Inventory Item'}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate">Record specifications, customs clearance, and location</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="p-2 hover:bg-slate-200 rounded-full transition-colors shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-6 space-y-5">
              {/* Row 1: Item Number & Item Name */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">
                    List Number / Item ID *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder="e.g. SDX-INV-2024-001"
                      value={itemNumber}
                      onChange={(e) => setItemNumber(e.target.value)}
                      className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-black focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setItemNumber(`SDX-INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`)}
                      className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-[10px] font-bold"
                      title="Auto-generate ID"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">
                    Item Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. High Pressure Subsea Manifold"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              {/* Classification Mode Selector: Asset vs M&S vs Chemical (Dry/Liquid & DG/Non-DG) */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <label className="block text-[10px] font-black uppercase text-slate-600 tracking-wider">
                  Inventory Mode / Classification (หมวดหมู่หลัก)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setClassification('asset')}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      classification === 'asset'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-indigo-700 border-slate-200 hover:bg-indigo-50'
                    }`}
                  >
                    <Box className="w-4 h-4" />
                    <span>Asset (Fixed)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setClassification('ms_spare_part')}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      classification === 'ms_spare_part'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-white text-emerald-700 border-slate-200 hover:bg-emerald-50'
                    }`}
                  >
                    <Layers className="w-4 h-4" />
                    <span>M&amp;S (Spare Part)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setClassification('chemical');
                      if (type === 'Equipment' || type === 'Spare Parts') {
                        setType('Chemical / Hazardous');
                      }
                      if (isToteTankItem(name, type)) {
                        setChemicalInsideConfirmed(true);
                      }
                    }}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      classification === 'chemical'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-white text-purple-700 border-slate-200 hover:bg-purple-50'
                    }`}
                  >
                    <FlaskConical className="w-4 h-4" />
                    <span>Chemical (สารเคมี)</span>
                  </button>
                </div>

                {classification === 'chemical' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-purple-200/80 bg-purple-50/70 p-3 rounded-xl border border-purple-200">
                    <div>
                      <label className="block text-[10px] font-black uppercase text-purple-900 tracking-wider mb-1.5">
                        ประเภทสารเคมี (Chemical Form)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setChemicalForm('dry_chemical')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            chemicalForm === 'dry_chemical'
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50'
                          }`}
                        >
                          <Box className="w-3.5 h-3.5" />
                          <span>Dry Chemical</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setChemicalForm('liquid_chemical')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            chemicalForm === 'liquid_chemical'
                              ? 'bg-cyan-600 text-white border-cyan-600 shadow-xs'
                              : 'bg-white text-cyan-800 border-cyan-200 hover:bg-cyan-50'
                          }`}
                        >
                          <Droplets className="w-3.5 h-3.5" />
                          <span>Liquid Chemical</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-black uppercase text-purple-900 tracking-wider mb-1.5">
                        ชนิดสินค้า (Hazard Classification)
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDangerousGoodsType('dangerous_goods')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            dangerousGoodsType === 'dangerous_goods'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : 'bg-white text-rose-800 border-rose-200 hover:bg-rose-50'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Dangerous Goods</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDangerousGoodsType('non_dangerous_goods')}
                          className={`px-2.5 py-2 rounded-xl border text-[11px] font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            dangerousGoodsType === 'non_dangerous_goods'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                              : 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50'
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Non-Dangerous</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {(classification === 'chemical' || isToteTankItem(name, type) || chemicalInsideConfirmed) && (
                  <div className="p-3 bg-white rounded-xl border border-purple-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                        <FlaskConical className="w-3.5 h-3.5 text-purple-600" />
                        <span>Tote Tank / Chemical Inside Details</span>
                      </span>
                      <label className="flex items-center gap-1.5 text-xs font-black text-purple-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={chemicalInsideConfirmed}
                          onChange={(e) => setChemicalInsideConfirmed(e.target.checked)}
                          className="accent-purple-600 w-3.5 h-3.5"
                        />
                        <span>Confirm Chemical Inside</span>
                      </label>
                    </div>

                    {(chemicalInsideConfirmed || classification === 'chemical') && (
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <div className="sm:col-span-6">
                          <label className="block text-[9px] font-black uppercase text-purple-800 tracking-wider mb-1">
                            Chemical Name {chemicalInsideConfirmed ? '*' : ''}
                          </label>
                          <input
                            type="text"
                            required={chemicalInsideConfirmed}
                            placeholder="e.g. Methanol, Corrosion Inhibitor..."
                            value={chemicalName}
                            onChange={(e) => setChemicalName(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-purple-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-purple-500"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[9px] font-black uppercase text-purple-800 tracking-wider mb-1">
                            Remaining Qty {chemicalInsideConfirmed ? '*' : ''}
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            max={remainingChemicalUnit === 'percentage' ? 100 : undefined}
                            required={chemicalInsideConfirmed}
                            placeholder={remainingChemicalUnit === 'percentage' ? '0-100' : 'e.g. 500'}
                            value={remainingChemicalAmount}
                            onChange={(e) => setRemainingChemicalAmount(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-purple-200 rounded-xl text-xs font-mono font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[9px] font-black uppercase text-purple-800 tracking-wider mb-1">
                            Unit
                          </label>
                          <select
                            value={remainingChemicalUnit}
                            onChange={(e) =>
                              setRemainingChemicalUnit(e.target.value as 'liters' | 'gals' | 'percentage')
                            }
                            className="w-full px-2.5 py-2 bg-slate-50 border border-purple-200 rounded-xl text-xs font-black text-purple-950 outline-none focus:ring-2 focus:ring-purple-500"
                          >
                            <option value="liters">Liters (L)</option>
                            <option value="gals">Gallons (gals)</option>
                            <option value="percentage">Percentage (%)</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Row 2: Category & Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider">
                      Category / Type (Free Form)
                    </label>
                    <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                      Free Form
                    </span>
                  </div>
                  <input
                    type="text"
                    list="inventory-category-suggestions"
                    placeholder="e.g. Equipment, Spare Parts, Custom..."
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <datalist id="inventory-category-suggestions">
                    <option value="Equipment" />
                    <option value="Machinery" />
                    <option value="Tool" />
                    <option value="Vehicle" />
                    <option value="Chemical / Hazardous" />
                    <option value="Electrical / Instrumentation" />
                    <option value="Spare Parts" />
                    <option value="Safety Gear" />
                    <option value="Well Testing Iron" />
                    <option value="Subsea Cargo Basket" />
                    <option value="Lab Cabin / Container" />
                  </datalist>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                  >
                    <option value="available">Available (In Stock)</option>
                    <option value="in-use">In-Use (Field Assigned)</option>
                    <option value="in-transit">In Transit (Logistics)</option>
                    <option value="customs-hold">Customs Hold</option>
                    <option value="drawback">Drawback (12M Free Zone Privilege)</option>
                    <option value="exported">Exported Out</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="retired">Retired</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">
                    Quantity & Unit
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="1"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-16 px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-center outline-none"
                    />
                    <input
                      type="text"
                      placeholder="unit (pcs/sets)"
                      value={unit}
                      onChange={(e) => setUnit(e.target.value)}
                      className="flex-1 px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Row 3: Dimensions & Weight */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100">
                <div>
                  <label className="block text-[10px] font-black uppercase text-slate-700 tracking-wider mb-1 flex items-center gap-1.5">
                    <Box className="w-3.5 h-3.5 text-slate-500" /> Physical Dimension (L x W x H)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 150 x 100 x 180 cm or 2.5 x 1.2 m"
                    value={dimensions}
                    onChange={(e) => setDimensions(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase text-indigo-900 tracking-wider mb-1 flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-indigo-600" /> Total Weight
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 450 kg, 2.5 Tons, 85 lbs"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-black text-indigo-950 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>

              {/* Row 4: Customs Classification (HS Code, Import & Export Custom Numbers) */}
              <div className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-100 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-black uppercase text-indigo-950 tracking-wider">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  Customs & Trade Classification
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[9px] font-black uppercase text-indigo-800 tracking-wider mb-1">
                      HS CODE (Harmonized Code)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 8471.30.00, 8481.80"
                      value={hsCode}
                      onChange={(e) => setHsCode(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-black text-indigo-900 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-black uppercase text-emerald-800 tracking-wider mb-1">
                      Import Customs Number
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. IMP-TH-2024-9981"
                      value={importCustomsNumber}
                      onChange={(e) => setImportCustomsNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-mono font-bold text-emerald-900 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-black uppercase text-blue-800 tracking-wider mb-1">
                      Export Customs Number
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. EXP-TH-2024-4421"
                      value={exportCustomsNumber}
                      onChange={(e) => setExportCustomsNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl text-xs font-mono font-bold text-blue-900 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[9px] font-black uppercase text-emerald-800 tracking-wider mb-1">
                      Shipment Owner Name (เจ้าของสินค้า)
                    </label>
                    <input
                      type="text"
                      placeholder="Type owner / client name..."
                      value={shipmentOwner}
                      onChange={(e) => setShipmentOwner(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-bold text-emerald-950 focus:ring-2 focus:ring-emerald-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-black uppercase text-indigo-800 tracking-wider mb-1">
                      Customs Declaration No. (กศก.99/1 Group Key)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. A010-0-6911-17021"
                      value={customsDeclarationNumber}
                      onChange={(e) => setCustomsDeclarationNumber(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-bold text-indigo-900 focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                </div>

                {status === 'drawback' && (
                  <div className="p-3.5 bg-violet-50 border border-violet-200 rounded-xl space-y-3 mt-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[10px] font-black uppercase tracking-wider text-violet-950 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-violet-700" />
                        12-Month Drawback Tax-Paid Privilege Details
                      </span>
                      <select
                        value={drawbackStage}
                        onChange={(e) => setDrawbackStage(e.target.value as any)}
                        className="px-2.5 py-1 bg-white border border-violet-300 rounded-lg text-[11px] font-black text-violet-950 outline-none"
                      >
                        <option value="tax_paid_privilege">Tax-Paid Active (In Thailand)</option>
                        <option value="exported_on_privilege">Exported Using 12M Privilege</option>
                        <option value="returned_to_thailand">Returned / Back-loaded to TH (No Tax)</option>
                        <option value="expired">Expired</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[9px] font-black uppercase text-violet-800 mb-1">
                          Tax-Paid Import Clearance No. *
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. A010-0-6911-TAXPAID"
                          value={drawbackTaxPaidImportNo}
                          onChange={(e) => setDrawbackTaxPaidImportNo(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-mono font-bold text-violet-950 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-black uppercase text-violet-800 mb-1">
                          Tax-Paid Date (Start 12M)
                        </label>
                        <input
                          type="date"
                          value={drawbackTaxPaidDate}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrawbackTaxPaidDate(val);
                            const nextExp = addTwelveMonthsDate(val);
                            if (nextExp) setDrawbackPrivilegeExpiryDate(nextExp);
                          }}
                          className="w-full px-2.5 py-1.5 bg-white border border-violet-200 rounded-lg text-xs font-bold outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-black uppercase text-violet-800 mb-1">
                          12M Privilege Expiry
                        </label>
                        <input
                          type="date"
                          value={drawbackPrivilegeExpiryDate}
                          onChange={(e) => setDrawbackPrivilegeExpiryDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-amber-50 border border-amber-300 rounded-lg text-xs font-mono font-bold outline-none"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[9px] font-black uppercase text-blue-800 mb-1">
                          Export Clearance No. (Using Privilege)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. EXP-2026-884210"
                          value={drawbackExportNo}
                          onChange={(e) => setDrawbackExportNo(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-blue-200 rounded-lg text-xs font-mono font-bold text-blue-950 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] font-black uppercase text-emerald-800 mb-1">
                          Return / Back-load Import No. (TH Tax-Free)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. A010-0-7002-RETURN"
                          value={drawbackReturnImportNo}
                          onChange={(e) => setDrawbackReturnImportNo(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg text-xs font-mono font-bold text-emerald-950 outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 5: Photos Upload / Camera Capture (Max 4 Pictures) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase text-slate-500 tracking-wider flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Photos of Item (Max {MAX_INVENTORY_PHOTOS} Pictures)</span>
                  </label>
                  <span className="text-[10px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-full">
                    {photoUrls.length} / {MAX_INVENTORY_PHOTOS}
                  </span>
                </div>

                {photoUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {photoUrls.map((src, idx) => (
                      <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-slate-300 bg-slate-100">
                        <img
                          src={src}
                          alt={`Item photo ${idx + 1}`}
                          onClick={() =>
                            setPhotoViewer({
                              photos: photoUrls,
                              index: idx,
                              title: name || itemNumber || 'Item Photos'
                            })
                          }
                          className="w-full h-full object-cover cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => setPhotoUrls((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-full shadow-sm cursor-pointer"
                          title="Remove photo"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {photoUrls.length < MAX_INVENTORY_PHOTOS && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{isCompressingPhotos ? 'Processing...' : 'Snap Camera'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handlePhotoUpload}
                          disabled={isCompressingPhotos}
                          className="hidden"
                        />
                      </label>
                      <label className="px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photos ({MAX_INVENTORY_PHOTOS - photoUrls.length} left)</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handlePhotoUpload}
                          disabled={isCompressingPhotos}
                          className="hidden"
                        />
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Or paste image URL (https://...)"
                        value={photoUrlInput}
                        onChange={(e) => setPhotoUrlInput(e.target.value)}
                        className="flex-1 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const trimmed = photoUrlInput.trim();
                          if (!trimmed) return;
                          if (photoUrls.length >= MAX_INVENTORY_PHOTOS) {
                            showToast(`Maximum ${MAX_INVENTORY_PHOTOS} photos allowed`, 'error');
                            return;
                          }
                          setPhotoUrls((prev) => [...prev, trimmed].slice(0, MAX_INVENTORY_PHOTOS));
                          setPhotoUrlInput('');
                        }}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Add URL
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Row 6: Area Remark & GPS Coordinates */}
              <div className="p-4 bg-amber-50/70 rounded-2xl border border-amber-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-black uppercase text-amber-950 tracking-wider">
                    <MapPin className="w-4 h-4 text-amber-600" />
                    Storage Area & GPS Location
                  </div>

                  <button
                    type="button"
                    onClick={handleDetectGPS}
                    disabled={isDetectingGps}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-xs"
                  >
                    <Crosshair className={`w-3 h-3 ${isDetectingGps ? 'animate-spin' : ''}`} />
                    {isDetectingGps ? 'Detecting...' : 'Detect Current GPS'}
                  </button>
                </div>

                {/* Structured Warehouse Map & Rack/Row Selector */}
                {warehouseMaps.length > 0 && (() => {
                  const chosenWh = warehouseMaps.find((w) => w.id === selectedWarehouseIdForm) || null;
                  const chosenZone = chosenWh?.zones.find((z) => z.id === selectedWarehouseZoneIdForm) || null;
                  return (
                    <div className="p-3 bg-white/90 border border-amber-200 rounded-xl space-y-2.5">
                      <div className="text-[10px] font-black uppercase text-indigo-900 tracking-wider flex items-center gap-1.5">
                        <Warehouse className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Assign to Drawn Warehouse &amp; Rack / Row</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[9px] font-bold text-slate-600 mb-1">Warehouse</label>
                          <select
                            value={selectedWarehouseIdForm}
                            onChange={(e) => {
                              const nextWhId = e.target.value;
                              setSelectedWarehouseIdForm(nextWhId);
                              setSelectedWarehouseZoneIdForm('');
                            }}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none"
                          >
                            <option value="">Not mapped to warehouse floor plan</option>
                            {warehouseMaps.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.code} — {w.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold text-slate-600 mb-1">Rack / Row / Area</label>
                          <select
                            value={selectedWarehouseZoneIdForm}
                            disabled={!chosenWh}
                            onChange={(e) => setSelectedWarehouseZoneIdForm(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 outline-none disabled:opacity-50"
                          >
                            <option value="">General Warehouse Area</option>
                            {(chosenWh?.zones || [])
                              .filter((z) => z.zoneType !== 'aisle')
                              .map((z) => (
                                <option key={z.id} value={z.id}>
                                  {z.code} — {z.label}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                      {chosenWh && (
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[9px] font-bold text-slate-600 mb-1">Row</label>
                            <select
                              value={rowCodeForm}
                              onChange={(e) => setRowCodeForm(e.target.value)}
                              className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                            >
                              <option value="">Any Row</option>
                              {Array.from({ length: Math.max(chosenZone?.rowsCount || 6, 1) }).map((_, idx) => (
                                <option key={idx} value={`Row ${idx + 1}`}>
                                  Row {idx + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[9px] font-bold text-slate-600 mb-1">Shelf Level</label>
                            <select
                              value={shelfLevelForm}
                              onChange={(e) => setShelfLevelForm(e.target.value)}
                              className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                            >
                              <option value="">Ground / Floor</option>
                              {Array.from({ length: Math.max(chosenZone?.levelsCount || 4, 1) }).map((_, idx) => (
                                <option key={idx} value={`Level ${idx + 1}`}>
                                  Level {idx + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[9px] font-bold text-slate-600 mb-1">Bin / Slot</label>
                            <input
                              type="text"
                              value={binCodeForm}
                              onChange={(e) => setBinCodeForm(e.target.value)}
                              placeholder="Bin 01"
                              className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div>
                  <label className="block text-[9px] font-black uppercase text-amber-900 tracking-wider mb-1">
                    Area Remark / Location Description
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Warehouse A - Bay 4 Hazardous Energy Isolation Zone / Section B"
                    value={areaRemark}
                    onChange={(e) => setAreaRemark(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-amber-200 rounded-xl text-xs font-bold text-amber-950 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[8px] font-black uppercase text-amber-800 tracking-wider mb-1">
                      Latitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. 13.7563"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs font-mono font-bold text-amber-900 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[8px] font-black uppercase text-amber-800 tracking-wider mb-1">
                      Longitude
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="e.g. 100.5018"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs font-mono font-bold text-amber-900 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-400 tracking-wider mb-1">
                  Item Description & Operational Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Special handling notes, safety requirements, calibration expiry..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                />
              </div>

              {/* Form Action Buttons */}
              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-7 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 flex items-center gap-2 transition-all active:scale-95"
                >
                  {isSubmitting ? 'Saving...' : editingItem ? 'Save Changes' : 'Register Inventory Item'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* QR & Barcode Label Modal */}
      {selectedQrItem && createPortal(
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[4020] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-md my-auto">
            <BarcodeQrLabel item={selectedQrItem} onClose={() => setSelectedQrItem(null)} />
          </div>
        </div>,
        document.body
      )}

      {/* Interactive Photo Zoom In / Zoom Out & Move Modal (up to 4 photos) */}
      {photoViewer && (
        <PhotoZoomModal
          photos={photoViewer.photos}
          initialIndex={photoViewer.index}
          title={photoViewer.title}
          onClose={() => setPhotoViewer(null)}
        />
      )}

      {/* Import Customs Clearance Modal (กศก.99/1) */}
      <ImportCustomsClearanceModal
        isOpen={isImportCustomsModalOpen}
        onClose={() => setIsImportCustomsModalOpen(false)}
        onSuccess={() => showToast('Import customs clearance items & PDF evidence synced to inventory', 'success')}
        showToast={showToast}
        existingAssets={items}
        currentUser={{
          uid: currentUser?.uid,
          name: currentUser?.name,
          role: currentUser?.role,
          email: currentUser?.email
        }}
      />

      {/* Export Customs Dispatcher Modal */}
      <ExportCustomsModal
        isOpen={isExportCustomsModalOpen}
        onClose={() => setIsExportCustomsModalOpen(false)}
        selectedItems={
          checkedItemIds.length > 0
            ? items.filter((i) => checkedItemIds.includes(i.id))
            : filteredItems
        }
        onSuccess={() => setCheckedItemIds([])}
        showToast={showToast}
      />

      {/* Worker Cargo Physical Check & Receiving Damage Inspection Modal */}
      <CargoPhysicalCheckModal
        isOpen={!!selectedCheckItem}
        onClose={() => setSelectedCheckItem(null)}
        item={selectedCheckItem}
        workerName={currentUser?.name || 'SDX Inspector'}
        workerUid={currentUser?.uid || 'worker-physical-check'}
        workerCompany={currentUser?.company || ''}
        currentUserRole={currentUser?.role || 'supervisor'}
        workers={workers}
        tasks={tasks}
        onSuccess={() => showToast('Worker physical check & cargo receiving checklist saved', 'success')}
        showToast={showToast}
      />

      {/* In-App Confirmation Modal (replaces iframe-blocked window.confirm) */}
      {confirmDialog && createPortal(
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-[4100] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className={`p-5 flex items-center gap-3 ${confirmDialog.variant === 'warning' ? 'bg-amber-50 border-b border-amber-200' : 'bg-rose-50 border-b border-rose-200'}`}>
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${confirmDialog.variant === 'warning' ? 'bg-amber-500 text-white' : 'bg-rose-600 text-white'}`}>
                {confirmDialog.variant === 'warning' ? <RefreshCw className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
              </div>
              <div>
                <h4 className="text-sm font-black uppercase tracking-tight text-slate-900">
                  {confirmDialog.title}
                </h4>
                <p className="text-xs text-slate-600 font-medium mt-0.5">
                  Please confirm this database action
                </p>
              </div>
            </div>

            <div className="p-5 text-xs text-slate-700 font-medium leading-relaxed">
              {confirmDialog.message}
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                disabled={isBulkActionLoading}
                className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBulkActionLoading}
                onClick={async () => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  await action();
                }}
                className={`px-5 py-2 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all active:scale-95 disabled:opacity-50 cursor-pointer ${
                  confirmDialog.variant === 'warning'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* In-App Stored Import Customs Declaration (กศก.99/1) PDF Evidence Viewer */}
      {evidencePdfModal && createPortal(
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[4150] flex items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-5xl h-[100dvh] sm:h-[88vh] flex flex-col border-0 sm:border sm:border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-black uppercase text-white tracking-wide truncate">
                    {evidencePdfModal.title}
                  </h4>
                  <p className="text-xs text-slate-400 font-mono truncate">{evidencePdfModal.fileName}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={evidencePdfModal.url}
                  download={
                    evidencePdfModal.fileName.toLowerCase().endsWith('.pdf')
                      ? evidencePdfModal.fileName
                      : `${evidencePdfModal.fileName}.pdf`
                  }
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download PDF Evidence
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (evidencePdfModal.isObjectUrl) {
                      URL.revokeObjectURL(evidencePdfModal.url);
                    }
                    setEvidencePdfModal(null);
                  }}
                  className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 bg-slate-100 p-3 overflow-hidden">
              <iframe
                src={evidencePdfModal.url}
                title="Stored Customs Declaration PDF Evidence"
                className="w-full h-full rounded-2xl border border-slate-300 bg-white shadow-inner"
              />
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Customs & Inventory History Modal */}
      {isInventoryHistoryModalOpen && (() => {
        const importMap = new Map<string, {
          key: string;
          declarationNo: string;
          docId?: string;
          fileName: string;
          staticUrl?: string;
          refCode?: string;
          invoiceNumber?: string;
          vesselName?: string;
          portOfImport?: string;
          customsReleasePlace?: string;
          receivingManifestNo?: string;
          uploadedByName?: string;
          updatedAt?: string;
          onHandCount: number;
          exportedCount: number;
          totalCount: number;
          totalUsd: number;
          warehouseAreas: string[];
        }>();

        for (const d of historyDocs) {
          const normKey = normalizeDeclarationKey(d.declarationNo) || d.id;
          importMap.set(normKey, {
            key: normKey,
            declarationNo: d.declarationNo,
            docId: d.id,
            fileName: d.fileName,
            staticUrl: d.staticUrl,
            refCode: d.refCode,
            invoiceNumber: d.invoiceNumber,
            vesselName: d.vesselName,
            portOfImport: d.portOfImport,
            customsReleasePlace: d.customsReleasePlace,
            receivingManifestNo: d.receivingManifestNo,
            uploadedByName: d.uploadedByName,
            updatedAt: d.updatedAt || d.createdAt,
            onHandCount: 0,
            exportedCount: 0,
            totalCount: 0,
            totalUsd: 0,
            warehouseAreas: d.customsReleasePlace ? [d.customsReleasePlace] : []
          });
        }

        for (const asset of items) {
          const decNo = (asset.customsDeclarationNumber || asset.importCustomsNumber || '').trim();
          if (!decNo || decNo === 'N/A' || decNo === 'PENDING-EXPORT') continue;
          const normKey = normalizeDeclarationKey(decNo);
          const preset = getPresetCustomsPdfInfo(decNo);
          const existing = importMap.get(normKey) || {
            key: normKey,
            declarationNo: decNo,
            docId: asset.customsPdfDocId,
            fileName: asset.customsPdfFileName || preset?.fileName || `${decNo}.pdf`,
            staticUrl: asset.customsPdfUrl || preset?.url,
            refCode: asset.customsRefCode,
            invoiceNumber: asset.invoiceNumber,
            vesselName: asset.vesselName,
            portOfImport: asset.portOfImport,
            customsReleasePlace: asset.customsReleasePlace,
            receivingManifestNo: asset.receivingManifestNo,
            updatedAt: asset.receivedAt || asset.createdAt,
            onHandCount: 0,
            exportedCount: 0,
            totalCount: 0,
            totalUsd: 0,
            warehouseAreas: []
          };

          existing.totalCount += 1;
          if (isExportedItem(asset)) existing.exportedCount += 1;
          else existing.onHandCount += 1;
          existing.totalUsd += Number(asset.cifPriceUsd) || 0;

          if (!existing.docId && asset.customsPdfDocId) existing.docId = asset.customsPdfDocId;
          if (!existing.staticUrl && (asset.customsPdfUrl || preset?.url)) {
            existing.staticUrl = asset.customsPdfUrl || preset?.url;
          }
          if (!existing.receivingManifestNo && asset.receivingManifestNo) {
            existing.receivingManifestNo = asset.receivingManifestNo;
          }
          const areaLabel = (asset.warehouseLocation || asset.areaRemark || '').trim();
          if (areaLabel && !existing.warehouseAreas.includes(areaLabel)) {
            existing.warehouseAreas.push(areaLabel);
          }

          importMap.set(normKey, existing);
        }

        const exportMap = new Map<string, {
          exportNo: string;
          destination: string;
          exportDate: string;
          itemsCount: number;
          totalUsd: number;
          sourceImports: Array<{ decNo: string; docId?: string; staticUrl?: string; fileName?: string }>;
        }>();

        for (const asset of items) {
          if (!isExportedItem(asset)) continue;
          const exportNo = (asset.exportDeclarationNumber || asset.exportCustomsNumber || 'EXPORT-BATCH').trim();
          const existingExp = exportMap.get(exportNo) || {
            exportNo,
            destination: asset.exportDestination || 'International Dispatch',
            exportDate: asset.exportDate || asset.createdAt,
            itemsCount: 0,
            totalUsd: 0,
            sourceImports: []
          };
          existingExp.itemsCount += 1;
          existingExp.totalUsd += Number(asset.cifPriceUsd) || 0;
          const srcDec = (asset.customsDeclarationNumber || asset.importCustomsNumber || '').trim();
          if (srcDec && srcDec !== 'N/A' && !existingExp.sourceImports.some(s => s.decNo === srcDec)) {
            const preset = getPresetCustomsPdfInfo(srcDec);
            existingExp.sourceImports.push({
              decNo: srcDec,
              docId: asset.customsPdfDocId,
              staticUrl: asset.customsPdfUrl || preset?.url,
              fileName: asset.customsPdfFileName || preset?.fileName
            });
          }
          exportMap.set(exportNo, existingExp);
        }

        const q = historySearch.trim().toLowerCase();
        const importRecords = Array.from(importMap.values())
          .filter(r =>
            !q ||
            r.declarationNo.toLowerCase().includes(q) ||
            (r.receivingManifestNo || '').toLowerCase().includes(q) ||
            (r.fileName || '').toLowerCase().includes(q) ||
            (r.invoiceNumber || '').toLowerCase().includes(q) ||
            (r.vesselName || '').toLowerCase().includes(q) ||
            r.warehouseAreas.some(a => a.toLowerCase().includes(q))
          )
          .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));

        const exportRecords = Array.from(exportMap.values())
          .filter(r =>
            !q ||
            r.exportNo.toLowerCase().includes(q) ||
            r.destination.toLowerCase().includes(q) ||
            r.sourceImports.some(s => s.decNo.toLowerCase().includes(q))
          )
          .sort((a, b) => String(b.exportDate || '').localeCompare(String(a.exportDate || '')));

        const drawbackHistoryRecords = items
          .filter(asset => isDrawbackItem(asset))
          .filter(asset =>
            !q ||
            (asset.name || '').toLowerCase().includes(q) ||
            (asset.itemNumber || '').toLowerCase().includes(q) ||
            (asset.drawbackTaxPaidImportNo || '').toLowerCase().includes(q) ||
            (asset.drawbackExportNo || '').toLowerCase().includes(q) ||
            (asset.drawbackReturnImportNo || '').toLowerCase().includes(q) ||
            (asset.customsDeclarationNumber || asset.importCustomsNumber || '').toLowerCase().includes(q)
          );

        const showImports = historyTabFilter === 'all' || historyTabFilter === 'import';
        const showExports = historyTabFilter === 'all' || historyTabFilter === 'export';
        const showDrawbacks = historyTabFilter === 'all' || historyTabFilter === 'drawback';

        return createPortal(
          <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4050] flex items-center justify-center p-0 sm:p-4">
            <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[88vh] flex flex-col border-0 sm:border sm:border-slate-200 overflow-hidden animate-in fade-in zoom-in-95">
              <div className="p-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/30 flex items-center justify-center text-amber-300">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black uppercase tracking-wide">
                      Customs &amp; Inventory History (ประวัติใบขนฯ และคลังสินค้า)
                    </h4>
                    <p className="text-xs text-slate-300">
                      Review past Import Clearances, Receiving Manifests, Export Dispatches, 12M Drawback &amp; PDF Evidence
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={refreshInventoryHistoryDocs}
                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistoryDocs ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsInventoryHistoryModalOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="p-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search Declaration No., Drawback Ref, Manifest, Destination, or PDF filename..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold flex-wrap">
                  <button
                    type="button"
                    onClick={() => setHistoryTabFilter('all')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${historyTabFilter === 'all' ? 'bg-white shadow-2xs text-indigo-700' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    All ({importRecords.length + exportRecords.length + drawbackHistoryRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryTabFilter('import')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${historyTabFilter === 'import' ? 'bg-white shadow-2xs text-emerald-700' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Import ({importRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryTabFilter('export')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${historyTabFilter === 'export' ? 'bg-white shadow-2xs text-blue-700' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Export ({exportRecords.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryTabFilter('drawback')}
                    className={`px-3 py-1 rounded-lg transition-all cursor-pointer ${historyTabFilter === 'drawback' ? 'bg-white shadow-2xs text-violet-700' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Drawback 12M ({drawbackHistoryRecords.length})
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50">
                {isLoadingHistoryDocs && importRecords.length === 0 && exportRecords.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 text-slate-500 text-xs">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                    Loading customs &amp; inventory history...
                  </div>
                ) : (
                  <>
                    {showImports && (
                      <div className="space-y-3">
                        <h5 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                          <span>Import Customs Clearances &amp; Receiving Manifests ({importRecords.length})</span>
                        </h5>
                        {importRecords.length === 0 ? (
                          <div className="p-6 text-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-400 text-xs">
                            No Import Customs Clearances recorded yet.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {importRecords.map((rec) => (
                              <div
                                key={rec.key}
                                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-1.5 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono font-black text-xs text-indigo-950 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-lg">
                                      {rec.declarationNo}
                                    </span>
                                    {rec.receivingManifestNo && (
                                      <span className="text-[10px] font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                        {rec.receivingManifestNo}
                                      </span>
                                    )}
                                    <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                      {rec.onHandCount} on-hand
                                    </span>
                                    {rec.exportedCount > 0 && (
                                      <span className="text-[11px] font-bold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                                        {rec.exportedCount} exported
                                      </span>
                                    )}
                                    {rec.totalUsd > 0 && (
                                      <span className="text-[11px] font-mono font-bold text-slate-600">
                                        ${rec.totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-600 font-medium flex items-center gap-2 flex-wrap">
                                    <span className="font-mono text-rose-700 font-bold">{rec.fileName}</span>
                                    {rec.invoiceNumber && <span>• Inv/B/L: {rec.invoiceNumber}</span>}
                                    {rec.vesselName && <span>• Vessel: {rec.vesselName}</span>}
                                    {rec.warehouseAreas.length > 0 && (
                                      <span>• Area: {rec.warehouseAreas.slice(0, 2).join(', ')}</span>
                                    )}
                                    {rec.updatedAt && <span>• {new Date(rec.updatedAt).toLocaleString()}</span>}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleViewEvidencePdf({
                                        declarationNo: rec.declarationNo,
                                        docId: rec.docId,
                                        staticUrl: rec.staticUrl,
                                        fileName: rec.fileName,
                                        key: `hist-${rec.key}`
                                      })
                                    }
                                    disabled={isLoadingEvidencePdf === `hist-${rec.key}`}
                                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" /> View PDF
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await downloadCustomsPdfEvidence({
                                        docId: rec.docId,
                                        staticUrl: rec.staticUrl,
                                        declarationNo: rec.declarationNo,
                                        fileName: rec.fileName
                                      });
                                      if (ok) showToast(`Downloaded PDF (${rec.declarationNo})`, 'success');
                                      else showToast(`No PDF evidence stored for ${rec.declarationNo}`, 'info');
                                    }}
                                    className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Download className="w-3.5 h-3.5" /> PDF
                                  </button>
                                  {rec.totalCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedDeclarationFilter(rec.declarationNo);
                                        setClassificationFilter('all');
                                        setStatusFilter('all');
                                        setIsInventoryHistoryModalOpen(false);
                                      }}
                                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <Filter className="w-3.5 h-3.5" /> View Items ({rec.totalCount})
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {showExports && (
                      <div className="space-y-3 pt-2">
                        <h5 className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                          <Send className="w-4 h-4 text-blue-600" />
                          <span>Export Customs Dispatches ({exportRecords.length})</span>
                        </h5>
                        {exportRecords.length === 0 ? (
                          <div className="p-6 text-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-400 text-xs">
                            No Export Dispatches recorded yet.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {exportRecords.map((exp) => (
                              <div
                                key={exp.exportNo}
                                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-1 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono font-black text-xs text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg">
                                      {exp.exportNo}
                                    </span>
                                    <span className="text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md">
                                      {exp.itemsCount} item(s) exported
                                    </span>
                                    <span className="text-[11px] font-bold text-blue-700">
                                      To: {exp.destination}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                                    {exp.exportDate && <span>Date: {new Date(exp.exportDate).toLocaleString()}</span>}
                                    {exp.sourceImports.length > 0 && (
                                      <span>• Import Ref: {exp.sourceImports.map(s => s.decNo).join(', ')}</span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                  {exp.sourceImports.map((src) => (
                                    <button
                                      key={src.decNo}
                                      type="button"
                                      onClick={async () => {
                                        const ok = await downloadCustomsPdfEvidence({
                                          docId: src.docId,
                                          staticUrl: src.staticUrl,
                                          declarationNo: src.decNo,
                                          fileName: src.fileName
                                        });
                                        if (ok) showToast(`Downloaded Import PDF (${src.decNo})`, 'success');
                                        else showToast(`No Import PDF stored for ${src.decNo}`, 'info');
                                      }}
                                      className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <Download className="w-3.5 h-3.5" /> Import PDF ({src.decNo})
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setClassificationFilter('exported');
                                      setSearchTerm(exp.exportNo === 'EXPORT-BATCH' ? '' : exp.exportNo);
                                      setIsInventoryHistoryModalOpen(false);
                                    }}
                                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" /> Show Exported
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {showDrawbacks && (
                      <div className="space-y-3 pt-2">
                        <h5 className="text-xs font-black uppercase tracking-wider text-violet-700 flex items-center gap-1.5">
                          <RotateCcw className="w-4 h-4 text-violet-600" />
                          <span>Free Zone 12-Month Drawback Tax-Paid Privilege ({drawbackHistoryRecords.length})</span>
                        </h5>
                        {drawbackHistoryRecords.length === 0 ? (
                          <div className="p-6 text-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-400 text-xs">
                            No Drawback 12M privilege items recorded yet.
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {drawbackHistoryRecords.map((dbItem) => {
                              const dbMeta = getDrawbackMeta(dbItem);
                              const decNo = dbItem.customsDeclarationNumber || dbItem.importCustomsNumber || '';
                              const preset = getPresetCustomsPdfInfo(decNo);
                              return (
                                <div
                                  key={dbItem.id}
                                  className="bg-white p-4 rounded-2xl border border-violet-200 shadow-2xs flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="min-w-0 space-y-1 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono font-black text-xs text-violet-950 bg-violet-50 border border-violet-200 px-2.5 py-0.5 rounded-lg">
                                        {dbItem.itemNumber || dbItem.id}
                                      </span>
                                      <span className="font-bold text-xs text-slate-900">{dbItem.name}</span>
                                      <span
                                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                          dbMeta.resolvedStage === 'returned_to_thailand'
                                            ? 'bg-emerald-600 text-white'
                                            : dbMeta.resolvedStage === 'expired'
                                            ? 'bg-rose-600 text-white'
                                            : dbMeta.resolvedStage === 'exported_on_privilege'
                                            ? 'bg-blue-600 text-white'
                                            : 'bg-violet-700 text-white'
                                        }`}
                                      >
                                        {dbMeta.resolvedStage === 'returned_to_thailand'
                                          ? 'Returned to TH (No Tax)'
                                          : dbMeta.resolvedStage === 'expired'
                                          ? 'Expired'
                                          : dbMeta.resolvedStage === 'exported_on_privilege'
                                          ? 'Exported on Privilege'
                                          : 'Tax-Paid Ready'}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-600 flex items-center gap-3 flex-wrap">
                                      <span>
                                        Tax-Paid Import: <strong className="font-mono text-violet-950">{dbItem.drawbackTaxPaidImportNo || 'N/A'}</strong>
                                      </span>
                                      {dbMeta.expiryDate && (
                                        <span>
                                          12M Expiry: <strong className="font-mono">{dbMeta.expiryDate}</strong>
                                          {dbMeta.daysLeft !== null && dbMeta.resolvedStage !== 'returned_to_thailand'
                                            ? ` (${dbMeta.daysLeft >= 0 ? `${dbMeta.daysLeft}d left` : 'Expired'})`
                                            : ''}
                                        </span>
                                      )}
                                      {dbItem.drawbackExportNo && (
                                        <span>
                                          Export Clearance: <strong className="font-mono text-blue-900">{dbItem.drawbackExportNo}</strong>
                                        </span>
                                      )}
                                      {dbItem.drawbackReturnImportNo && (
                                        <span>
                                          Return TH Clearance: <strong className="font-mono text-emerald-900">{dbItem.drawbackReturnImportNo}</strong>
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                    {(dbItem.customsPdfDocId || dbItem.customsPdfUrl || preset) && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          const ok = await downloadCustomsPdfEvidence({
                                            docId: dbItem.customsPdfDocId,
                                            staticUrl: dbItem.customsPdfUrl,
                                            declarationNo: decNo,
                                            fileName: dbItem.customsPdfFileName || preset?.fileName
                                          });
                                          if (ok) showToast(`Downloaded Import PDF (${decNo})`, 'success');
                                          else showToast(`No Import PDF stored for ${decNo}`, 'info');
                                        }}
                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <Download className="w-3.5 h-3.5" /> Import PDF
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setClassificationFilter('drawback');
                                        setDrawbackStageFilter('all');
                                        setIsInventoryHistoryModalOpen(false);
                                      }}
                                      className="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" /> View in Drawback
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Reply / Live Chat to Task Assigner or Assigned Worker Modal */}
      {replyTargetModal && createPortal(
        (() => {
          const modalChatEntries = getItemChatEntries(replyTargetModal.item, replyTargetModal.taskId);
          const recipientLabel = isSupervisorUser
            ? replyTargetModal.workerName || 'Assigned Worker'
            : `${replyTargetModal.assignerName} (${replyTargetModal.assignerRoleLabel})`;

          return (
            <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4060] flex items-center justify-center p-3 sm:p-4">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 flex flex-col max-h-[90vh]">
                <div className="p-4 sm:p-5 bg-gradient-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-indigo-500/25 border border-indigo-400/30 flex items-center justify-center text-cyan-300 shrink-0">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-black uppercase tracking-tight truncate">
                        {isSupervisorUser ? 'Task Chat with Worker' : 'Reply to Task Assigner'}
                      </h4>
                      <p className="text-[11px] text-indigo-200 truncate">
                        To: <strong className="text-white">{recipientLabel}</strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTargetModal(null)}
                    className="p-1.5 bg-white/10 hover:bg-white/20 rounded-xl text-white cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSendAssignerReply} className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-xs space-y-1">
                    <span className="text-[10px] font-black uppercase text-slate-400 block">Reference Task / Item</span>
                    <p className="font-bold text-slate-900 break-words">{replyTargetModal.taskTitle}</p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {replyTargetModal.item.itemNumber || replyTargetModal.item.id} • {replyTargetModal.item.name}
                    </p>
                  </div>

                  {/* Conversation History */}
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 max-h-52 overflow-y-auto space-y-2">
                    {modalChatEntries.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic text-center py-3">
                        No messages yet — send the first message below
                      </p>
                    ) : (
                      modalChatEntries.map((entry) => (
                        <div
                          key={entry.key}
                          className={`flex flex-col ${entry.isMine ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs shadow-2xs ${
                              entry.isMine
                                ? 'bg-indigo-600 text-white rounded-br-xs'
                                : 'bg-white text-slate-800 border border-slate-200 rounded-bl-xs'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                              <span className={`text-[10px] font-black ${entry.isMine ? 'text-indigo-100' : 'text-indigo-700'}`}>
                                {entry.isMine ? 'You' : entry.senderName}
                              </span>
                              <span
                                className={`text-[9px] font-bold uppercase px-1 rounded ${
                                  entry.isMine
                                    ? 'bg-white/15 text-cyan-200'
                                    : entry.isAssignerSide
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                }`}
                              >
                                {entry.senderRole}
                              </span>
                              {entry.timestamp && (
                                <span className={`text-[9px] font-mono ${entry.isMine ? 'text-indigo-200' : 'text-slate-400'}`}>
                                  {new Date(entry.timestamp).toLocaleString([], {
                                    month: 'short',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })}
                                </span>
                              )}
                            </div>
                            <p className="leading-snug break-words whitespace-pre-wrap">{entry.text}</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(isSupervisorUser
                      ? [
                          'Please inspect and upload up to 4 photos',
                          'Confirmed received — thank you',
                          'Please double check dimensions & weight',
                          'Urgent: prioritize this item today'
                        ]
                      : [
                          'Received & starting physical check',
                          'Need clarification on item',
                          'Completed physical check — ready to review',
                          'Found cargo/document issue'
                        ]
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReplyDraftText(preset)}
                        className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-[10px] font-bold cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1.5">
                      Message to {recipientLabel} *
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={replyDraftText}
                      onChange={(e) => setReplyDraftText(e.target.value)}
                      placeholder={`Write your message to ${recipientLabel}...`}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium text-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setReplyTargetModal(null)}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      disabled={isSendingAssignerReply || !replyDraftText.trim()}
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isSendingAssignerReply ? 'Sending...' : 'Send Message'}</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })(),
        document.body
      )}

      {/* Drawback 12-Month Privilege & Back-load Return Tracker Modal */}
      {drawbackModalState && createPortal(
        <div className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[4040] flex items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col border-0 sm:border sm:border-slate-200 animate-in fade-in zoom-in-95">
            <div className="p-4 sm:p-5 bg-gradient-to-r from-violet-950 via-indigo-950 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-violet-500/25 border border-violet-400/40 flex items-center justify-center text-violet-200 shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm sm:text-base font-black uppercase tracking-tight truncate">
                    Drawback 12-Month Privilege Tracker
                  </h4>
                  <p className="text-[11px] text-violet-200 truncate">
                    {drawbackModalState.modeLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawbackModalState(null)}
                className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDrawbackModal} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              <div className="p-3 bg-violet-50 border border-violet-200 rounded-2xl text-xs text-violet-950">
                Free Zone items with import duty/tax paid receive a <strong>12-month Drawback privilege</strong> to export and return/back-load to Thailand without paying import tax again.
              </div>

              {/* Stage Selector */}
              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 tracking-wider mb-1.5">
                  Drawback Privilege Lifecycle Stage *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDbStage('tax_paid_privilege')}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      dbStage === 'tax_paid_privilege'
                        ? 'bg-violet-700 text-white border-violet-700 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-violet-50'
                    }`}
                  >
                    <span className="text-[11px] font-black uppercase block">1. Import Tax Paid</span>
                    <span className={`text-[10px] ${dbStage === 'tax_paid_privilege' ? 'text-violet-100' : 'text-slate-500'}`}>
                      12M privilege started
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDbStage('exported_on_privilege');
                      if (!dbExportDate) setDbExportDate(new Date().toISOString().split('T')[0]);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      dbStage === 'exported_on_privilege'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    <span className="text-[11px] font-black uppercase block">2. Exported on Privilege</span>
                    <span className={`text-[10px] ${dbStage === 'exported_on_privilege' ? 'text-blue-100' : 'text-slate-500'}`}>
                      Track Export Clearance No.
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDbStage('returned_to_thailand');
                      if (!dbReturnDate) setDbReturnDate(new Date().toISOString().split('T')[0]);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                      dbStage === 'returned_to_thailand'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50'
                    }`}
                  >
                    <span className="text-[11px] font-black uppercase block">3. Returned to Thailand</span>
                    <span className={`text-[10px] ${dbStage === 'returned_to_thailand' ? 'text-emerald-100' : 'text-slate-500'}`}>
                      Back-loaded (No tax again)
                    </span>
                  </button>
                </div>
              </div>

              {/* Step 1: Tax-Paid Import Clearance */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                <h5 className="text-[11px] font-black uppercase text-violet-900 tracking-wider">
                  Step 1 • Import Tax-Paid Customs Clearance (Start 12-Month Privilege)
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      Tax-Paid Import Clearance No. *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. A010-0-6911-TAXPAID"
                      value={dbTaxPaidImportNo}
                      onChange={(e) => setDbTaxPaidImportNo(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-violet-300 rounded-xl font-mono font-bold text-violet-950 outline-none focus:ring-2 focus:ring-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      Import Tax Paid Amount (THB, Optional)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="e.g. 45000"
                      value={dbTaxAmountThb}
                      onChange={(e) => setDbTaxAmountThb(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-800 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                      Tax-Paid Date (Privilege Start)
                    </label>
                    <input
                      type="date"
                      value={dbTaxPaidDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDbTaxPaidDate(val);
                        const nextExp = addTwelveMonthsDate(val);
                        if (nextExp) setDbExpiryDate(nextExp);
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-amber-800 mb-1">
                      12-Month Privilege Expiry Date
                    </label>
                    <input
                      type="date"
                      value={dbExpiryDate}
                      onChange={(e) => setDbExpiryDate(e.target.value)}
                      className="w-full px-3 py-2 bg-amber-50 border border-amber-300 rounded-xl font-mono font-black text-amber-950 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Step 2: Export Clearance Using Privilege */}
              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-2xl space-y-3">
                <h5 className="text-[11px] font-black uppercase text-blue-900 tracking-wider">
                  Step 2 • Export Customs Clearance No. Utilizing Drawback Privilege
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                      Export Clearance No. {dbStage === 'exported_on_privilege' ? '*' : ''}
                    </label>
                    <input
                      type="text"
                      required={dbStage === 'exported_on_privilege'}
                      placeholder="e.g. EXP-2026-884210"
                      value={dbExportNo}
                      onChange={(e) => setDbExportNo(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl font-mono font-bold text-blue-950 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-blue-800 mb-1">
                      Export Date
                    </label>
                    <input
                      type="date"
                      value={dbExportDate}
                      onChange={(e) => setDbExportDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-blue-200 rounded-xl font-bold text-slate-800 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Step 3: Return / Back-load to Thailand */}
              <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-3">
                <h5 className="text-[11px] font-black uppercase text-emerald-900 tracking-wider">
                  Step 3 • Back-Load &amp; Return Import Clearance to Thailand (Tax-Free Return)
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[10px] font-black uppercase text-emerald-800 mb-1">
                      Return Import Clearance No. (TH) {dbStage === 'returned_to_thailand' ? '*' : ''}
                    </label>
                    <input
                      type="text"
                      required={dbStage === 'returned_to_thailand'}
                      placeholder="e.g. A010-0-7002-RETURN-TH"
                      value={dbReturnImportNo}
                      onChange={(e) => setDbReturnImportNo(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-emerald-300 rounded-xl font-mono font-bold text-emerald-950 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black uppercase text-emerald-800 mb-1">
                      Return / Back-Load Date
                    </label>
                    <input
                      type="date"
                      value={dbReturnDate}
                      onChange={(e) => setDbReturnDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-emerald-200 rounded-xl font-bold text-slate-800 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                  Drawback / Customs Remarks (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Notes on customs officer, vessel back-load, or privilege reference..."
                  value={dbNotes}
                  onChange={(e) => setDbNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:ring-2 focus:ring-violet-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDrawbackModalState(null)}
                  className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingDrawback}
                  className="px-5 py-2.5 bg-violet-700 hover:bg-violet-800 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-md disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSavingDrawback ? 'Saving Drawback...' : 'Save Drawback Privilege'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
