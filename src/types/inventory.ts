export interface InventoryAsset {
  id: string;
  itemNumber: string; // List number of item
  name: string;
  type: string; // Category (e.g., Equipment, Tool, Machine, Chemical, Electrical, Spares)
  classification?: 'asset' | 'ms_spare_part' | 'chemical'; // Separate between Assets, M&S (Spare Part), and Chemical
  chemicalForm?: 'dry_chemical' | 'liquid_chemical'; // Chemical physical form: Dry chemical vs Liquid chemical
  dangerousGoodsType?: 'dangerous_goods' | 'non_dangerous_goods'; // Chemical hazard classification: Dangerous Goods vs Non-Dangerous Goods
  chemicalInsideConfirmed?: boolean; // Tote Tank / container confirmed to contain chemical inside
  chemicalName?: string; // Name of chemical inside Tote Tank or chemical container
  remainingChemicalAmount?: number; // Remaining chemical quantity in Tote Tank
  remainingChemicalUnit?: 'liters' | 'gals' | 'percentage'; // Unit of remaining chemical (Liters, Gallons, Percentage)
  serialNumber?: string;
  dimensions: string; // e.g. "120 x 80 x 145 cm"
  weight: string; // e.g. "350 kg"
  hsCode: string; // Harmonized System Code e.g. "8471.30.00"
  importCustomsNumber: string; // Import Customs Number (e.g. A010-0-6911-17009)
  exportCustomsNumber: string; // Export Customs Number
  customsDeclarationNumber?: string; // Formal Thai Customs Declaration No. (กศก.99/1)
  shipmentOwner?: string; // Owner / Client name for this shipment declaration
  invoiceNumber?: string; // Commercial invoice / B/L ref
  customsReleasePlace?: string; // Release location / Free zone code (e.g., 6613 Ranong)
  portOfImport?: string; // Port of Import (e.g., 6601 Ranong Port)
  vesselName?: string; // Vessel name & Voy (e.g. GREATSHIP MANISHA)
  originCountry?: string; // Country of origin (MY, CN, US, etc.)
  customsDutyRate?: string; // Duty rate (5%, 10%, 20%, etc.)
  cifPriceThb?: number; // Value in THB
  cifPriceUsd?: number; // Value in USD
  customsPdfUrl?: string; // Attached PDF of Customs Clearance (กศก.99/1)
  customsPdfDocId?: string; // Firestore customs_documents doc ID holding persisted PDF evidence
  customsPdfFileName?: string; // Original uploaded Customs Clearance PDF filename
  customsRefCode?: string; // Customs Reference / Control Code (e.g., DOOK100004233)
  importDate?: string; // Official import date from กศก.99/1
  partNumber?: string; // Manufacturer Part Number from manifest
  lineNo?: number; // Line item number on Customs Declaration
  receivingManifestNo?: string; // Warehouse Receiving Manifest No. generated on import
  receivedAt?: string; // Timestamp when received into warehouse manifest
  exportDestination?: string; // Destination country/port for Move out to Export (e.g. MYANMAR MM, MALAYSIA MY)
  exportDeclarationNumber?: string; // Export clearance document number
  exportDate?: string; // Date moved out to export
  isExported?: boolean; // Export flag
  // Free Zone 12-Month Drawback Privilege Tracking (Tax-Paid Import -> Export -> Back-load Return to Thailand without paying tax again)
  drawbackStage?: 'tax_paid_privilege' | 'exported_on_privilege' | 'returned_to_thailand' | 'expired';
  drawbackTaxPaidImportNo?: string; // Import Customs Clearance No. where import tax was paid
  drawbackTaxPaidDate?: string; // Date import tax was paid / 12-month privilege started (YYYY-MM-DD)
  drawbackPrivilegeExpiryDate?: string; // 12-month privilege expiry date (YYYY-MM-DD)
  drawbackTaxAmountThb?: number; // Tax/duty paid amount in THB
  drawbackExportNo?: string; // Export Customs Clearance No. utilizing the 12-month drawback privilege
  drawbackExportDate?: string; // Date exported under drawback privilege
  drawbackReturnImportNo?: string; // Back-load / Return Import Customs Clearance No. to Thailand (tax-exempt)
  drawbackReturnDate?: string; // Date returned / back-loaded to Thailand
  drawbackNotes?: string; // Remarks / customs drawback privilege notes
  photoUrl?: string; // Primary photo of item
  photoUrls?: string[]; // Up to 4 photos of item
  areaRemark: string; // Area remark (Storage zone, bay, rack, or site note)
  latitude?: number; // GPS Latitude
  longitude?: number; // GPS Longitude
  status: 'available' | 'in-use' | 'maintenance' | 'retired' | 'in-transit' | 'customs-hold' | 'exported' | 'drawback';
  quantity?: number;
  unit?: string;
  description?: string;
  lastInspectionDate?: string;
  nextInspectionDate?: string;
  lastScannedAt?: string;
  scannedBy?: string;
  scannedByName?: string;
  lastScannedLocation?: { lat: number; lng: number };
  // Worker Physical Check & Cargoes Receiving Checklist
  physicalCheckAssignedTo?: string; // UID of worker assigned to perform physical check
  physicalCheckAssignedName?: string; // Confirmed worker name assigned (restricts worker view & edit)
  physicalCheckAssignedAt?: string; // Timestamp when worker was assigned
  physicalCheckAssignedBy?: string; // Supervisor name/UID who confirmed assignment
  physicalCheckTaskId?: string; // Project Planner Task ID authorizing assigned worker to view & edit
  physicalCheckedAt?: string;
  physicalCheckedBy?: string;
  physicalCheckedByName?: string;
  warehouseLocation?: string; // e.g. Warehouse 1, Yard B, MM Logistics Free Zone Ranong
  warehouseId?: string; // Firestore warehouseMaps doc ID
  warehouseZoneId?: string; // Drawn rack/row/shelf/bay ID inside the warehouse map
  rackCode?: string; // Assigned rack/bay code or label (e.g., R-A1, Rack A)
  rowCode?: string; // Assigned row inside rack/area (e.g., Row 1)
  shelfLevel?: string; // Assigned shelf level (e.g., Level 1, Ground)
  binCode?: string; // Optional bin/slot identifier (e.g., B-04)
  cargoCondition?: 'no-damage' | 'minor-scratches' | 'damaged';
  cargoChecklist?: {
    isMarkingCorrect: boolean; // Item list number & serial number match
    isPackagingIntact: boolean; // Packaging/casing/seals intact
    isNoPhysicalDamage: boolean; // Checked: received correct with no structural damage, dents or leakage
    isDimensionsVerified: boolean; // Measured physical dimension verified
    isWeightVerified: boolean; // Measured physical weight verified
    remarks?: string;
  };
  createdAt: string;
}

