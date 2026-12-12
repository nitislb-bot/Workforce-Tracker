import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  GeoPoint,
  InventoryAsset,
  WarehouseMap,
  WarehouseStorageZone,
  WarehouseZoneType
} from '../types/inventory';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  deleteField
} from 'firebase/firestore';
import {
  Warehouse,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  Save,
  Search,
  Layers,
  Box,
  Check,
  X,
  Crosshair,
  ExternalLink,
  Move,
  Grid3X3,
  Copy,
  Package,
  ArrowLeft,
  ChevronRight,
  SlidersHorizontal,
  FlaskConical,
  CheckSquare,
  Square,
  Eye,
  Compass,
  Globe
} from 'lucide-react';
import { getAssetPhotos } from '../utils/imageHelpers';
import {
  GoogleWarehouseMapCanvas,
  DrawnGeoGeometry
} from './GoogleWarehouseMapCanvas';

interface WarehouseMapManagerProps {
  warehouseMaps: WarehouseMap[];
  items: InventoryAsset[];
  isSupervisorUser: boolean;
  currentUser?: { uid: string; name: string; email?: string; role?: string };
  initialFocusWarehouseId?: string | null;
  initialFocusZoneId?: string | null;
  initialPreselectedItemIds?: string[];
  onClearInitialPreselection?: () => void;
  onInspectItemInRegistry?: (item: InventoryAsset) => void;
  showToast: (msg: string, type: 'success' | 'error' | 'info') => void;
}

const DEFAULT_CANVAS_WIDTH = 1000;
const DEFAULT_CANVAS_HEIGHT = 620;
const GRID_STEP = 20;

const ZONE_TYPE_META: Record<
  WarehouseZoneType,
  { label: string; shortPrefix: string; color: string; bgTint: string }
> = {
  rack: {
    label: 'Shelf / Pallet Rack',
    shortPrefix: 'R',
    color: '#2563eb',
    bgTint: 'rgba(37, 99, 235, 0.14)'
  },
  row: {
    label: 'Storage Row',
    shortPrefix: 'ROW',
    color: '#0d9488',
    bgTint: 'rgba(13, 148, 136, 0.14)'
  },
  shelf: {
    label: 'Parts Shelf',
    shortPrefix: 'SH',
    color: '#0284c7',
    bgTint: 'rgba(2, 132, 199, 0.14)'
  },
  yard: {
    label: 'Open Yard / Floor Bay',
    shortPrefix: 'YARD',
    color: '#d97706',
    bgTint: 'rgba(217, 119, 6, 0.14)'
  },
  chemical_bay: {
    label: 'Chemical / DG Bay',
    shortPrefix: 'CHEM',
    color: '#7c3aed',
    bgTint: 'rgba(124, 58, 237, 0.14)'
  },
  staging: {
    label: 'Receiving / Staging Dock',
    shortPrefix: 'STG',
    color: '#475569',
    bgTint: 'rgba(71, 85, 105, 0.14)'
  },
  aisle: {
    label: 'Aisle / Forklift Lane',
    shortPrefix: 'AISLE',
    color: '#94a3b8',
    bgTint: 'rgba(148, 163, 184, 0.12)'
  }
};

const COLOR_SWATCHES = [
  '#2563eb',
  '#0d9488',
  '#0284c7',
  '#d97706',
  '#7c3aed',
  '#059669',
  '#e11d48',
  '#475569'
];

const snap = (val: number, step = GRID_STEP) => Math.round(val / step) * step;
const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));

function sanitizeGeoPolygon(points?: GeoPoint[]): GeoPoint[] | undefined {
  if (!Array.isArray(points) || points.length < 3) return undefined;
  return points.slice(0, 40).map((p) => ({
    lat: Number(p.lat),
    lng: Number(p.lng)
  }));
}

function sanitizeZonesForFirestore(zones: WarehouseStorageZone[]): Record<string, any>[] {
  return zones.slice(0, 80).map((z) => {
    const clean: Record<string, any> = {
      id: z.id,
      label: (z.label || 'Storage Zone').trim().slice(0, 80),
      code: (z.code || 'ZONE').trim().slice(0, 32),
      zoneType: z.zoneType,
      x: Math.round(z.x),
      y: Math.round(z.y),
      width: Math.round(z.width),
      height: Math.round(z.height),
      rowsCount: Number(z.rowsCount ?? 0),
      levelsCount: Number(z.levelsCount ?? 1),
      color: z.color || '#2563eb',
      addressNote: (z.addressNote || '').trim().slice(0, 200)
    };
    const cleanPoly = sanitizeGeoPolygon(z.geoPolygon);
    if (cleanPoly) clean.geoPolygon = cleanPoly;
    if (z.shapeType === 'box' || z.shapeType === 'fence') {
      clean.shapeType = z.shapeType;
    }
    return clean;
  });
}

// Project a geo-drawn rack/row polygon into the warehouse's indoor blueprint coordinate space
function projectGeoPolygonToBlueprint(
  zonePoly: GeoPoint[],
  wh: WarehouseMap
): { x: number; y: number; width: number; height: number } {
  const cw = wh.canvasWidth || DEFAULT_CANVAS_WIDTH;
  const ch = wh.canvasHeight || DEFAULT_CANVAS_HEIGHT;

  let whPoly = wh.geoPolygon && wh.geoPolygon.length >= 3 ? wh.geoPolygon : null;
  if (!whPoly && wh.latitude !== undefined && wh.longitude !== undefined) {
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.max(Math.cos((wh.latitude * Math.PI) / 180), 0.1);
    const halfH = (wh.heightMeters || 25) / 2 / metersPerDegLat;
    const halfW = (wh.widthMeters || 40) / 2 / metersPerDegLng;
    whPoly = [
      { lat: wh.latitude + halfH, lng: wh.longitude - halfW },
      { lat: wh.latitude - halfH, lng: wh.longitude + halfW }
    ];
  }

  if (!whPoly || zonePoly.length < 3) {
    const offset = ((wh.zones?.length || 0) % 6) * 40;
    return {
      x: clamp(60 + offset, 20, cw - 220),
      y: clamp(60 + offset, 20, ch - 120),
      width: 200,
      height: 100
    };
  }

  let wMinLat = Infinity, wMaxLat = -Infinity, wMinLng = Infinity, wMaxLng = -Infinity;
  for (const p of whPoly) {
    if (p.lat < wMinLat) wMinLat = p.lat;
    if (p.lat > wMaxLat) wMaxLat = p.lat;
    if (p.lng < wMinLng) wMinLng = p.lng;
    if (p.lng > wMaxLng) wMaxLng = p.lng;
  }

  let zMinLat = Infinity, zMaxLat = -Infinity, zMinLng = Infinity, zMaxLng = -Infinity;
  for (const p of zonePoly) {
    if (p.lat < zMinLat) zMinLat = p.lat;
    if (p.lat > zMaxLat) zMaxLat = p.lat;
    if (p.lng < zMinLng) zMinLng = p.lng;
    if (p.lng > zMaxLng) zMaxLng = p.lng;
  }

  const latSpan = Math.max(wMaxLat - wMinLat, 1e-6);
  const lngSpan = Math.max(wMaxLng - wMinLng, 1e-6);

  const rawX = ((zMinLng - wMinLng) / lngSpan) * cw;
  const rawY = ((wMaxLat - zMaxLat) / latSpan) * ch;
  const rawW = ((zMaxLng - zMinLng) / lngSpan) * cw;
  const rawH = ((zMaxLat - zMinLat) / latSpan) * ch;

  const width = clamp(snap(rawW), 80, cw - 40);
  const height = clamp(snap(rawH), 60, ch - 40);
  const x = clamp(snap(rawX), 20, Math.max(20, cw - width - 20));
  const y = clamp(snap(rawY), 20, Math.max(20, ch - height - 20));

  return { x, y, width, height };
}

function buildTemplateZones(template: 'blank' | 'racks' | 'yard'): WarehouseStorageZone[] {
  if (template === 'racks') {
    return [
      {
        id: 'zone_rack_a',
        label: 'Rack A (Heavy Assets)',
        code: 'R-A',
        zoneType: 'rack',
        x: 60,
        y: 60,
        width: 260,
        height: 110,
        rowsCount: 4,
        levelsCount: 3,
        color: '#2563eb',
        addressNote: 'Main heavy equipment rack'
      },
      {
        id: 'zone_rack_b',
        label: 'Rack B (M&S Spare Parts)',
        code: 'R-B',
        zoneType: 'rack',
        x: 360,
        y: 60,
        width: 260,
        height: 110,
        rowsCount: 5,
        levelsCount: 4,
        color: '#0284c7',
        addressNote: 'Spare parts & boxed tools'
      },
      {
        id: 'zone_row_c',
        label: 'Row C (Pallet Storage)',
        code: 'ROW-C',
        zoneType: 'row',
        x: 60,
        y: 240,
        width: 560,
        height: 110,
        rowsCount: 6,
        levelsCount: 2,
        color: '#0d9488',
        addressNote: 'Floor pallet storage row'
      },
      {
        id: 'zone_chem_1',
        label: 'Chemical & Tote Bay',
        code: 'CHEM-1',
        zoneType: 'chemical_bay',
        x: 680,
        y: 60,
        width: 260,
        height: 290,
        rowsCount: 4,
        levelsCount: 1,
        color: '#7c3aed',
        addressNote: 'Bunded chemical & IBC tote tank storage'
      },
      {
        id: 'zone_staging',
        label: 'Receiving / Export Staging',
        code: 'STG-1',
        zoneType: 'staging',
        x: 60,
        y: 440,
        width: 880,
        height: 120,
        rowsCount: 3,
        levelsCount: 1,
        color: '#475569',
        addressNote: 'Incoming customs inspection & export dispatch bay'
      }
    ];
  }

  if (template === 'yard') {
    return [
      {
        id: 'zone_yard_a',
        label: 'Yard Row A (Containers / Skids)',
        code: 'YD-A',
        zoneType: 'yard',
        x: 60,
        y: 60,
        width: 400,
        height: 180,
        rowsCount: 4,
        levelsCount: 1,
        color: '#d97706',
        addressNote: 'Heavy offshore skids & baskets'
      },
      {
        id: 'zone_yard_b',
        label: 'Yard Row B (Pipe & Equipment)',
        code: 'YD-B',
        zoneType: 'row',
        x: 520,
        y: 60,
        width: 420,
        height: 180,
        rowsCount: 4,
        levelsCount: 1,
        color: '#0d9488',
        addressNote: 'Tubulars and machinery bay'
      },
      {
        id: 'zone_chem_yard',
        label: 'DG Chemical Containment',
        code: 'CHEM-DG',
        zoneType: 'chemical_bay',
        x: 60,
        y: 320,
        width: 400,
        height: 220,
        rowsCount: 3,
        levelsCount: 1,
        color: '#7c3aed',
        addressNote: 'Dangerous goods & chemical drums'
      },
      {
        id: 'zone_dock',
        label: 'Gate / Loading Area',
        code: 'GATE-1',
        zoneType: 'staging',
        x: 520,
        y: 320,
        width: 420,
        height: 220,
        rowsCount: 2,
        levelsCount: 1,
        color: '#475569',
        addressNote: 'Truck loading & customs check'
      }
    ];
  }

  return [];
}

export function formatStructuredAddress(
  item: InventoryAsset,
  warehouseMaps: WarehouseMap[]
): string {
  const wh = warehouseMaps.find((w) => w.id === item.warehouseId);
  const zone = wh?.zones.find((z) => z.id === item.warehouseZoneId);
  const parts: string[] = [];
  if (wh) {
    parts.push(`${wh.code} · ${wh.name}`);
  } else if (item.warehouseLocation) {
    parts.push(item.warehouseLocation);
  }
  if (zone) {
    parts.push(`${zone.code} (${zone.label})`);
  } else if (item.rackCode) {
    parts.push(item.rackCode);
  }
  if (item.rowCode) parts.push(item.rowCode);
  if (item.shelfLevel) parts.push(item.shelfLevel);
  if (item.binCode) parts.push(item.binCode);
  return parts.join(' / ');
}