export type WarehouseZoneType =
  | 'rack'
  | 'row'
  | 'shelf'
  | 'yard'
  | 'chemical_bay'
  | 'staging'
  | 'aisle';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface WarehouseStorageZone {
  id: string;
  label: string; // e.g., "Rack A1", "Row B", "Chemical Bay 1"
  code: string; // e.g., "R-A1", "ROW-B", "BAY-01"
  zoneType: WarehouseZoneType;
  x: number; // Normalized SVG X (0..canvasWidth)
  y: number; // Normalized SVG Y (0..canvasHeight)
  width: number;
  height: number;
  rowsCount?: number;
  levelsCount?: number;
  color: string;
  addressNote?: string;
  shapeType?: 'box' | 'fence';
  geoPolygon?: GeoPoint[]; // Real-world lat/lng polygon/box inside warehouse on Google Maps
}

export interface WarehouseMap {
  id: string;
  name: string;
  code: string;
  address: string;
  siteLocation?: string;
  latitude?: number;
  longitude?: number;
  widthMeters: number;
  heightMeters: number;
  canvasWidth: number;
  canvasHeight: number;
  notes?: string;
  color?: string;
  shapeType?: 'fence' | 'box';
  areaSqMeters?: number;
  geoPolygon?: GeoPoint[]; // Real-world lat/lng fence or box drawn on Google Maps
  zones: WarehouseStorageZone[];
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CustomsDocumentRecord {
  id: string;
  declarationNo: string;
  refCode?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  chunkCount: number;
  base64Data?: string;
  staticUrl?: string;
  invoiceNumber?: string;
  importerName?: string;
  vesselName?: string;
  portOfImport?: string;
  customsReleasePlace?: string;
  receivingManifestNo?: string;
  uploadedBy: string;
  uploadedByName: string;
  createdAt: string;
  updatedAt?: string;
}