export const WarehouseMapManager: React.FC<WarehouseMapManagerProps> = ({
  warehouseMaps,
  items,
  isSupervisorUser,
  currentUser,
  initialFocusWarehouseId,
  initialFocusZoneId,
  initialPreselectedItemIds = [],
  onClearInitialPreselection,
  onInspectItemInRegistry,
  showToast
}) => {
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string | null>(
    initialFocusWarehouseId || warehouseMaps[0]?.id || null
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(initialFocusZoneId || null);
  const [rowSubFilter, setRowSubFilter] = useState<string>('all');
  const [canvasViewMode, setCanvasViewMode] = useState<'google_map' | 'blueprint'>('google_map');
  const [mapMode, setMapMode] = useState<'inspect' | 'edit'>('inspect');
  const [activeTool, setActiveTool] = useState<'select' | WarehouseZoneType>('select');
  const [locatorSearch, setLocatorSearch] = useState('');

  // Inline quick-editor for a selected rack/row in Real Google Map mode
  const [zoneEditDraft, setZoneEditDraft] = useState<WarehouseStorageZone | null>(null);
  const [isSavingZoneEdit, setIsSavingZoneEdit] = useState(false);

  // Local editable zones draft while in Blueprint Draw & Edit mode
  const [draftZones, setDraftZones] = useState<WarehouseStorageZone[]>([]);
  const [hasUnsavedLayout, setHasUnsavedLayout] = useState(false);
  const [isSavingLayout, setIsSavingLayout] = useState(false);

  // Interactive SVG Drawing / Dragging / Resizing state
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drawPreview, setDrawPreview] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{
    kind: 'move' | 'resize';
    zoneId: string;
    startPointerX: number;
    startPointerY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Warehouse Create / Edit Modal
  const [warehouseModalMode, setWarehouseModalMode] = useState<'create' | 'edit' | null>(null);
  const [pendingDrawnWarehouseGeo, setPendingDrawnWarehouseGeo] = useState<DrawnGeoGeometry | null>(null);
  const [whName, setWhName] = useState('');
  const [whCode, setWhCode] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whSiteLocation, setWhSiteLocation] = useState('');
  const [whWidthMeters, setWhWidthMeters] = useState('40');
  const [whHeightMeters, setWhHeightMeters] = useState('25');
  const [whLat, setWhLat] = useState('');
  const [whLng, setWhLng] = useState('');
  const [whColor, setWhColor] = useState('#2563eb');
  const [whNotes, setWhNotes] = useState('');
  const [whTemplate, setWhTemplate] = useState<'racks' | 'yard' | 'blank'>('racks');
  const [isSavingWarehouse, setIsSavingWarehouse] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);

  // Assign / Place Items Modal
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assignTargetWarehouseId, setAssignTargetWarehouseId] = useState<string>('');
  const [assignTargetZoneId, setAssignTargetZoneId] = useState<string>('');
  const [assignRowCode, setAssignRowCode] = useState<string>('');
  const [assignShelfLevel, setAssignShelfLevel] = useState<string>('');
  const [assignBinCode, setAssignBinCode] = useState<string>('');
  const [assignSelectedIds, setAssignSelectedIds] = useState<string[]>([]);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignShowOnlyUnmapped, setAssignShowOnlyUnmapped] = useState(true);
  const [isSavingAssignments, setIsSavingAssignments] = useState(false);

  // Sync selected warehouse if list changes or initialFocus props change
  useEffect(() => {
    if (initialFocusWarehouseId) {
      setSelectedWarehouseId(initialFocusWarehouseId);
      setSelectedZoneId(initialFocusZoneId || null);
      setMapMode('inspect');
      setRowSubFilter('all');
    }
  }, [initialFocusWarehouseId, initialFocusZoneId]);

  useEffect(() => {
    if (!selectedWarehouseId && warehouseMaps.length > 0) {
      setSelectedWarehouseId(warehouseMaps[0].id);
    } else if (
      selectedWarehouseId &&
      warehouseMaps.length > 0 &&
      !warehouseMaps.some((w) => w.id === selectedWarehouseId)
    ) {
      setSelectedWarehouseId(warehouseMaps[0].id);
      setSelectedZoneId(null);
    }
  }, [warehouseMaps, selectedWarehouseId]);

  // If user triggered "Place on Map" from bulk checkboxes in InventoryManager
  useEffect(() => {
    if (initialPreselectedItemIds.length === 0) return;
    if (warehouseMaps.length === 0) {
      if (isSupervisorUser) {
        showToast('Create your first warehouse below, then place the selected item(s) onto a rack or row', 'info');
        openCreateWarehouseModal();
      }
      onClearInitialPreselection?.();
      return;
    }
    const targetWh =
      warehouseMaps.find((w) => w.id === selectedWarehouseId) || warehouseMaps[0];
    setAssignTargetWarehouseId(targetWh.id);
    setAssignTargetZoneId(selectedZoneId || targetWh.zones[0]?.id || '');
    setAssignRowCode('');
    setAssignShelfLevel('');
    setAssignBinCode('');
    setAssignSelectedIds(initialPreselectedItemIds);
    setAssignShowOnlyUnmapped(false);
    setIsAssignModalOpen(true);
    onClearInitialPreselection?.();
  }, [initialPreselectedItemIds, warehouseMaps, selectedWarehouseId, selectedZoneId, onClearInitialPreselection, isSupervisorUser]);

  const activeWarehouse = useMemo(
    () => warehouseMaps.find((w) => w.id === selectedWarehouseId) || null,
    [warehouseMaps, selectedWarehouseId]
  );

  // Keep draftZones synced when switching warehouses (when not dirty)
  useEffect(() => {
    if (activeWarehouse) {
      setDraftZones(activeWarehouse.zones || []);
      setHasUnsavedLayout(false);
    } else {
      setDraftZones([]);
      setHasUnsavedLayout(false);
    }
  }, [activeWarehouse?.id, activeWarehouse?.updatedAt]);

  const visibleZones = mapMode === 'edit' ? draftZones : activeWarehouse?.zones || [];

  const selectedZone = useMemo(
    () => visibleZones.find((z) => z.id === selectedZoneId) || null,
    [visibleZones, selectedZoneId]
  );

  // Exclude permanently exported items from active on-hand storage counts (keep drawback/available/etc.)
  const isItemExportedOut = (item: InventoryAsset) =>
    (item.status === 'exported' || Boolean(item.isExported)) &&
    item.status !== 'drawback' &&
    !item.drawbackStage;

  // Match items to a warehouse either by explicit warehouseId OR fallback text match on warehouseLocation
  const getItemsInWarehouse = (wh: WarehouseMap) => {
    const codeLower = wh.code.trim().toLowerCase();
    const nameLower = wh.name.trim().toLowerCase();
    return items.filter((item) => {
      if (isItemExportedOut(item)) return false;
      if (item.warehouseId) return item.warehouseId === wh.id;
      const loc = (item.warehouseLocation || '').trim().toLowerCase();
      if (!loc) return false;
      return (nameLower.length >= 3 && loc.includes(nameLower)) || (codeLower.length >= 2 && loc.includes(codeLower));
    });
  };

  const getItemsInZone = (wh: WarehouseMap, zone: WarehouseStorageZone) => {
    return getItemsInWarehouse(wh).filter((item) => {
      if (item.warehouseZoneId) return item.warehouseZoneId === zone.id;
      if (item.rackCode) {
        const rc = item.rackCode.trim().toLowerCase();
        return rc === zone.code.trim().toLowerCase() || rc === zone.label.trim().toLowerCase();
      }
      return false;
    });
  };

  const activeWarehouseItems = useMemo(
    () => (activeWarehouse ? getItemsInWarehouse(activeWarehouse) : []),
    [activeWarehouse, items]
  );

  const selectedZoneItems = useMemo(() => {
    if (!activeWarehouse || !selectedZone) return [];
    return getItemsInZone(activeWarehouse, selectedZone);
  }, [activeWarehouse, selectedZone, items]);

  const warehouseItemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    warehouseMaps.forEach((wh) => {
      counts[wh.id] = getItemsInWarehouse(wh).length;
    });
    return counts;
  }, [warehouseMaps, items]);

  const zoneItemCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!activeWarehouse) return counts;
    (activeWarehouse.zones || []).forEach((z) => {
      counts[z.id] = getItemsInZone(activeWarehouse, z).length;
    });
    return counts;
  }, [activeWarehouse, items]);

  // Clear inline zone editor whenever switching selected zone or warehouse
  useEffect(() => {
    setZoneEditDraft(null);
  }, [selectedZoneId, activeWarehouse?.id]);

  // Locator Search matching across ALL warehouses & zones
  const locatorMatches = useMemo(() => {
    const q = locatorSearch.trim().toLowerCase();
    if (!q) return { itemIds: new Set<string>(), warehouseIds: new Set<string>(), zoneIds: new Set<string>(), matchedItems: [] as InventoryAsset[] };
    const matched = items.filter((item) => {
      if (isItemExportedOut(item)) return false;
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.itemNumber || '').toLowerCase().includes(q) ||
        (item.serialNumber || '').toLowerCase().includes(q) ||
        (item.customsDeclarationNumber || '').toLowerCase().includes(q) ||
        (item.importCustomsNumber || '').toLowerCase().includes(q) ||
        (item.rackCode || '').toLowerCase().includes(q) ||
        (item.rowCode || '').toLowerCase().includes(q) ||
        (item.warehouseLocation || '').toLowerCase().includes(q) ||
        (item.areaRemark || '').toLowerCase().includes(q)
      );
    });
    const itemIds = new Set(matched.map((i) => i.id));
    const warehouseIds = new Set<string>();
    const zoneIds = new Set<string>();
    matched.forEach((i) => {
      if (i.warehouseId) warehouseIds.add(i.warehouseId);
      if (i.warehouseZoneId) zoneIds.add(i.warehouseZoneId);
    });
    return { itemIds, warehouseIds, zoneIds, matchedItems: matched };
  }, [locatorSearch, items]);

  const unmappedOnHandItems = useMemo(
    () => items.filter((i) => !isItemExportedOut(i) && !i.warehouseId),
    [items]
  );

  // Displayed items in right panel
  const inspectorItems = useMemo(() => {
    let base = selectedZone ? selectedZoneItems : activeWarehouseItems;
    if (rowSubFilter !== 'all') {
      base = base.filter((i) => (i.rowCode || 'Unspecified') === rowSubFilter);
    }
    if (locatorSearch.trim()) {
      base = base.filter((i) => locatorMatches.itemIds.has(i.id));
    }
    return base;
  }, [selectedZone, selectedZoneItems, activeWarehouseItems, rowSubFilter, locatorSearch, locatorMatches]);

  const availableRowTabs = useMemo(() => {
    const base = selectedZone ? selectedZoneItems : activeWarehouseItems;
    const set = new Set<string>();
    base.forEach((i) => {
      if (i.rowCode) set.add(i.rowCode);
    });
    return Array.from(set).sort();
  }, [selectedZone, selectedZoneItems, activeWarehouseItems]);

  // Helper to convert client mouse/touch coordinates to SVG coordinates
  const getSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const cw = activeWarehouse?.canvasWidth || DEFAULT_CANVAS_WIDTH;
    const ch = activeWarehouse?.canvasHeight || DEFAULT_CANVAS_HEIGHT;
    const x = ((clientX - rect.left) / rect.width) * cw;
    const y = ((clientY - rect.top) / rect.height) * ch;
    return {
      x: clamp(snap(x), 0, cw),
      y: clamp(snap(y), 0, ch)
    };
  };

  // SVG Pointer Handlers for Drawing, Moving, and Resizing
  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activeWarehouse) return;

    if (mapMode === 'inspect') {
      // Clicking background floor selects whole warehouse view
      if ((e.target as Element).getAttribute('data-floor-bg') === 'true') {
        setSelectedZoneId(null);
        setRowSubFilter('all');
      }
      return;
    }

    if (activeTool === 'select') {
      if ((e.target as Element).getAttribute('data-floor-bg') === 'true') {
        setSelectedZoneId(null);
      }
      return;
    }

    // Start drawing a new Rack / Row / Shelf / Bay
    const pt = getSvgCoords(e.clientX, e.clientY);
    setDrawPreview({
      startX: pt.x,
      startY: pt.y,
      currentX: pt.x,
      currentY: pt.y
    });
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activeWarehouse) return;
    const cw = activeWarehouse.canvasWidth || DEFAULT_CANVAS_WIDTH;
    const ch = activeWarehouse.canvasHeight || DEFAULT_CANVAS_HEIGHT;

    if (drawPreview) {
      const pt = getSvgCoords(e.clientX, e.clientY);
      setDrawPreview((prev) =>
        prev ? { ...prev, currentX: pt.x, currentY: pt.y } : null
      );
      return;
    }

    if (dragState) {
      const pt = getSvgCoords(e.clientX, e.clientY);
      const dx = pt.x - dragState.startPointerX;
      const dy = pt.y - dragState.startPointerY;

      setDraftZones((prev) =>
        prev.map((z) => {
          if (z.id !== dragState.zoneId) return z;
          if (dragState.kind === 'move') {
            return {
              ...z,
              x: clamp(snap(dragState.origX + dx), 0, cw - z.width),
              y: clamp(snap(dragState.origY + dy), 0, ch - z.height)
            };
          } else {
            return {
              ...z,
              width: clamp(snap(dragState.origW + dx), 60, cw - z.x),
              height: clamp(snap(dragState.origH + dy), 40, ch - z.y)
            };
          }
        })
      );
      setHasUnsavedLayout(true);
    }
  };

  const handleCanvasPointerUp = () => {
    if (drawPreview && activeTool !== 'select') {
      const x = Math.min(drawPreview.startX, drawPreview.currentX);
      const y = Math.min(drawPreview.startY, drawPreview.currentY);
      const w = Math.max(Math.abs(drawPreview.currentX - drawPreview.startX), 100);
      const h = Math.max(Math.abs(drawPreview.currentY - drawPreview.startY), 60);

      if (draftZones.length >= 80) {
        showToast('Maximum 80 storage zones reached for this warehouse', 'error');
        setDrawPreview(null);
        return;
      }

      const meta = ZONE_TYPE_META[activeTool];
      const nextIndex = draftZones.filter((z) => z.zoneType === activeTool).length + 1;
      const newZone: WarehouseStorageZone = {
        id: `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: `${meta.label.split(' / ')[0]} ${nextIndex}`,
        code: `${meta.shortPrefix}-${String(nextIndex).padStart(2, '0')}`,
        zoneType: activeTool,
        x: clamp(x, 0, (activeWarehouse?.canvasWidth || DEFAULT_CANVAS_WIDTH) - w),
        y: clamp(y, 0, (activeWarehouse?.canvasHeight || DEFAULT_CANVAS_HEIGHT) - h),
        width: w,
        height: h,
        rowsCount: activeTool === 'aisle' ? 0 : 4,
        levelsCount: activeTool === 'rack' || activeTool === 'shelf' ? 3 : 1,
        color: meta.color,
        addressNote: ''
      };

      setDraftZones((prev) => [...prev, newZone]);
      setSelectedZoneId(newZone.id);
      setHasUnsavedLayout(true);
      setActiveTool('select');
      showToast(`Added ${newZone.label} — update its name/rows on the right and click Save Layout`, 'info');
    }
    setDrawPreview(null);
    setDragState(null);
  };

  const handleZonePointerDown = (
    e: React.PointerEvent,
    zone: WarehouseStorageZone,
    kind: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    setSelectedZoneId(zone.id);
    setRowSubFilter('all');

    if (mapMode !== 'edit' || activeTool !== 'select') return;
    const pt = getSvgCoords(e.clientX, e.clientY);
    setDragState({
      kind,
      zoneId: zone.id,
      startPointerX: pt.x,
      startPointerY: pt.y,
      origX: zone.x,
      origY: zone.y,
      origW: zone.width,
      origH: zone.height
    });
  };

  // Quick Add Rack/Row button (great for mobile/touch)
  const handleQuickAddZone = (zoneType: WarehouseZoneType) => {
    if (!activeWarehouse) return;
    if (draftZones.length >= 80) {
      showToast('Maximum 80 zones reached for this warehouse', 'error');
      return;
    }
    const meta = ZONE_TYPE_META[zoneType];
    const nextIndex = draftZones.filter((z) => z.zoneType === zoneType).length + 1;
    const offset = (draftZones.length % 6) * 40;
    const newZone: WarehouseStorageZone = {
      id: `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${meta.label.split(' / ')[0]} ${nextIndex}`,
      code: `${meta.shortPrefix}-${String(nextIndex).padStart(2, '0')}`,
      zoneType,
      x: clamp(60 + offset, 20, activeWarehouse.canvasWidth - 220),
      y: clamp(60 + offset, 20, activeWarehouse.canvasHeight - 120),
      width: 200,
      height: 100,
      rowsCount: zoneType === 'aisle' ? 0 : 4,
      levelsCount: zoneType === 'rack' || zoneType === 'shelf' ? 3 : 1,
      color: meta.color,
      addressNote: ''
    };
    setDraftZones((prev) => [...prev, newZone]);
    setSelectedZoneId(newZone.id);
    setHasUnsavedLayout(true);
    setMapMode('edit');
    setActiveTool('select');
  };

  const handleUpdateDraftZone = (zoneId: string, patch: Partial<WarehouseStorageZone>) => {
    setDraftZones((prev) => prev.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)));
    setHasUnsavedLayout(true);
  };

  const handleDuplicateZone = (zone: WarehouseStorageZone) => {
    if (!activeWarehouse || draftZones.length >= 80) return;
    const copy: WarehouseStorageZone = {
      ...zone,
      id: `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${zone.label} Copy`,
      code: `${zone.code}-2`,
      x: clamp(zone.x + 40, 0, activeWarehouse.canvasWidth - zone.width),
      y: clamp(zone.y + 40, 0, activeWarehouse.canvasHeight - zone.height)
    };
    setDraftZones((prev) => [...prev, copy]);
    setSelectedZoneId(copy.id);
    setHasUnsavedLayout(true);
  };

  const handleDeleteZone = (zoneId: string) => {
    setDraftZones((prev) => prev.filter((z) => z.id !== zoneId));
    if (selectedZoneId === zoneId) setSelectedZoneId(null);
    setHasUnsavedLayout(true);
  };

  const handleSaveLayout = async () => {
    if (!activeWarehouse || !isSupervisorUser) return;
    setIsSavingLayout(true);
    try {
      const sanitizedZones = sanitizeZonesForFirestore(draftZones);

      await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), {
        zones: sanitizedZones,
        updatedAt: new Date().toISOString()
      });
      setHasUnsavedLayout(false);
      setMapMode('inspect');
      showToast(`Saved floor layout for ${activeWarehouse.name} (${sanitizedZones.length} zones)`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${activeWarehouse.id}`);
      showToast('Failed to save warehouse layout', 'error');
    } finally {
      setIsSavingLayout(false);
    }
  };

  // Real Google Map Drawing Callbacks
  const handleWarehouseGeometryDrawn = (geo: DrawnGeoGeometry) => {
    setPendingDrawnWarehouseGeo(geo);
    setWarehouseModalMode('create');
    setWhName(geo.suggestedPlaceName || '');
    setWhCode(`WH-${String(warehouseMaps.length + 1).padStart(2, '0')}`);
    setWhAddress(geo.suggestedAddress || '');
    setWhSiteLocation('');
    setWhWidthMeters(String(geo.widthMeters));
    setWhHeightMeters(String(geo.heightMeters));
    setWhLat(geo.center.lat.toFixed(6));
    setWhLng(geo.center.lng.toFixed(6));
    setWhColor('#2563eb');
    setWhNotes('');
    setWhTemplate('blank');
  };

  const handleZoneGeometryDrawn = async (
    geo: DrawnGeoGeometry,
    zoneType: WarehouseZoneType
  ) => {
    if (!activeWarehouse || !isSupervisorUser) return;
    const currentZones = activeWarehouse.zones || [];
    if (currentZones.length >= 80) {
      showToast('Maximum 80 storage zones reached for this warehouse', 'error');
      return;
    }

    const meta = ZONE_TYPE_META[zoneType];
    const nextIndex = currentZones.filter((z) => z.zoneType === zoneType).length + 1;
    const projected = projectGeoPolygonToBlueprint(geo.polygon, activeWarehouse);

    const newZone: WarehouseStorageZone = {
      id: `zone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${meta.label.split(' / ')[0]} ${nextIndex}`,
      code: `${meta.shortPrefix}-${String(nextIndex).padStart(2, '0')}`,
      zoneType,
      x: projected.x,
      y: projected.y,
      width: projected.width,
      height: projected.height,
      rowsCount: zoneType === 'aisle' ? 0 : 4,
      levelsCount: zoneType === 'rack' || zoneType === 'shelf' ? 3 : 1,
      color: meta.color,
      addressNote: `${geo.widthMeters}m × ${geo.heightMeters}m (${geo.areaSqMeters} m²)`,
      geoPolygon: sanitizeGeoPolygon(geo.polygon),
      shapeType: geo.shapeType
    };

    try {
      const updatedZones = sanitizeZonesForFirestore([...currentZones, newZone]);
      await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), {
        zones: updatedZones,
        updatedAt: new Date().toISOString()
      });
      setSelectedZoneId(newZone.id);
      setRowSubFilter('all');
      setZoneEditDraft(newZone);
      showToast(
        `Created ${newZone.code} (${newZone.label}) inside ${activeWarehouse.code} — rename it or place items on the right`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${activeWarehouse.id}`);
      showToast('Failed to save drawn rack/row onto Google Map', 'error');
    }
  };

  const handleWarehousePolygonReshaped = async (
    warehouseId: string,
    polygon: GeoPoint[],
    metrics: { center: GeoPoint; widthMeters: number; heightMeters: number; areaSqMeters: number }
  ) => {
    if (!isSupervisorUser) return;
    const cleanPoly = sanitizeGeoPolygon(polygon);
    if (!cleanPoly) return;
    try {
      await updateDoc(doc(db, 'warehouseMaps', warehouseId), {
        geoPolygon: cleanPoly,
        latitude: Number(metrics.center.lat.toFixed(6)),
        longitude: Number(metrics.center.lng.toFixed(6)),
        widthMeters: clamp(metrics.widthMeters, 5, 2000),
        heightMeters: clamp(metrics.heightMeters, 5, 2000),
        areaSqMeters: metrics.areaSqMeters,
        updatedAt: new Date().toISOString()
      });
      showToast('Updated warehouse boundary on Google Maps', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${warehouseId}`);
      showToast('Failed to save reshaped warehouse boundary', 'error');
    }
  };

  const handleZonePolygonReshaped = async (zoneId: string, polygon: GeoPoint[]) => {
    if (!activeWarehouse || !isSupervisorUser) return;
    const cleanPoly = sanitizeGeoPolygon(polygon);
    if (!cleanPoly) return;
    try {
      const nextZones = (activeWarehouse.zones || []).map((z) => {
        if (z.id !== zoneId) return z;
        const projected = projectGeoPolygonToBlueprint(cleanPoly, activeWarehouse);
        return {
          ...z,
          ...projected,
          geoPolygon: cleanPoly
        };
      });
      await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), {
        zones: sanitizeZonesForFirestore(nextZones),
        updatedAt: new Date().toISOString()
      });
      showToast('Updated rack/row boundary on Google Maps', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${activeWarehouse.id}`);
      showToast('Failed to save reshaped rack/row boundary', 'error');
    }
  };

  const handleSaveQuickZoneEdit = async () => {
    if (!activeWarehouse || !zoneEditDraft || !isSupervisorUser) return;
    setIsSavingZoneEdit(true);
    try {
      const nextZones = (activeWarehouse.zones || []).map((z) =>
        z.id === zoneEditDraft.id ? zoneEditDraft : z
      );
      await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), {
        zones: sanitizeZonesForFirestore(nextZones),
        updatedAt: new Date().toISOString()
      });
      setZoneEditDraft(null);
      showToast(`Saved ${zoneEditDraft.code} (${zoneEditDraft.label})`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${activeWarehouse.id}`);
      showToast('Failed to save rack/row details', 'error');
    } finally {
      setIsSavingZoneEdit(false);
    }
  };

  const handleDeleteZoneImmediate = async (zoneId: string) => {
    if (!activeWarehouse || !isSupervisorUser) return;
    setIsSavingZoneEdit(true);
    try {
      const nextZones = (activeWarehouse.zones || []).filter((z) => z.id !== zoneId);
      await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), {
        zones: sanitizeZonesForFirestore(nextZones),
        updatedAt: new Date().toISOString()
      });
      setZoneEditDraft(null);
      if (selectedZoneId === zoneId) setSelectedZoneId(null);
      showToast('Removed rack/row from warehouse map', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `warehouseMaps/${activeWarehouse.id}`);
      showToast('Failed to remove rack/row', 'error');
    } finally {
      setIsSavingZoneEdit(false);
    }
  };

  // Open Warehouse Create/Edit Modal
  const openCreateWarehouseModal = () => {
    setPendingDrawnWarehouseGeo(null);
    setWarehouseModalMode('create');
    setWhName('');
    setWhCode(`WH-${String(warehouseMaps.length + 1).padStart(2, '0')}`);
    setWhAddress('');
    setWhSiteLocation('');
    setWhWidthMeters('40');
    setWhHeightMeters('25');
    setWhLat('');
    setWhLng('');
    setWhColor('#2563eb');
    setWhNotes('');
    setWhTemplate('racks');
  };

  const openEditWarehouseModal = (wh: WarehouseMap) => {
    setPendingDrawnWarehouseGeo(null);
    setWarehouseModalMode('edit');
    setWhName(wh.name);
    setWhCode(wh.code);
    setWhAddress(wh.address || '');
    setWhSiteLocation(wh.siteLocation || '');
    setWhWidthMeters(String(wh.widthMeters || 40));
    setWhHeightMeters(String(wh.heightMeters || 25));
    setWhLat(wh.latitude !== undefined ? String(wh.latitude) : '');
    setWhLng(wh.longitude !== undefined ? String(wh.longitude) : '');
    setWhColor(wh.color || '#2563eb');
    setWhNotes(wh.notes || '');
  };

  const handleCaptureWorkGps = () => {
    if (!navigator.geolocation) {
      showToast('GPS geolocation is not supported on this device', 'error');
      return;
    }
    setIsDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setWhLat(pos.coords.latitude.toFixed(6));
        setWhLng(pos.coords.longitude.toFixed(6));
        setIsDetectingGps(false);
        showToast('Captured work location GPS coordinates', 'success');
      },
      () => {
        setIsDetectingGps(false);
        showToast('Unable to access GPS. Please enter coordinates manually or allow location permission.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveWarehouseInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whName.trim() || !whCode.trim()) {
      showToast('Please enter both Warehouse Name and Code', 'error');
      return;
    }
    setIsSavingWarehouse(true);
    try {
      const widthM = clamp(Number(whWidthMeters) || 40, 5, 2000);
      const heightM = clamp(Number(whHeightMeters) || 25, 5, 2000);
      const parsedLat = whLat.trim() !== '' && !isNaN(Number(whLat)) ? Number(whLat) : undefined;
      const parsedLng = whLng.trim() !== '' && !isNaN(Number(whLng)) ? Number(whLng) : undefined;
      const nowIso = new Date().toISOString();

      if (warehouseModalMode === 'create') {
        const payload: Record<string, any> = {
          name: whName.trim().slice(0, 120),
          code: whCode.trim().toUpperCase().slice(0, 40),
          address: whAddress.trim().slice(0, 300),
          siteLocation: whSiteLocation.trim().slice(0, 160),
          widthMeters: widthM,
          heightMeters: heightM,
          canvasWidth: DEFAULT_CANVAS_WIDTH,
          canvasHeight: DEFAULT_CANVAS_HEIGHT,
          color: whColor || '#2563eb',
          notes: whNotes.trim().slice(0, 500),
          zones: buildTemplateZones(whTemplate),
          createdBy: currentUser?.uid || 'system',
          createdByName: (currentUser?.name || 'Supervisor').slice(0, 120),
          createdAt: nowIso,
          updatedAt: nowIso
        };
        if (parsedLat !== undefined) payload.latitude = parsedLat;
        if (parsedLng !== undefined) payload.longitude = parsedLng;
        if (pendingDrawnWarehouseGeo) {
          const cleanPoly = sanitizeGeoPolygon(pendingDrawnWarehouseGeo.polygon);
          if (cleanPoly) payload.geoPolygon = cleanPoly;
          payload.shapeType = pendingDrawnWarehouseGeo.shapeType;
          payload.areaSqMeters = pendingDrawnWarehouseGeo.areaSqMeters;
        }

        const docRef = await addDoc(collection(db, 'warehouseMaps'), payload);
        setSelectedWarehouseId(docRef.id);
        setSelectedZoneId(null);
        setMapMode(canvasViewMode === 'blueprint' && whTemplate === 'blank' ? 'edit' : 'inspect');
        setWarehouseModalMode(null);
        setPendingDrawnWarehouseGeo(null);
        showToast(
          pendingDrawnWarehouseGeo
            ? `Saved warehouse "${payload.name}" on Google Maps — click "+ Rack Box", "+ Row Box", or "+ Area Fence" to draw storage areas inside`
            : `Created warehouse "${payload.name}"`,
          'success'
        );
      } else if (warehouseModalMode === 'edit' && activeWarehouse) {
        const updatePayload: Record<string, any> = {
          name: whName.trim().slice(0, 120),
          code: whCode.trim().toUpperCase().slice(0, 40),
          address: whAddress.trim().slice(0, 300),
          siteLocation: whSiteLocation.trim().slice(0, 160),
          widthMeters: widthM,
          heightMeters: heightM,
          color: whColor || '#2563eb',
          notes: whNotes.trim().slice(0, 500),
          updatedAt: nowIso
        };
        if (parsedLat !== undefined) {
          updatePayload.latitude = parsedLat;
        } else {
          updatePayload.latitude = deleteField();
        }
        if (parsedLng !== undefined) {
          updatePayload.longitude = parsedLng;
        } else {
          updatePayload.longitude = deleteField();
        }

        await updateDoc(doc(db, 'warehouseMaps', activeWarehouse.id), updatePayload);
        setWarehouseModalMode(null);
        showToast(`Updated warehouse address & details for ${updatePayload.name}`, 'success');
      }
    } catch (err) {
      handleFirestoreError(err, warehouseModalMode === 'create' ? OperationType.CREATE : OperationType.UPDATE, 'warehouseMaps');
      showToast('Failed to save warehouse information', 'error');
    } finally {
      setIsSavingWarehouse(false);
    }
  };

  const handleDeleteWarehouse = async (wh: WarehouseMap) => {
    if (!isSupervisorUser) return;
    try {
      await deleteDoc(doc(db, 'warehouseMaps', wh.id));
      if (selectedWarehouseId === wh.id) {
        const next = warehouseMaps.find((w) => w.id !== wh.id);
        setSelectedWarehouseId(next?.id || null);
        setSelectedZoneId(null);
      }
      showToast(`Deleted warehouse "${wh.name}"`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `warehouseMaps/${wh.id}`);
      showToast('Failed to delete warehouse', 'error');
    }
  };

  // Open Assign Items Modal
  const openAssignItemsModal = (preselectItem?: InventoryAsset) => {
    if (!activeWarehouse) {
      showToast('Create or select a warehouse first', 'info');
      return;
    }
    setAssignTargetWarehouseId(preselectItem?.warehouseId || activeWarehouse.id);
    setAssignTargetZoneId(
      preselectItem?.warehouseZoneId || selectedZone?.id || activeWarehouse.zones[0]?.id || ''
    );
    setAssignRowCode(preselectItem?.rowCode || '');
    setAssignShelfLevel(preselectItem?.shelfLevel || '');
    setAssignBinCode(preselectItem?.binCode || '');
    setAssignSelectedIds(preselectItem ? [preselectItem.id] : []);
    setAssignSearch('');
    setAssignShowOnlyUnmapped(!preselectItem);
    setIsAssignModalOpen(true);
  };

  const targetModalWarehouse = useMemo(
    () => warehouseMaps.find((w) => w.id === assignTargetWarehouseId) || null,
    [warehouseMaps, assignTargetWarehouseId]
  );

  const targetModalZone = useMemo(
    () => targetModalWarehouse?.zones.find((z) => z.id === assignTargetZoneId) || null,
    [targetModalWarehouse, assignTargetZoneId]
  );

  const selectableAssignItems = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return items
      .filter((item) => !isItemExportedOut(item))
      .filter((item) => {
        if (assignShowOnlyUnmapped && item.warehouseId && !assignSelectedIds.includes(item.id)) {
          return false;
        }
        if (!q) return true;
        return (
          (item.name || '').toLowerCase().includes(q) ||
          (item.itemNumber || '').toLowerCase().includes(q) ||
          (item.serialNumber || '').toLowerCase().includes(q) ||
          (item.customsDeclarationNumber || '').toLowerCase().includes(q) ||
          (item.warehouseLocation || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSelected = assignSelectedIds.includes(a.id) ? 0 : 1;
        const bSelected = assignSelectedIds.includes(b.id) ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        const aUnmapped = a.warehouseId ? 1 : 0;
        const bUnmapped = b.warehouseId ? 1 : 0;
        return aUnmapped - bUnmapped;
      });
  }, [items, assignSearch, assignShowOnlyUnmapped, assignSelectedIds]);

  const handleSaveItemAssignments = async () => {
    if (!targetModalWarehouse) {
      showToast('Please select a target warehouse', 'error');
      return;
    }
    if (assignSelectedIds.length === 0) {
      showToast('Please select at least one inventory item to place', 'error');
      return;
    }
    setIsSavingAssignments(true);
    try {
      const whLabel = `${targetModalWarehouse.code} - ${targetModalWarehouse.name}`;
      const remarkParts = [
        targetModalZone ? `${targetModalZone.code} (${targetModalZone.label})` : 'General Warehouse Area',
        assignRowCode.trim(),
        assignShelfLevel.trim(),
        assignBinCode.trim()
      ].filter(Boolean);
      const areaRemarkText = remarkParts.join(' • ');

      await Promise.all(
        assignSelectedIds.map((assetId) => {
          const payload: Record<string, any> = {
            warehouseId: targetModalWarehouse.id,
            warehouseLocation: whLabel,
            areaRemark: areaRemarkText,
            warehouseZoneId: targetModalZone ? targetModalZone.id : deleteField(),
            rackCode: targetModalZone ? targetModalZone.code : deleteField(),
            rowCode: assignRowCode.trim() ? assignRowCode.trim().slice(0, 80) : deleteField(),
            shelfLevel: assignShelfLevel.trim() ? assignShelfLevel.trim().slice(0, 80) : deleteField(),
            binCode: assignBinCode.trim() ? assignBinCode.trim().slice(0, 80) : deleteField()
          };
          return updateDoc(doc(db, 'assets', assetId), payload);
        })
      );

      setSelectedWarehouseId(targetModalWarehouse.id);
      if (targetModalZone) setSelectedZoneId(targetModalZone.id);
      setIsAssignModalOpen(false);
      showToast(
        `Placed ${assignSelectedIds.length} item${assignSelectedIds.length > 1 ? 's' : ''} into ${targetModalWarehouse.code}${targetModalZone ? ` / ${targetModalZone.label}` : ''}`,
        'success'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'assets');
      showToast('Failed to assign items to warehouse location', 'error');
    } finally {
      setIsSavingAssignments(false);
    }
  };

  const handleRemoveItemFromLocation = async (item: InventoryAsset) => {
    if (!isSupervisorUser) return;
    try {
      await updateDoc(doc(db, 'assets', item.id), {
        warehouseId: deleteField(),
        warehouseZoneId: deleteField(),
        rackCode: deleteField(),
        rowCode: deleteField(),
        shelfLevel: deleteField(),
        binCode: deleteField()
      });
      showToast(`Removed ${item.itemNumber || item.name} from map slot`, 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
      showToast('Failed to remove item from slot', 'error');
    }
  };

  // Scale helpers for meter measurements on canvas
  const pxToMetersX = (px: number) =>
    activeWarehouse ? ((px / activeWarehouse.canvasWidth) * activeWarehouse.widthMeters).toFixed(1) : '0';
  const pxToMetersY = (px: number) =>
    activeWarehouse ? ((px / activeWarehouse.canvasHeight) * activeWarehouse.heightMeters).toFixed(1) : '0';

  return (
    <div className="space-y-4">
      {/* Top Bar: Work-Site Warehouses Strip & Locator Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Warehouse className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>Warehouse &amp; Rack Location Map</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Click a warehouse to see all registered inventory stored inside, or click any drawn rack, row, or storage area to inspect exact item locations.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Real Google Map vs Indoor Blueprint View Switch */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  if (hasUnsavedLayout) {
                    showToast('Save or discard your blueprint layout changes first', 'info');
                    return;
                  }
                  setCanvasViewMode('google_map');
                  setMapMode('inspect');
                }}
                className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  canvasViewMode === 'google_map'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Real Google Map</span>
              </button>
              <button
                type="button"
                onClick={() => setCanvasViewMode('blueprint')}
                className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  canvasViewMode === 'blueprint'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                <span>Indoor Blueprint</span>
              </button>
            </div>

            {/* Global Item Locator Input */}
            <div className="relative w-56 sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={locatorSearch}
                onChange={(e) => setLocatorSearch(e.target.value)}
                placeholder="Locate item #, name, declaration, rack..."
                className="w-full pl-8 pr-7 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {locatorSearch && (
                <button
                  type="button"
                  onClick={() => setLocatorSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {isSupervisorUser && (
              <button
                type="button"
                onClick={openCreateWarehouseModal}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Warehouse</span>
              </button>
            )}
          </div>
        </div>

        {/* Locator Match Banner */}
        {locatorSearch.trim() !== '' && (
          <div className="flex items-center justify-between gap-2 flex-wrap px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs">
            <div className="flex items-center gap-2 text-amber-950 font-medium">
              <Compass className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Found <strong className="font-mono tabular-nums">{locatorMatches.matchedItems.length}</strong> matching item(s) across{' '}
                <strong className="font-mono tabular-nums">{locatorMatches.warehouseIds.size}</strong> warehouse(s). Matching warehouses and racks are highlighted.
              </span>
            </div>
            {locatorMatches.matchedItems.length > 0 && locatorMatches.warehouseIds.size > 0 && (
              <button
                type="button"
                onClick={() => {
                  const firstMatched = locatorMatches.matchedItems.find((i) => i.warehouseId);
                  if (firstMatched?.warehouseId) {
                    setSelectedWarehouseId(firstMatched.warehouseId);
                    setSelectedZoneId(firstMatched.warehouseZoneId || null);
                    setMapMode('inspect');
                  }
                }}
                className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Jump to First Match
              </button>
            )}
          </div>
        )}

        {/* Warehouse Selector Cards */}
        {warehouseMaps.length === 0 ? (
          canvasViewMode === 'blueprint' ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
              <Warehouse className="w-9 h-9 text-slate-400 mx-auto mb-2.5" />
              <h4 className="text-sm font-bold text-slate-800">No Warehouse Maps Created Yet</h4>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                Switch to Real Google Map to draw a warehouse fence or box directly on satellite imagery, or create a manual indoor floor plan here.
              </p>
              {isSupervisorUser && (
                <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setCanvasViewMode('google_map')}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Globe className="w-4 h-4" />
                    <span>Draw on Real Google Map</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateWarehouseModal}
                    className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Manual Warehouse</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 text-xs text-indigo-950">
                <Globe className="w-4 h-4 text-indigo-600 shrink-0" />
                <span>
                  <strong>No warehouses drawn yet.</strong> Search your work site or click <strong>My Work GPS</strong> on the Google Map below, then click <strong>Draw Warehouse Fence</strong> or <strong>Draw Warehouse Box</strong> to mark your first warehouse or storage yard.
                </span>
              </div>
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {warehouseMaps.map((wh) => {
              const whItems = getItemsInWarehouse(wh);
              const isSelected = wh.id === activeWarehouse?.id;
              const hasSearchHit = locatorMatches.warehouseIds.has(wh.id);
              const rackCount = (wh.zones || []).filter((z) => z.zoneType !== 'aisle').length;
              return (
                <button
                  key={wh.id}
                  type="button"
                  onClick={() => {
                    if (hasUnsavedLayout) {
                      showToast('Save or discard your current floor layout changes first', 'info');
                      return;
                    }
                    setSelectedWarehouseId(wh.id);
                    setSelectedZoneId(null);
                    setRowSubFilter('all');
                  }}
                  className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-50/60 border-indigo-500 ring-1 ring-indigo-500'
                      : hasSearchHit
                      ? 'bg-amber-50/70 border-amber-400'
                      : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs text-slate-500">
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: wh.color || '#2563eb' }}
                        />
                        <span className="font-mono font-bold text-indigo-700">{wh.code}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{wh.widthMeters}m × {wh.heightMeters}m</span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 truncate mt-0.5">{wh.name}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900 leading-none">
                        {whItems.length}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">items</div>
                    </div>
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="truncate flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{wh.address || wh.siteLocation || 'Address not set'}</span>
                    </span>
                    <span className="shrink-0 font-medium text-slate-600 tabular-nums">
                      {rackCount} zones
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split Workspace: Interactive Real Google Map / Floor-Plan Canvas (Left) + Inventory & Zone Inspector (Right) */}
      {(activeWarehouse || canvasViewMode === 'google_map') && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* LEFT: Real Google Map OR Indoor Floor-Plan Blueprint */}
          <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 overflow-hidden">
            {/* Warehouse Address & Mode Header */}
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap bg-slate-50/60">
              {activeWarehouse ? (
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: activeWarehouse.color || '#2563eb' }}
                    />
                    <span className="font-mono text-xs font-bold text-indigo-700">{activeWarehouse.code}</span>
                    <span className="text-sm font-bold text-slate-900">{activeWarehouse.name}</span>
                    {activeWarehouse.siteLocation && (
                      <span className="text-xs text-slate-500">· {activeWarehouse.siteLocation}</span>
                    )}
                    {activeWarehouse.areaSqMeters ? (
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        · {activeWarehouse.areaSqMeters.toLocaleString()} m²
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-xs text-slate-500 mt-0.5">
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>{activeWarehouse.address || 'No physical address entered yet'}</span>
                    </span>
                    {activeWarehouse.latitude !== undefined && activeWarehouse.longitude !== undefined && (
                      <a
                        href={`https://www.google.com/maps?q=${activeWarehouse.latitude},${activeWarehouse.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 hover:text-indigo-800 font-medium inline-flex items-center gap-1"
                      >
                        <span className="font-mono tabular-nums">
                          {activeWarehouse.latitude.toFixed(5)}, {activeWarehouse.longitude.toFixed(5)}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-indigo-600" />
                    <span>Satellite Site Map — Draw Warehouse Fence or Box</span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Navigate to your real facility location, draw the warehouse boundary, then add racks and rows inside.
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                {isSupervisorUser && activeWarehouse && (
                  <>
                    {/* Blueprint-only Inspect vs Draw Mode Segmented Switch */}
                    {canvasViewMode === 'blueprint' && (
                      <div className="flex items-center bg-slate-200/70 p-0.5 rounded-lg text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => {
                            if (hasUnsavedLayout) {
                              showToast('Click Save Layout or Discard before switching to Browse mode', 'info');
                              return;
                            }
                            setMapMode('inspect');
                            setActiveTool('select');
                          }}
                          className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            mapMode === 'inspect'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Browse &amp; Locate
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftZones(activeWarehouse.zones || []);
                            setMapMode('edit');
                            setActiveTool('rack');
                          }}
                          className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            mapMode === 'edit'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Draw &amp; Edit Layout
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditWarehouseModal(activeWarehouse)}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-medium flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      title="Edit warehouse name, physical address, dimensions, color, and GPS"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Address &amp; Info</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {canvasViewMode === 'google_map' ? (
              <div className="p-3 sm:p-4 bg-slate-100/70 space-y-3">
                <GoogleWarehouseMapCanvas
                  warehouseMaps={warehouseMaps}
                  activeWarehouse={activeWarehouse}
                  activeZones={activeWarehouse?.zones || []}
                  selectedZoneId={selectedZoneId}
                  warehouseItemCounts={warehouseItemCounts}
                  zoneItemCounts={zoneItemCounts}
                  highlightedWarehouseIds={locatorMatches.warehouseIds}
                  highlightedZoneIds={locatorMatches.zoneIds}
                  isSupervisorUser={isSupervisorUser}
                  onSelectWarehouse={(whId) => {
                    setSelectedWarehouseId(whId);
                    setSelectedZoneId(null);
                    setRowSubFilter('all');
                  }}
                  onSelectZone={(zId) => {
                    setSelectedZoneId(zId);
                    setRowSubFilter('all');
                  }}
                  onWarehouseGeometryDrawn={handleWarehouseGeometryDrawn}
                  onZoneGeometryDrawn={handleZoneGeometryDrawn}
                  onWarehousePolygonReshaped={handleWarehousePolygonReshaped}
                  onZonePolygonReshaped={handleZonePolygonReshaped}
                  showToast={showToast}
                />

                {/* Clean Legend Footer */}
                <div className="flex items-center justify-between gap-3 flex-wrap text-[11px] text-slate-600">
                  <div className="flex items-center gap-3 flex-wrap">
                    {(['rack', 'row', 'shelf', 'yard', 'chemical_bay', 'staging'] as WarehouseZoneType[]).map(
                      (zt) => (
                        <span key={zt} className="inline-flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-xs"
                            style={{ backgroundColor: ZONE_TYPE_META[zt].color }}
                          />
                          <span>{ZONE_TYPE_META[zt].label.split(' / ')[0]}</span>
                        </span>
                      )
                    )}
                  </div>
                  <span className="text-slate-500 tabular-nums">
                    Unmapped On-Hand Stock: <strong className="text-slate-800">{unmappedOnHandItems.length}</strong> items
                  </span>
                </div>
              </div>
            ) : (
              activeWarehouse && (
                <>
                  {/* Drawing Toolbar (Visible in Blueprint Draw & Edit Mode) */}
                  {mapMode === 'edit' && isSupervisorUser && (
              <div className="px-4 py-2.5 bg-indigo-50/60 border-b border-indigo-200/80 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer ${
                      activeTool === 'select'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Move className="w-3.5 h-3.5" />
                    <span>Select / Move</span>
                  </button>

                  {(['rack', 'row', 'shelf', 'yard', 'chemical_bay', 'staging', 'aisle'] as WarehouseZoneType[]).map(
                    (zt) => {
                      const meta = ZONE_TYPE_META[zt];
                      const active = activeTool === zt;
                      return (
                        <button
                          key={zt}
                          type="button"
                          onClick={() => setActiveTool(zt)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: active ? '#ffffff' : meta.color }}
                          />
                          <span>Draw {meta.label.split(' / ')[0]}</span>
                        </button>
                      );
                    }
                  )}

                  <button
                    type="button"
                    onClick={() => handleQuickAddZone(activeTool === 'select' ? 'rack' : activeTool)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-indigo-700 border border-indigo-300 hover:bg-indigo-50 whitespace-nowrap cursor-pointer"
                    title="Tap to insert a zone block without dragging"
                  >
                    + Quick Insert
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {hasUnsavedLayout && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftZones(activeWarehouse.zones || []);
                        setHasUnsavedLayout(false);
                        setMapMode('inspect');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-600 border border-slate-300 hover:bg-slate-50 cursor-pointer"
                    >
                      Discard
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveLayout}
                    disabled={isSavingLayout}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingLayout ? 'Saving...' : 'Save Layout'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Helper Tip Strip */}
            <div className="px-4 py-2 bg-white border-b border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500 flex-wrap">
              <span>
                {mapMode === 'edit'
                  ? activeTool === 'select'
                    ? 'Drag any rack/row to move it, drag its bottom-right corner to resize, or edit its label and rows on the right.'
                    : `Click and drag anywhere on the floor grid below to draw a new ${ZONE_TYPE_META[activeTool].label}.`
                  : 'Click any rack, row, or storage bay to inspect items stored there. Click empty floor to view all items in this warehouse.'}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                Floor: {activeWarehouse.widthMeters}m × {activeWarehouse.heightMeters}m · Grid: 1 cell ≈ {(activeWarehouse.widthMeters / (activeWarehouse.canvasWidth / GRID_STEP)).toFixed(1)}m
              </span>
            </div>

            {/* Interactive SVG Architectural Blueprint */}
            <div className="p-3 sm:p-4 bg-slate-100/70">
              <div className="relative w-full rounded-xl border border-slate-300 bg-white overflow-hidden select-none">
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${activeWarehouse.canvasWidth} ${activeWarehouse.canvasHeight}`}
                  className={`w-full h-auto block touch-none ${
                    mapMode === 'edit' && activeTool !== 'select'
                      ? 'cursor-crosshair'
                      : 'cursor-default'
                  }`}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerLeave={() => {
                    if (dragState) setDragState(null);
                  }}
                >
                  <defs>
                    <pattern
                      id="wh-minor-grid"
                      width={GRID_STEP}
                      height={GRID_STEP}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d={`M ${GRID_STEP} 0 L 0 0 0 ${GRID_STEP}`}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth="0.75"
                      />
                    </pattern>
                    <pattern
                      id="wh-major-grid"
                      width={GRID_STEP * 5}
                      height={GRID_STEP * 5}
                      patternUnits="userSpaceOnUse"
                    >
                      <rect
                        width={GRID_STEP * 5}
                        height={GRID_STEP * 5}
                        fill="url(#wh-minor-grid)"
                      />
                      <path
                        d={`M ${GRID_STEP * 5} 0 L 0 0 0 ${GRID_STEP * 5}`}
                        fill="none"
                        stroke="#cbd5e1"
                        strokeWidth="1.2"
                      />
                    </pattern>
                  </defs>

                  {/* Floor Background */}
                  <rect
                    data-floor-bg="true"
                    x={0}
                    y={0}
                    width={activeWarehouse.canvasWidth}
                    height={activeWarehouse.canvasHeight}
                    fill="url(#wh-major-grid)"
                  />

                  {/* Outer Warehouse Structural Wall */}
                  <rect
                    data-floor-bg="true"
                    x={8}
                    y={8}
                    width={activeWarehouse.canvasWidth - 16}
                    height={activeWarehouse.canvasHeight - 16}
                    fill="none"
                    stroke="#334155"
                    strokeWidth="3"
                    rx="6"
                  />

                  {/* Scale Ruler Markers (Top Edge) */}
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const xPos = 16 + frac * (activeWarehouse.canvasWidth - 32);
                    const meters = Math.round(frac * activeWarehouse.widthMeters);
                    return (
                      <text
                        key={`ruler-x-${frac}`}
                        x={xPos}
                        y={24}
                        textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                        fontSize="10"
                        fill="#64748b"
                        fontFamily="monospace"
                      >
                        {meters}m
                      </text>
                    );
                  })}

                  {/* Empty Blueprint Prompt */}
                  {visibleZones.length === 0 && !drawPreview && (
                    <g pointerEvents="none">
                      <text
                        x={activeWarehouse.canvasWidth / 2}
                        y={activeWarehouse.canvasHeight / 2 - 10}
                        textAnchor="middle"
                        fontSize="18"
                        fontWeight="700"
                        fill="#64748b"
                      >
                        No Racks or Storage Rows Drawn Yet
                      </text>
                      <text
                        x={activeWarehouse.canvasWidth / 2}
                        y={activeWarehouse.canvasHeight / 2 + 16}
                        textAnchor="middle"
                        fontSize="13"
                        fill="#94a3b8"
                      >
                        Switch to &quot;Draw &amp; Edit Layout&quot; above, pick a Rack or Row tool, and drag on this floor grid.
                      </text>
                    </g>
                  )}

                  {/* Drawn Racks / Rows / Shelves / Bays */}
                  {visibleZones.map((zone) => {
                    const isSelected = zone.id === selectedZoneId;
                    const zoneItems = getItemsInZone(activeWarehouse, zone);
                    const isSearchHit = locatorMatches.zoneIds.has(zone.id);
                    const isAisle = zone.zoneType === 'aisle';
                    const rowsToDraw = Math.min(Math.max(zone.rowsCount || 0, 0), 12);

                    return (
                      <g
                        key={zone.id}
                        onPointerDown={(e) => handleZonePointerDown(e, zone, 'move')}
                        className={
                          mapMode === 'edit' && activeTool === 'select'
                            ? 'cursor-move'
                            : 'cursor-pointer'
                        }
                      >
                        {/* Search Match Glow */}
                        {isSearchHit && (
                          <rect
                            x={zone.x - 5}
                            y={zone.y - 5}
                            width={zone.width + 10}
                            height={zone.height + 10}
                            rx="10"
                            fill="none"
                            stroke="#f59e0b"
                            strokeWidth="4"
                            strokeDasharray="8 4"
                          />
                        )}

                        {/* Zone Body */}
                        <rect
                          x={zone.x}
                          y={zone.y}
                          width={zone.width}
                          height={zone.height}
                          rx="6"
                          fill={isAisle ? '#f1f5f9' : '#ffffff'}
                          stroke={isSelected ? '#0f172a' : zone.color}
                          strokeWidth={isSelected ? 3 : 2}
                          strokeDasharray={isAisle ? '6 4' : undefined}
                        />

                        {/* Subtle Colored Top Tint */}
                        <rect
                          x={zone.x + 1}
                          y={zone.y + 1}
                          width={Math.max(zone.width - 2, 0)}
                          height={Math.max(zone.height - 2, 0)}
                          rx="5"
                          fill={zone.color}
                          fillOpacity={isSelected ? 0.16 : isAisle ? 0.06 : 0.09}
                          pointerEvents="none"
                        />

                        {/* Architectural Row / Bay Internal Divider Lines */}
                        {!isAisle && rowsToDraw > 1 && zone.width >= zone.height &&
                          Array.from({ length: rowsToDraw - 1 }).map((_, idx) => {
                            const lineX = zone.x + ((idx + 1) * zone.width) / rowsToDraw;
                            return (
                              <line
                                key={`${zone.id}-div-v-${idx}`}
                                x1={lineX}
                                y1={zone.y + 28}
                                x2={lineX}
                                y2={zone.y + zone.height - 4}
                                stroke={zone.color}
                                strokeOpacity="0.28"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                                pointerEvents="none"
                              />
                            );
                          })}

                        {!isAisle && rowsToDraw > 1 && zone.height > zone.width &&
                          Array.from({ length: rowsToDraw - 1 }).map((_, idx) => {
                            const lineY = zone.y + 28 + ((idx + 1) * (zone.height - 32)) / rowsToDraw;
                            return (
                              <line
                                key={`${zone.id}-div-h-${idx}`}
                                x1={zone.x + 4}
                                y1={lineY}
                                x2={zone.x + zone.width - 4}
                                y2={lineY}
                                stroke={zone.color}
                                strokeOpacity="0.28"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                                pointerEvents="none"
                              />
                            );
                          })}

                        {/* Zone Header Band */}
                        <rect
                          x={zone.x + 1}
                          y={zone.y + 1}
                          width={Math.max(zone.width - 2, 0)}
                          height={24}
                          rx="4"
                          fill={zone.color}
                          fillOpacity={isAisle ? 0.2 : 0.92}
                          pointerEvents="none"
                        />

                        {/* Zone Code */}
                        <text
                          x={zone.x + 8}
                          y={zone.y + 17}
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="monospace"
                          fill={isAisle ? '#334155' : '#ffffff'}
                          pointerEvents="none"
                        >
                          {zone.code}
                        </text>

                        {/* Live Item Count Pill inside SVG Header */}
                        {!isAisle && (
                          <g pointerEvents="none">
                            <rect
                              x={zone.x + zone.width - 54}
                              y={zone.y + 4}
                              width={48}
                              height={18}
                              rx="4"
                              fill={zoneItems.length > 0 ? '#0f172a' : 'rgba(255,255,255,0.22)'}
                            />
                            <text
                              x={zone.x + zone.width - 30}
                              y={zone.y + 16}
                              textAnchor="middle"
                              fontSize="10"
                              fontWeight="700"
                              fontFamily="monospace"
                              fill="#ffffff"
                            >
                              {zoneItems.length} {zoneItems.length === 1 ? 'item' : 'items'}
                            </text>
                          </g>
                        )}

                        {/* Zone Label */}
                        <text
                          x={zone.x + 8}
                          y={zone.y + 42}
                          fontSize="12"
                          fontWeight="700"
                          fill="#0f172a"
                          pointerEvents="none"
                        >
                          {zone.label.length > Math.floor(zone.width / 8)
                            ? `${zone.label.slice(0, Math.max(8, Math.floor(zone.width / 8) - 2))}…`
                            : zone.label}
                        </text>

                        {/* Rows & Levels Subtitle */}
                        {zone.height >= 64 && !isAisle && (
                          <text
                            x={zone.x + 8}
                            y={zone.y + 58}
                            fontSize="10"
                            fill="#475569"
                            fontFamily="monospace"
                            pointerEvents="none"
                          >
                            {zone.rowsCount ? `${zone.rowsCount} rows` : 'Open'} · {zone.levelsCount || 1}L · {pxToMetersX(zone.width)}×{pxToMetersY(zone.height)}m
                          </text>
                        )}

                        {/* Resize Corner Handle (Edit Mode + Selected) */}
                        {mapMode === 'edit' && activeTool === 'select' && isSelected && (
                          <g
                            onPointerDown={(e) => handleZonePointerDown(e, zone, 'resize')}
                            className="cursor-nwse-resize"
                          >
                            <rect
                              x={zone.x + zone.width - 14}
                              y={zone.y + zone.height - 14}
                              width={14}
                              height={14}
                              rx="3"
                              fill="#0f172a"
                              stroke="#ffffff"
                              strokeWidth="1.5"
                            />
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Active Drag-to-Draw Preview Rectangle */}
                  {drawPreview && activeTool !== 'select' && (() => {
                    const rx = Math.min(drawPreview.startX, drawPreview.currentX);
                    const ry = Math.min(drawPreview.startY, drawPreview.currentY);
                    const rw = Math.abs(drawPreview.currentX - drawPreview.startX);
                    const rh = Math.abs(drawPreview.currentY - drawPreview.startY);
                    const color = ZONE_TYPE_META[activeTool].color;
                    return (
                      <g pointerEvents="none">
                        <rect
                          x={rx}
                          y={ry}
                          width={rw}
                          height={rh}
                          rx="6"
                          fill={color}
                          fillOpacity="0.18"
                          stroke={color}
                          strokeWidth="2.5"
                          strokeDasharray="6 4"
                        />
                        <text
                          x={rx + 8}
                          y={ry + 18}
                          fontSize="11"
                          fontWeight="700"
                          fontFamily="monospace"
                          fill={color}
                        >
                          {pxToMetersX(rw)}m × {pxToMetersY(rh)}m
                        </text>
                      </g>
                    );
                  })()}
                </svg>
              </div>

              {/* Clean Legend Footer */}
              <div className="mt-3 flex items-center justify-between gap-3 flex-wrap text-[11px] text-slate-600">
                <div className="flex items-center gap-3 flex-wrap">
                  {(['rack', 'row', 'shelf', 'yard', 'chemical_bay', 'staging'] as WarehouseZoneType[]).map(
                    (zt) => (
                      <span key={zt} className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-xs"
                          style={{ backgroundColor: ZONE_TYPE_META[zt].color }}
                        />
                        <span>{ZONE_TYPE_META[zt].label.split(' / ')[0]}</span>
                      </span>
                    )
                  )}
                </div>
                <span className="text-slate-500 tabular-nums">
                  Unmapped On-Hand Stock: <strong className="text-slate-800">{unmappedOnHandItems.length}</strong> items
                </span>
              </div>
            </div>
                </>
              )
            )}
          </div>

          {/* RIGHT: Zone Editor (Blueprint Edit Mode) OR Warehouse/Rack Inventory Inspector */}
          <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[760px]">
            {!activeWarehouse ? (
              <div className="p-6 space-y-4 my-auto">
                <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Map Your Real Work-Site Warehouses
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Use real Google Maps satellite imagery to outline each warehouse building or yard and organize racks/rows inside.
                  </p>
                </div>
                <ol className="space-y-2.5 text-xs text-slate-700">
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">1</span>
                    <span>Search your facility name or click <strong>My Work GPS</strong> on the map toolbar.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">2</span>
                    <span>Click <strong>Draw Warehouse Fence</strong> (custom perimeter) or <strong>Draw Warehouse Box</strong> (2 corners) and enter the warehouse name &amp; address.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">3</span>
                    <span>Click your warehouse on the map, draw <strong>+ Rack Box</strong>, <strong>+ Row Box</strong>, or <strong>+ Area Fence</strong> inside it, then assign inventory items to each slot.</span>
                  </li>
                </ol>
              </div>
            ) : canvasViewMode === 'blueprint' && mapMode === 'edit' && isSupervisorUser ? (
              /* EDIT MODE RIGHT PANEL: Rack / Row Property Editor */
              <div className="flex flex-col h-full">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-indigo-600" />
                    <span className="text-sm font-bold text-slate-900">
                      {selectedZone ? 'Edit Rack / Row Properties' : 'Layout Editor'}
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {draftZones.length} zones
                  </span>
                </div>

                {selectedZone ? (
                  <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="col-span-2">
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                          Rack / Row / Area Name
                        </label>
                        <input
                          type="text"
                          value={selectedZone.label}
                          onChange={(e) => handleUpdateDraftZone(selectedZone.id, { label: e.target.value })}
                          placeholder="e.g., Rack A1, Row B"
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                          Short Code
                        </label>
                        <input
                          type="text"
                          value={selectedZone.code}
                          onChange={(e) =>
                            handleUpdateDraftZone(selectedZone.id, { code: e.target.value.toUpperCase() })
                          }
                          placeholder="R-A1"
                          className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Area Type
                      </label>
                      <select
                        value={selectedZone.zoneType}
                        onChange={(e) => {
                          const newType = e.target.value as WarehouseZoneType;
                          handleUpdateDraftZone(selectedZone.id, {
                            zoneType: newType,
                            color: ZONE_TYPE_META[newType].color
                          });
                        }}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        {(Object.keys(ZONE_TYPE_META) as WarehouseZoneType[]).map((zt) => (
                          <option key={zt} value={zt}>
                            {ZONE_TYPE_META[zt].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                          Rows / Bays Inside
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          value={selectedZone.rowsCount ?? 0}
                          onChange={(e) =>
                            handleUpdateDraftZone(selectedZone.id, {
                              rowsCount: clamp(Number(e.target.value) || 0, 0, 24)
                            })
                          }
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                          Shelf Levels (Tiers)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={selectedZone.levelsCount ?? 1}
                          onChange={(e) =>
                            handleUpdateDraftZone(selectedZone.id, {
                              levelsCount: clamp(Number(e.target.value) || 1, 1, 12)
                            })
                          }
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-1.5">
                        Zone Color
                      </label>
                      <div className="flex items-center gap-2 flex-wrap">
                        {COLOR_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => handleUpdateDraftZone(selectedZone.id, { color: swatch })}
                            className={`w-6 h-6 rounded-md transition-transform cursor-pointer ${
                              selectedZone.color === swatch ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : ''
                            }`}
                            style={{ backgroundColor: swatch }}
                            aria-label={`Select color ${swatch}`}
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                        Address / Storage Remark
                      </label>
                      <textarea
                        rows={2}
                        value={selectedZone.addressNote || ''}
                        onChange={(e) =>
                          handleUpdateDraftZone(selectedZone.id, { addressNote: e.target.value })
                        }
                        placeholder="e.g., Heavy tools max 2 tons/bay, Free Zone customs bond area"
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleDuplicateZone(selectedZone)}
                        className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Duplicate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteZone(selectedZone.id)}
                        className="px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove Zone</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-5 text-center space-y-3 my-auto">
                    <Grid3X3 className="w-8 h-8 text-slate-300 mx-auto" />
                    <div className="text-xs text-slate-600 leading-relaxed">
                      Pick a drawing tool above and <strong>drag on the floor grid</strong> to draw a rack, row, shelf, or yard area — or click an existing zone to edit its name, rows, and shelf levels.
                    </div>
                  </div>
                )}

                {isSupervisorUser && activeWarehouse && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => handleDeleteWarehouse(activeWarehouse)}
                      className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                    >
                      Delete Warehouse
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveLayout}
                      disabled={isSavingLayout}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingLayout ? 'Saving...' : 'Save Layout'}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              /* INSPECT MODE RIGHT PANEL: Click Warehouse -> All Warehouse Inventory | Click Rack/Row -> Exact Rack/Row Items */
              <div className="flex flex-col h-full">
                {/* Breadcrumb & Primary Action Header */}
                <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      {selectedZone ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedZoneId(null);
                              setRowSubFilter('all');
                            }}
                            className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 mb-1 cursor-pointer"
                          >
                            <ArrowLeft className="w-3 h-3" />
                            <span>All items in {activeWarehouse.code}</span>
                          </button>
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: selectedZone.color }}
                            />
                            <h4 className="text-sm font-bold text-slate-900 truncate">
                              {selectedZone.code} — {selectedZone.label}
                            </h4>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {ZONE_TYPE_META[selectedZone.zoneType].label}
                            {selectedZone.rowsCount ? ` · ${selectedZone.rowsCount} rows` : ''}
                            {selectedZone.levelsCount ? ` · ${selectedZone.levelsCount} shelf levels` : ''}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-[11px] font-semibold text-slate-500">
                            Warehouse Inventory Directory
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 truncate">
                            {activeWarehouse.code} — {activeWarehouse.name}
                          </h4>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {activeWarehouse.address || 'Click any rack or row on the left to filter by slot'}
                          </div>
                        </>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xl font-bold font-mono tabular-nums text-slate-900 leading-none">
                        {inspectorItems.length}
                      </div>
                      <div className="text-[11px] text-slate-500">stored</div>
                    </div>
                  </div>

                  {selectedZone?.addressNote && !zoneEditDraft && (
                    <div className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5">
                      {selectedZone.addressNote}
                    </div>
                  )}

                  {/* Inline Rack / Row Quick Editor in Real Google Map Mode */}
                  {isSupervisorUser && selectedZone && canvasViewMode === 'google_map' && zoneEditDraft && (
                    <div className="p-3 bg-white border border-indigo-200 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-indigo-900 flex items-center gap-1">
                          <SlidersHorizontal className="w-3 h-3" />
                          <span>Edit Rack / Row Info</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setZoneEditDraft(null)}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={zoneEditDraft.label}
                          onChange={(e) => setZoneEditDraft({ ...zoneEditDraft, label: e.target.value })}
                          placeholder="Rack / Row Name"
                          className="col-span-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-900"
                        />
                        <input
                          type="text"
                          value={zoneEditDraft.code}
                          onChange={(e) => setZoneEditDraft({ ...zoneEditDraft, code: e.target.value.toUpperCase() })}
                          placeholder="R-01"
                          className="px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={zoneEditDraft.zoneType}
                          onChange={(e) => {
                            const nt = e.target.value as WarehouseZoneType;
                            setZoneEditDraft({ ...zoneEditDraft, zoneType: nt, color: ZONE_TYPE_META[nt].color });
                          }}
                          className="col-span-1 px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] font-medium text-slate-800"
                        >
                          {(Object.keys(ZONE_TYPE_META) as WarehouseZoneType[]).map((zt) => (
                            <option key={zt} value={zt}>{ZONE_TYPE_META[zt].label.split(' / ')[0]}</option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          value={zoneEditDraft.rowsCount ?? 0}
                          onChange={(e) => setZoneEditDraft({ ...zoneEditDraft, rowsCount: clamp(Number(e.target.value) || 0, 0, 24) })}
                          placeholder="Rows"
                          title="Number of rows/bays"
                          className="px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900"
                        />
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={zoneEditDraft.levelsCount ?? 1}
                          onChange={(e) => setZoneEditDraft({ ...zoneEditDraft, levelsCount: clamp(Number(e.target.value) || 1, 1, 12) })}
                          placeholder="Levels"
                          title="Shelf levels"
                          className="px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {COLOR_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => setZoneEditDraft({ ...zoneEditDraft, color: swatch })}
                            className={`w-5 h-5 rounded-md cursor-pointer ${
                              zoneEditDraft.color === swatch ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                            }`}
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </div>
                      <input
                        type="text"
                        value={zoneEditDraft.addressNote || ''}
                        onChange={(e) => setZoneEditDraft({ ...zoneEditDraft, addressNote: e.target.value })}
                        placeholder="Storage remark (e.g., Heavy skids, DG bond area)"
                        className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                      />
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteZoneImmediate(zoneEditDraft.id)}
                          disabled={isSavingZoneEdit}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveQuickZoneEdit}
                          disabled={isSavingZoneEdit}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          <span>{isSavingZoneEdit ? 'Saving...' : 'Save Info'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isSupervisorUser && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openAssignItemsModal()}
                        className="flex-1 py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {selectedZone
                            ? `Place Items into ${selectedZone.code}`
                            : `Place Items into ${activeWarehouse.code}`}
                        </span>
                      </button>
                      {selectedZone && canvasViewMode === 'google_map' && !zoneEditDraft && (
                        <button
                          type="button"
                          onClick={() => setZoneEditDraft({ ...selectedZone })}
                          className="py-2 px-2.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          title="Edit rack/row name, code, rows, levels, or delete"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Row Sub-Filter Tabs (if items have rows assigned) */}
                {availableRowTabs.length > 0 && (
                  <div className="px-4 py-2 border-b border-slate-100 flex items-center gap-1 overflow-x-auto bg-white">
                    <button
                      type="button"
                      onClick={() => setRowSubFilter('all')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        rowSubFilter === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All Rows
                    </button>
                    {availableRowTabs.map((rowName) => (
                      <button
                        key={rowName}
                        type="button"
                        onClick={() => setRowSubFilter(rowName)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                          rowSubFilter === rowName
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {rowName}
                      </button>
                    ))}
                  </div>
                )}

                {/* Registered Inventory List for Selected Warehouse or Selected Rack/Row */}
                <div className="divide-y divide-slate-100 overflow-y-auto flex-1">
                  {inspectorItems.length === 0 ? (
                    <div className="p-8 text-center">
                      <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                      <div className="text-xs font-bold text-slate-700">
                        {selectedZone
                          ? `No items registered in ${selectedZone.label}`
                          : `No inventory registered in ${activeWarehouse.name} yet`}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {isSupervisorUser
                          ? 'Click the button above to assign inventory items to this location.'
                          : 'Items assigned here by your supervisor will appear automatically.'}
                      </p>
                    </div>
                  ) : (
                    inspectorItems.map((item) => {
                      const photos = getAssetPhotos(item);
                      const matchedZone = activeWarehouse.zones.find(
                        (z) => z.id === item.warehouseZoneId
                      );
                      return (
                        <div
                          key={item.id}
                          className="p-3.5 hover:bg-slate-50/80 transition-colors flex items-start gap-3"
                        >
                          {/* Photo Thumbnail or Fallback Icon */}
                          <div className="w-12 h-12 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                            {photos[0] ? (
                              <img
                                src={photos[0]}
                                alt={item.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : item.classification === 'chemical' ? (
                              <FlaskConical className="w-5 h-5 text-purple-500" />
                            ) : item.classification === 'ms_spare_part' ? (
                              <Layers className="w-5 h-5 text-emerald-600" />
                            ) : (
                              <Box className="w-5 h-5 text-slate-400" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 truncate">
                                  {item.name}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono truncate">
                                  {item.itemNumber || item.serialNumber || 'No Item #'}
                                  {item.quantity ? ` · Qty ${item.quantity} ${item.unit || ''}` : ''}
                                </div>
                              </div>
                              <span className="text-[11px] font-semibold text-slate-600 shrink-0 capitalize">
                                {item.status.replace('-', ' ')}
                              </span>
                            </div>

                            {/* Exact Rack / Row / Level Address Line */}
                            <div className="mt-1.5 text-[11px] font-medium text-indigo-700 flex items-center gap-1 flex-wrap">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span>
                                {matchedZone ? `${matchedZone.code} (${matchedZone.label})` : item.rackCode || 'General Floor'}
                              </span>
                              {item.rowCode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.rowCode}</span>
                                </>
                              )}
                              {item.shelfLevel && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.shelfLevel}</span>
                                </>
                              )}
                              {item.binCode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{item.binCode}</span>
                                </>
                              )}
                            </div>

                            {/* Quick Actions */}
                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              {onInspectItemInRegistry && (
                                <button
                                  type="button"
                                  onClick={() => onInspectItemInRegistry(item)}
                                  className="text-[11px] font-semibold text-slate-700 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>Open Card</span>
                                </button>
                              )}
                              {isSupervisorUser && (
                                <>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => openAssignItemsModal(item)}
                                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Move Slot</span>
                                  </button>
                                  <span className="text-slate-300">|</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveItemFromLocation(item)}
                                    className="text-[11px] font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Quick Rack Directory Footer (when viewing whole warehouse) */}
                {!selectedZone && activeWarehouse.zones.length > 0 && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70">
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                      Jump to Drawn Rack / Row:
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {activeWarehouse.zones
                        .filter((z) => z.zoneType !== 'aisle')
                        .map((z) => {
                          const cnt = getItemsInZone(activeWarehouse, z).length;
                          return (
                            <button
                              key={z.id}
                              type="button"
                              onClick={() => {
                                setSelectedZoneId(z.id);
                                setRowSubFilter('all');
                              }}
                              className="px-2 py-1 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-lg text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span
                                className="w-2 h-2 rounded-xs"
                                style={{ backgroundColor: z.color }}
                              />
                              <span className="font-mono">{z.code}</span>
                              <span className="text-slate-400 tabular-nums">({cnt})</span>
                              <ChevronRight className="w-3 h-3 text-slate-400" />
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: Create / Edit Warehouse & Work Location Address */}
      {warehouseModalMode && (
        <div className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {warehouseModalMode === 'create'
                    ? 'Create Warehouse / Work Location Map'
                    : 'Edit Warehouse Address & Dimensions'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Define the facility address and floor dimensions before drawing racks and rows.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setWarehouseModalMode(null);
                  setPendingDrawnWarehouseGeo(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWarehouseInfo} className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto">
              {warehouseModalMode === 'create' && pendingDrawnWarehouseGeo && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-950">
                  <div>
                    <div className="font-bold">
                      Real Map {pendingDrawnWarehouseGeo.shapeType === 'fence' ? 'Warehouse Fence' : 'Warehouse Box'} Captured
                    </div>
                    <div className="text-[11px] text-emerald-800 mt-0.5 font-mono tabular-nums">
                      {pendingDrawnWarehouseGeo.polygon.length} corners · {pendingDrawnWarehouseGeo.widthMeters}m × {pendingDrawnWarehouseGeo.heightMeters}m · {pendingDrawnWarehouseGeo.areaSqMeters.toLocaleString()} m²
                    </div>
                  </div>
                  <Globe className="w-5 h-5 text-emerald-600 shrink-0" />
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Warehouse / Location Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="e.g., Main Free Zone Warehouse 1"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value.toUpperCase())}
                    placeholder="WH-01"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Physical Work Location Address *
                </label>
                <input
                  type="text"
                  required
                  value={whAddress}
                  onChange={(e) => setWhAddress(e.target.value)}
                  placeholder="e.g., MM Logistics Free Zone (6613), Gate 2, Ranong Port"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Work Site / Base
                  </label>
                  <input
                    type="text"
                    value={whSiteLocation}
                    onChange={(e) => setWhSiteLocation(e.target.value)}
                    placeholder="Ranong / Songkhla"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Floor Width (m)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={2000}
                    value={whWidthMeters}
                    onChange={(e) => setWhWidthMeters(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Floor Depth (m)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={2000}
                    value={whHeightMeters}
                    onChange={(e) => setWhHeightMeters(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900"
                  />
                </div>
              </div>

              {/* Optional GPS Location Capture */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Work Location GPS Coordinates (Optional)
                  </span>
                  <button
                    type="button"
                    onClick={handleCaptureWorkGps}
                    disabled={isDetectingGps}
                    className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>{isDetectingGps ? 'Detecting...' : 'Use Current GPS'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={whLat}
                    onChange={(e) => setWhLat(e.target.value)}
                    placeholder="Latitude (e.g. 9.9529)"
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
                  />
                  <input
                    type="text"
                    value={whLng}
                    onChange={(e) => setWhLng(e.target.value)}
                    placeholder="Longitude (e.g. 98.6085)"
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              {warehouseModalMode === 'create' && (
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                    Starting Floor Layout
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'racks', title: 'Rack Warehouse', desc: 'Racks + Row + Chem + Staging' },
                      { id: 'yard', title: 'Open Yard & Bays', desc: 'Yard Rows + DG + Gate' },
                      { id: 'blank', title: 'Blank Floor', desc: 'Draw all racks myself' }
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setWhTemplate(opt.id as any)}
                        className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          whTemplate === opt.id
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.title}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Warehouse Boundary Color on Map
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setWhColor(swatch)}
                      className={`w-6 h-6 rounded-md transition-transform cursor-pointer ${
                        whColor === swatch ? 'ring-2 ring-offset-2 ring-slate-900 scale-110' : ''
                      }`}
                      style={{ backgroundColor: swatch }}
                      aria-label={`Select warehouse color ${swatch}`}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  Warehouse Notes / Access Instructions
                </label>
                <textarea
                  rows={2}
                  value={whNotes}
                  onChange={(e) => setWhNotes(e.target.value)}
                  placeholder="Optional gate contact, forklift clearance, or customs bond notes"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div className="pt-2 flex items-center justify-between gap-2">
                {warehouseModalMode === 'edit' && activeWarehouse && isSupervisorUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      setWarehouseModalMode(null);
                      handleDeleteWarehouse(activeWarehouse);
                    }}
                    className="text-xs font-semibold text-rose-600 hover:text-rose-800 cursor-pointer"
                  >
                    Delete Warehouse
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWarehouseModalMode(null);
                      setPendingDrawnWarehouseGeo(null);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingWarehouse}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingWarehouse
                      ? 'Saving...'
                      : warehouseModalMode === 'create'
                      ? 'Save Warehouse'
                      : 'Save Changes'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Place / Assign Specific Items into Warehouse & Rack / Row */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-[120] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Put Inventory Items into Warehouse &amp; Rack / Row
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Select the target warehouse, rack/row, and shelf slot, then check the items stored there.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Target Location Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    1. Target Warehouse *
                  </label>
                  <select
                    value={assignTargetWarehouseId}
                    onChange={(e) => {
                      const nextWhId = e.target.value;
                      setAssignTargetWarehouseId(nextWhId);
                      const found = warehouseMaps.find((w) => w.id === nextWhId);
                      setAssignTargetZoneId(found?.zones.find((z) => z.zoneType !== 'aisle')?.id || '');
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                  >
                    {warehouseMaps.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    2. Specific Rack / Row / Storage Area
                  </label>
                  <select
                    value={assignTargetZoneId}
                    onChange={(e) => setAssignTargetZoneId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900"
                  >
                    <option value="">General Warehouse Floor (No specific rack)</option>
                    {(targetModalWarehouse?.zones || [])
                      .filter((z) => z.zoneType !== 'aisle')
                      .map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.code} — {z.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Exact Row / Shelf Level / Bin Address */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Row / Bay
                  </label>
                  <select
                    value={assignRowCode}
                    onChange={(e) => setAssignRowCode(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  >
                    <option value="">Any / Not specified</option>
                    {Array.from({ length: Math.max(targetModalZone?.rowsCount || 6, 1) }).map((_, i) => (
                      <option key={i} value={`Row ${i + 1}`}>
                        Row {i + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Shelf Level
                  </label>
                  <select
                    value={assignShelfLevel}
                    onChange={(e) => setAssignShelfLevel(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  >
                    <option value="">Ground / Floor</option>
                    {Array.from({ length: Math.max(targetModalZone?.levelsCount || 4, 1) }).map((_, i) => (
                      <option key={i} value={`Level ${i + 1}`}>
                        Level {i + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">
                    Bin / Slot (Optional)
                  </label>
                  <input
                    type="text"
                    value={assignBinCode}
                    onChange={(e) => setAssignBinCode(e.target.value)}
                    placeholder="e.g., Bin 04"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>

              {/* Item Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-slate-700">
                    3. Select Inventory Items ({assignSelectedIds.length} selected)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAssignShowOnlyUnmapped((prev) => !prev)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        assignShowOnlyUnmapped
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-300'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {assignShowOnlyUnmapped ? 'Showing Unmapped First' : 'Showing All On-Hand'}
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={assignSearch}
                    onChange={(e) => setAssignSearch(e.target.value)}
                    placeholder="Filter items by item #, name, serial #, or declaration..."
                    className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>

                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
                  {selectableAssignItems.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No matching inventory items. Try toggling &quot;Showing All On-Hand&quot; to relocate already-placed items.
                    </div>
                  ) : (
                    selectableAssignItems.map((item) => {
                      const isChecked = assignSelectedIds.includes(item.id);
                      const currentLoc = formatStructuredAddress(item, warehouseMaps);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            setAssignSelectedIds((prev) =>
                              prev.includes(item.id)
                                ? prev.filter((id) => id !== item.id)
                                : [...prev, item.id]
                            )
                          }
                          className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                            isChecked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono truncate">
                              {item.itemNumber || 'No Item #'}
                              {item.customsDeclarationNumber ? ` · ${item.customsDeclarationNumber}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0 max-w-[160px]">
                            <div className="text-[11px] text-slate-500 truncate">
                              {currentLoc || 'Unplaced'}
                            </div>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                Target:{' '}
                <strong className="text-slate-900">
                  {targetModalWarehouse?.code}
                  {targetModalZone ? ` / ${targetModalZone.code}` : ''}
                  {assignRowCode ? ` / ${assignRowCode}` : ''}
                  {assignShelfLevel ? ` / ${assignShelfLevel}` : ''}
                </strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveItemAssignments}
                  disabled={isSavingAssignments || assignSelectedIds.length === 0}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {isSavingAssignments
                      ? 'Saving...'
                      : `Save Location (${assignSelectedIds.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
