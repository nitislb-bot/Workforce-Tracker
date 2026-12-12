import React, { useState, useEffect, useRef } from 'react';
import CertificateManager from './components/CertificateManager';
import CertificateMonitor from './components/CertificateMonitor';
import { useAuth, AppUser, UserRole } from './AuthContext';
import { useToast } from './ToastContext';
import { db, handleFirestoreError, OperationType, firebaseConfig, formatErrorMessage, saveLocalCache, loadLocalCache } from './firebase';
import { collection, query, where, onSnapshot, addDoc, setDoc, doc, updateDoc, orderBy, limit, getDocs, deleteDoc } from 'firebase/firestore';
import { initializeApp, getApp, getApps } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut as authSignOut } from 'firebase/auth';
import { format, differenceInMinutes, subDays, startOfDay } from 'date-fns';
import { motion, useDragControls, AnimatePresence } from 'motion/react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Polygon, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import { toPng } from 'html-to-image';
import Markdown from 'react-markdown';
import { WorkerPerformanceChart, ProjectMomentumChart } from './components/ReportCharts';
import { useNavigate } from 'react-router-dom';
import { 
  ClipboardList, Calendar, Users, Wrench, Globe, BarChart2, Camera,
  UserCog, MessageSquare, Truck, Map as MapIcon, FileText, 
  Shield, Book, LogOut, Search, ChevronLeft, ChevronRight, 
  Mic, Plus, Share2, Bell, Filter, ExternalLink, Clock, Navigation,
  TrendingUp, CheckCircle2, AlertCircle, Activity, Briefcase,
  Minimize2, Maximize2, X, PanelLeftClose, PanelLeftOpen, UserPlus, Check, User,
  History, Footprints, AlertTriangle, Trash2, Building2, Download, Play,
  Ticket, Cpu, Zap, Loader2, Settings, ShieldCheck, CheckSquare,
  ShieldAlert, FileCheck, HardHat, Layers, Package, QrCode, Box, Scale,
  RotateCcw, Sparkles, Send
} from 'lucide-react';
import PannableZoomable from './components/PannableZoomable';
import { HarcChecklistExamModal } from './components/HarcChecklistExamModal';
import { InventoryManager } from './components/InventoryManager';
import { InventoryAsset } from './types/inventory';

// Fix for default marker icons in Leaflet with Webpack/Vite
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

interface WorkZone {
  id: string;
  name: string;
  description?: string;
  points: [number, number][];
}

interface ZoneAlert {
  id: string;
  workerName: string;
  zoneName: string;
  zoneDescription?: string;
  type: 'enter' | 'exit';
  time: Date;
}

interface Project {
  name: string;
  status: 'In Progress' | 'On Hold' | 'Completed';
  progress: number;
  description: string;
}

interface LocationHistoryEntry {
  id: string;
  lat: number;
  lng: number;
  timestamp: string;
}

interface Feedback {
  id: string;
  userId: string;
  userName: string;
  type: 'safety' | 'equipment' | 'process' | 'other';
  description: string;
  status: 'pending' | 'reviewed' | 'resolved';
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

function pointInPolygon(point: [number, number], vs: [number, number][]) {
  const x = point[0], y = point[1];
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i][0], yi = vs[i][1];
    const xj = vs[j][0], yj = vs[j][1];
    const intersect = ((yi > y) !== (yj > y))
        && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

interface Asset extends Partial<InventoryAsset> {
  id: string;
  name: string;
  type: string;
  serialNumber?: string;
  status: InventoryAsset['status'];
  description?: string;
  lastInspectionDate?: string;
  nextInspectionDate?: string;
  createdAt: string;
}

interface Task {
  id: string;
  title: string;
  description?: string;
  assignedTo: string;
  assignedBy: string;
  assignedByName?: string;
  assignedByRole?: string;
  date: string;
  startTime?: string;
  endTime?: string;
  endDate?: string;
  status: 'pending' | 'in-progress' | 'completed' | 'verified' | 'rejected';
  priority: 'Low' | 'Medium' | 'High';
  company?: string;
  createdAt: string;
  startLocation?: { lat: number; lng: number };
  acceptanceLocation?: { lat: number; lng: number };
  isSoloTask?: boolean;
  isOutsourced?: boolean;
  assetIds?: string[];
  lifesavingRulesChecked?: boolean;
  methodVerified?: boolean;
  checkedRules?: string[];
  ruleComments?: { [key: string]: string };
  steps?: { 
    name: string, 
    activity?: string,
    description: string, 
    status: 'pending' | 'in-progress' | 'completed', 
    forecastEndTime?: string,
    forecastDate?: string,
    situationStatus?: 'Normal' | 'HSE Issue' | 'Quality Issue' | 'Delayed',
    situationNote?: string,
    referenceImage?: string,
    hazard?: string,
    consequence?: string,
    prevention?: string,
    mitigation?: string,
    requiredEquipment?: string,
    safetyVerification?: string,
    workerSummary?: string,
    isVerified?: boolean,
    verifiedAt?: string,
    verifiedBy?: string,
    situations?: {
      status: 'HSE Issue' | 'Quality Issue' | 'Delayed';
      note: string;
      createdAt: string;
    }[]
  }[];
  excelChecklist?: string[];
  excelSummary?: string;
  preliminaryRiskSummary?: string;
  checkedEquipment?: string[];
  requiredEquipmentDevices?: string[];
  workerSafetyVerification?: {
    verifiedItems: string[];
    verifiedAt: string;
    verifiedBy: string;
    isFullyVerified: boolean;
    notes?: string;
  };
  completionNote?: string;
  completedAt?: string;
  taskImage?: string;
}

const LIFESAVING_RULES = [
  { 
    id: "Bypassing Safety Controls", 
    label: "Bypassing Safety Controls", 
    detail: "All safety-critical equipment and controls are verified active. No bypasses allowed without formal risk assessment and supervisor approval." 
  },
  { 
    id: "Confined Space", 
    label: "Confined Space", 
    detail: "Atmospheric testing completed. Entry permit issued. Continuous monitoring and standby person in place." 
  },
  { 
    id: "Driving", 
    label: "Driving", 
    detail: "Vehicle inspection completed. Seatbelts mandatory. No mobile phone use. Journey management plan followed." 
  },
  { 
    id: "Energy Isolation", 
    label: "Energy Isolation", 
    detail: "LOTO (Lock Out Tag Out) applied. Zero energy state verified. Isolation points confirmed by second person." 
  },
  { 
    id: "Hot Work", 
    label: "Hot Work", 
    detail: "Area cleared of flammables. Fire watch assigned. Fire extinguishing equipment ready and tested." 
  },
  { 
    id: "Line of Fire", 
    label: "Line of Fire", 
    detail: "Exclusion zones established. Personnel positioned away from moving parts, suspended loads, and pressure release points." 
  },
  { 
    id: "Safe Mechanical Lifting", 
    label: "Safe Mechanical Lifting", 
    detail: "Lifting plan approved. Equipment capacity verified. Rigging inspected. Area cordoned off." 
  },
  { 
    id: "Work Authorization", 
    label: "Work Authorization", 
    detail: "Valid Permit to Work (PTW) obtained. Toolbox talk completed. All team members understand their roles and risks." 
  },
  { 
    id: "Working at Height", 
    label: "Working at Height", 
    detail: "Fall protection equipment inspected and worn. Anchor points verified. Scaffolding/ladders secured." 
  }
];

const SIDEBAR_ITEMS = [
  { icon: MapIcon, label: 'Project Planner & Assignment', sub: 'Plan, schedule, and track projects' },
  { icon: Package, label: 'Inventory & Customs Registry', sub: 'Items, dimensions, weight, HS Code & GPS' },
  { icon: Building2, label: 'Company Dashboards', sub: 'View company specific tasks' },
  { icon: BarChart2, label: 'Reports', sub: 'View analytics and metrics' },
  { icon: UserCog, label: 'User Management', sub: 'Manage admin accounts' },
  { icon: Shield, label: 'QHSE Feedback', sub: 'Quality & safety reports' },
  { icon: FileText, label: 'Certificate Monitor', sub: 'Track and manage worker certifications' },
  { icon: Settings, label: 'Settings', sub: 'System configuration and logs' },
];

const parseTaskTime = (timeStr?: string, dateStr?: string) => {
  if (!timeStr) return new Date();
  if (timeStr.includes('T')) {
    const d = new Date(timeStr);
    return isNaN(d.getTime()) ? new Date() : d;
  }
  const fallBackDate = dateStr || new Date().toISOString().split('T')[0];
  const tStr = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const combined = `${fallBackDate}T${tStr}`;
  const d = new Date(combined);
  return isNaN(d.getTime()) ? new Date() : d;
};

const getTaskStyle = (startTime?: string, endTime?: string) => {
  const start = startTime || '09:00';
  const end = endTime || '11:00';
  const [sH, sM] = start.split(':').map(Number);
  const [eH, eM] = end.split(':').map(Number);
  
  const startMinutes = sH * 60 + sM;
  const endMinutes = eH * 60 + eM;
  const totalMinutes = 24 * 60;

  const left = (startMinutes / totalMinutes) * 100;
  const width = ((endMinutes - startMinutes) / totalMinutes) * 100;

  return { left: `${left}%`, width: `${width}%` };
};

function MapDrawingTool({ isDrawing, onAddPoint }: { isDrawing: boolean, onAddPoint: (p: [number, number]) => void }) {
  useMapEvents({
    click(e) {
      if (isDrawing) {
        onAddPoint([e.latlng.lat, e.latlng.lng]);
      }
    }
  });
  return null;
}

function LocateControl() {
  const map = useMapEvents({
    locationfound(e) {
      map.flyTo(e.latlng, map.getZoom());
    },
  });

  return (
    <div className="leaflet-top leaflet-right mt-16 mr-2">
      <div className="leaflet-control leaflet-bar">
        <a
          href="#"
          className="flex items-center justify-center w-[34px] h-[34px] bg-white hover:bg-gray-100 text-slate-700"
          title="Locate Me"
          onClick={(e) => {
            e.preventDefault();
            map.locate();
          }}
        >
          <Navigation className="w-4 h-4" />
        </a>
      </div>
    </div>
  );
}

function MapResizer({ isFullscreen, isMinimized }: { isFullscreen: boolean, isMinimized: boolean }) {
  const map = useMap();
  useEffect(() => {
    // Invalidate size after a short delay to allow CSS transitions to complete
    const timeout = setTimeout(() => {
      map.invalidateSize();
    }, 300);
    return () => clearTimeout(timeout);
  }, [isFullscreen, isMinimized, map]);
  return null;
}

// Helper component to update map center when location changes
function MapUpdater({ workers, isFullscreen, isMinimized }: { workers: AppUser[], isFullscreen: boolean, isMinimized: boolean }) {
  const map = useMap();
  const hasCentered = React.useRef(false);

  useEffect(() => {
    if (workers.length > 0 && !hasCentered.current) {
      const activeWorkers = workers.filter(w => w.location);
      if (activeWorkers.length > 0) {
        const firstWorker = activeWorkers[0];
        map.setView([firstWorker.location!.lat, firstWorker.location!.lng], 13);
        hasCentered.current = true;
      }
    }
  }, [workers, map]);

  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 400);
    return () => clearTimeout(timer);
  }, [isFullscreen, isMinimized, map]);

  return null;
}

const safeFormat = (date: any, fmt: string) => {
  if (!date) return 'N/A';
  const d = new Date(date);
  if (isNaN(d.getTime())) return 'N/A';
  try {
    return format(d, fmt);
  } catch (e) {
    console.error("Format error:", formatErrorMessage(e));
    return 'N/A';
  }
};

const timeSlots = Array.from({ length: 24 * 2 }, (_, i) => {
  const hours = Math.floor(i / 2).toString().padStart(2, '0');
  const minutes = i % 2 === 0 ? '00' : '30';
  return `${hours}:${minutes}`;
});

export default function SupervisorDashboard() {
  const navigate = useNavigate();
  const { appUser, logout } = useAuth();
  const { showToast } = useToast();
  const [workers, setWorkers] = useState<AppUser[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [weeklyTasks, setWeeklyTasks] = useState<Task[]>([]);
  const [weeklyFeedback, setWeeklyFeedback] = useState<Feedback[]>([]);
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [view, setView] = useState<'front' | 'dashboard'>('front');
  const [activeTab, setActiveTab] = useState('Project Planner & Assignment');
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSoloModalOpen, setIsSoloModalOpen] = useState(false);
  const [isMapMinimized, setIsMapMinimized] = useState(false);
  const [isMapClosed, setIsMapClosed] = useState(false);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [workZones, setWorkZones] = useState<WorkZone[]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentPolygon, setCurrentPolygon] = useState<[number, number][]>([]);
  const [zoneAlerts, setZoneAlerts] = useState<ZoneAlert[]>([]);
  const [workerPaths, setWorkerPaths] = useState<Record<string, [number, number][]>>({});
  const [notifications, setNotifications] = useState<{ id: string; message: string; type: 'info' | 'warning' | 'error' }[]>([]);
  const workerZoneStatus = React.useRef<Record<string, Record<string, boolean>>>({});
  const prevWorkerStatuses = React.useRef<Record<string, string>>({});
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [selectedUserForRole, setSelectedUserForRole] = useState<AppUser | null>(null);
  const [newRole, setNewRole] = useState<UserRole>('worker');
  const [newPosition, setNewPosition] = useState<string>('');
  const [newCanViewCertificates, setNewCanViewCertificates] = useState<boolean>(false);
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('worker');
  const [newUserPosition, setNewUserPosition] = useState('');
  const [newUserCompany, setNewUserCompany] = useState('');
  const [isCreatingUser, setIsCreatingUser] = useState(false);

  const COMPANIES = ['KCE', 'SDX', 'Excellence', 'TXP', 'SBS'];

  const PROJECTS: Project[] = COMPANIES.map(name => ({
    name,
    status: 'In Progress',
    progress: Math.floor(Math.random() * 40) + 60,
    description: `Core operations and logistics for ${name} field activities.`
  }));
  const [selectedCompanyDashboard, setSelectedCompanyDashboard] = useState<string>('KCE');
  
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [newAssetName, setNewAssetName] = useState('');
  const [newAssetType, setNewAssetType] = useState('');
  const [newAssetSerial, setNewAssetSerial] = useState('');
  const [newAssetDesc, setNewAssetDesc] = useState('');
  
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskWorker, setNewTaskWorker] = useState('');
  const [newTaskStartTime, setNewTaskStartTime] = useState('09:00');
  const [newTaskEndTime, setNewTaskEndTime] = useState('11:00');
  const [newTaskIsOutsourced, setNewTaskIsOutsourced] = useState(false);
  const [newTaskAssetIds, setNewTaskAssetIds] = useState<string[]>([]);
  const [taskAssetSearch, setTaskAssetSearch] = useState('');
  const [taskCustomsFilter, setTaskCustomsFilter] = useState('ALL');
  const [newTaskImage, setNewTaskImage] = useState<string | null>(null);

  const normalizeCustomsText = (val?: string) => (val || '').toLowerCase().replace(/[\s-]+/g, '');

  const importCustomsEntries = React.useMemo(() => {
    const map = new Map<string, { number: string; count: number; totalQty: number; owner: string; assetIds: string[] }>();
    assets.forEach((asset) => {
      const entryNumber = (asset.customsDeclarationNumber || asset.importCustomsNumber || '').trim();
      if (!entryNumber) return;
      const existing = map.get(entryNumber);
      const qty = typeof asset.quantity === 'number' && !Number.isNaN(asset.quantity) ? asset.quantity : 1;
      const owner = (asset.shipmentOwner || '').trim();
      if (existing) {
        existing.count += 1;
        existing.totalQty += qty;
        existing.assetIds.push(asset.id);
        if (!existing.owner && owner) existing.owner = owner;
      } else {
        map.set(entryNumber, { number: entryNumber, count: 1, totalQty: qty, owner, assetIds: [asset.id] });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.number.localeCompare(b.number));
  }, [assets]);

  const filteredCustomsEntries = React.useMemo(() => {
    const qRaw = taskAssetSearch.trim().toLowerCase();
    const qNorm = normalizeCustomsText(taskAssetSearch);
    if (!qRaw) return [];
    return importCustomsEntries.filter((entry) => {
      if (entry.number.toLowerCase().includes(qRaw) || entry.owner.toLowerCase().includes(qRaw)) {
        return true;
      }
      if (qNorm && normalizeCustomsText(entry.number).includes(qNorm)) {
        return true;
      }
      return false;
    });
  }, [importCustomsEntries, taskAssetSearch]);

  const filteredTaskAssets = React.useMemo(() => {
    const qRaw = taskAssetSearch.trim().toLowerCase();
    const qNorm = normalizeCustomsText(taskAssetSearch);
    const filterNorm = normalizeCustomsText(taskCustomsFilter);

    return assets.filter((asset) => {
      if (taskCustomsFilter !== 'ALL') {
        const decNorm = normalizeCustomsText(asset.customsDeclarationNumber);
        const impNorm = normalizeCustomsText(asset.importCustomsNumber);
        const rawEntry = (asset.customsDeclarationNumber || asset.importCustomsNumber || '').trim();
        if (rawEntry !== taskCustomsFilter && decNorm !== filterNorm && impNorm !== filterNorm) {
          return false;
        }
      }

      if (!qRaw) return true;

      const haystack = [
        asset.importCustomsNumber,
        asset.customsDeclarationNumber,
        asset.itemNumber,
        asset.name,
        asset.type,
        asset.serialNumber,
        asset.hsCode,
        asset.shipmentOwner,
        asset.invoiceNumber,
        asset.areaRemark,
        asset.warehouseLocation,
        asset.physicalCheckAssignedName,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      if (haystack.includes(qRaw)) return true;

      if (qNorm.length > 0) {
        const normCustoms =
          normalizeCustomsText(asset.importCustomsNumber) +
          ' ' +
          normalizeCustomsText(asset.customsDeclarationNumber) +
          ' ' +
          normalizeCustomsText(asset.itemNumber) +
          ' ' +
          normalizeCustomsText(asset.serialNumber);
        if (normCustoms.includes(qNorm)) return true;
      }

      return false;
    });
  }, [assets, taskAssetSearch, taskCustomsFilter]);

  const [projectSubTab, setProjectSubTab] = useState<'tracking' | 'roster' | 'tasks' | 'gantt'>('tracking');
  const [ganttZoom, setGanttZoom] = useState(1);
  const [isGanttFitActive, setIsGanttFitActive] = useState(true);
  const [ganttOffset, setGanttOffset] = useState(0);
  const [ganttSelectedDate, setGanttSelectedDate] = useState(new Date());

  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [selectedTaskIdForKPI, setSelectedTaskIdForKPI] = useState<string>('');
  const [isAnalyzingTask, setIsAnalyzingTask] = useState(false);
  const [taskAnalysisResult, setTaskAnalysisResult] = useState<string | null>(null);
  const [kpiFile, setKpiFile] = useState<{name: string, data: string} | null>(null);
  const [selectedWorkerForHistory, setSelectedWorkerForHistory] = useState<AppUser | null>(null);
  const [locationHistory, setLocationHistory] = useState<LocationHistoryEntry[]>([]);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [selectedUserForCerts, setSelectedUserForCerts] = useState<AppUser | null>(null);
  const [isCertsModalOpen, setIsCertsModalOpen] = useState(false);

  const [selectedTaskForView, setSelectedTaskForView] = useState<Task | null>(null);
  const [newTaskStatus, setNewTaskStatus] = useState<Task['status']>('pending');
  const [systemLogs, setSystemLogs] = useState<{id: string, message: string, task?: string, user: string, timestamp: string, type: 'info' | 'warning' | 'error' | 'success'}[]>([]);
  const [isClearingLogs, setIsClearingLogs] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [isTaskViewModalOpen, setIsTaskViewModalOpen] = useState(false);

  const [isTaskHistoryModalOpen, setIsTaskHistoryModalOpen] = useState(false);
  const [selectedWorkerForTaskHistory, setSelectedWorkerForTaskHistory] = useState<AppUser | null>(null);
  const [taskHistory, setTaskHistory] = useState<Task[]>([]);
  const handleGatherTaskKPI = async () => {
    if (!selectedTaskIdForKPI) {
      showToast('Please select a task first', 'error');
      return;
    }
    
    const task = tasks.find(t => t.id === selectedTaskIdForKPI);
    if (!task) return;

    setIsAnalyzingTask(true);
    setTaskAnalysisResult(null);
    
    try {
      const relatedFeedback = feedback.filter(f => f.taskId === task.id);
      const assignedWorker = workers.find(w => w.uid === task.assignedTo);
      
      const response = await fetch("/api/analyze-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          project: {
            id: task.id,
            title: task.title,
            status: task.status,
            priority: task.priority,
            assignedTo: assignedWorker?.name || task.assignedTo || 'Unassigned',
            company: task.company,
            date: task.date,
            startTime: task.startTime,
            endTime: task.endTime,
            completedAt: task.completedAt,
            completionNote: task.completionNote,
            description: task.description || 'N/A',
            steps: task.steps || [],
            checklist: task.excelChecklist || [],
            excelSummary: task.excelSummary || '',
            checkedEquipment: task.checkedEquipment || [],
            workerSafetyVerification: task.workerSafetyVerification || null
          }, 
          feedback: relatedFeedback,
          isTaskSpecific: true,
          supplementaryInfo: kpiFile ? { name: kpiFile.name, data: kpiFile.data } : null
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to analyze task");
      }
      const data = await response.json();
      setTaskAnalysisResult(data.analysis);
      showToast('Task intelligence gathered', 'success');
    } catch (error: any) {
      console.error("Task KPI gather error:", formatErrorMessage(error));
      showToast(error.message || 'Failed to gather KPI', 'error');
    } finally {
      setIsAnalyzingTask(false);
    }
  };

  const handleAnalyzeProject = async (project: Project) => {
    setIsAnalyzingProject(true);
    try {
      // Filter feedback related to this project (matching company and optionally status)
      const relatedFeedback = feedback.filter(f => {
        // Find tasks for this project
        const projectTasks = tasks.filter(t => t.company === project.name);
        return projectTasks.some(t => t.id === f.taskId);
      });

      const response = await fetch("/api/analyze-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          project: {
            title: project.name,
            status: project.status,
            progress: project.progress,
            description: project.description,
            steps: tasks.filter(t => t.company === project.name).map(t => ({ title: t.title, status: t.status, steps: t.steps }))
          }, 
          feedback: relatedFeedback 
        }),
      });

      const data = await response.json();
      if (data.analysis) {
        setProjectAnalysis(data.analysis);
      } else if (data.error) {
        showToast(data.error, 'error');
      }
    } catch (error) {
      console.error("Analysis Error:", formatErrorMessage(error));
      showToast("Failed to connect to AI service", 'error');
    } finally {
      setIsAnalyzingProject(false);
    }
  };

  const [isTaskHistoryLoading, setIsTaskHistoryLoading] = useState(false);

  const [projectAnalysis, setProjectAnalysis] = useState<string | null>(null);
  const [isAnalyzingProject, setIsAnalyzingProject] = useState(false);

  const isAdmin = appUser?.role === 'admin';
  const isSupervisor = appUser?.role === 'supervisor';
  const isHSEOfficer = appUser?.role === 'hse-officer';
  const isSupplierAdmin = appUser?.role === 'supplier-admin';

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setIsSidebarCollapsed(true);
      }
    };
    window.addEventListener('resize', handleResize);
    handleResize(); // Initial check
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const canManageTasks = isAdmin || isSupervisor || isHSEOfficer || isSupplierAdmin;
  const filteredSidebarItems = SIDEBAR_ITEMS.filter(item => {
    if (item.label === 'User Management') return isAdmin || isSupervisor;
    if (item.label === 'Reports' && isSupplierAdmin) return false;
    return true;
  });
  const [newTaskEndDate, setNewTaskEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [newTaskDate, setNewTaskDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [newTaskPriority, setNewTaskPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');

  const [filterWorker, setFilterWorker] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'date' | 'priority'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [taskToComplete, setTaskToComplete] = useState<string | null>(null);

  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzingTaskId, setAnalyzingTaskId] = useState<string | null>(null);

  const harcFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessingExcel, setIsProcessingExcel] = useState(false);
  const [isSummarizingSteps, setIsSummarizingSteps] = useState(false);
  const [summarizingStepIdx, setSummarizingStepIdx] = useState<number | null>(null);
  const [isClarifyingViewSteps, setIsClarifyingViewSteps] = useState(false);
  const [uploadedHarcFileName, setUploadedHarcFileName] = useState('');
  const [harcPreliminaryRiskSummary, setHarcPreliminaryRiskSummary] = useState('');
  const [hasHarcAnalysisDraft, setHasHarcAnalysisDraft] = useState(false);
  const [isHarcAssignedToWorker, setIsHarcAssignedToWorker] = useState(false);
  const [excelSummary, setExcelSummary] = useState('');
  const [sbsTransportConfirmed, setSbsTransportConfirmed] = useState(false);
  const [excelChecklist, setExcelChecklist] = useState<string[]>([]);
  const [taskSteps, setTaskSteps] = useState<{
    name: string, 
    activity?: string,
    description: string, 
    status: 'pending' | 'in-progress' | 'completed', 
    forecastEndTime?: string,
    forecastDate?: string,
    situationStatus?: 'Normal' | 'HSE Issue' | 'Quality Issue' | 'Delayed',
    situationNote?: string,
    referenceImage?: string,
    hazard?: string,
    consequence?: string,
    prevention?: string,
    mitigation?: string,
    requiredEquipment?: string,
    safetyVerification?: string,
    workerSummary?: string,
    isVerified?: boolean,
    verifiedAt?: string,
    verifiedBy?: string,
    situations?: {
      status: 'HSE Issue' | 'Quality Issue' | 'Delayed';
      note: string;
      createdAt: string;
    }[]
  }[]>([]);
  const [checkedEquipment, setCheckedEquipment] = useState<string[]>([]);
  const [requiredEquipmentDevices, setRequiredEquipmentDevices] = useState<string[]>([]);
  const [isHarcExamModalOpen, setIsHarcExamModalOpen] = useState(false);
  const [harcExamActiveTab, setHarcExamActiveTab] = useState<'matrix' | 'equipment' | 'checklist' | 'evaluation'>('matrix');

  const handleClearHarcData = () => {
    setUploadedHarcFileName('');
    setExcelSummary('');
    setHarcPreliminaryRiskSummary('');
    setExcelChecklist([]);
    setCheckedEquipment([]);
    setRequiredEquipmentDevices([]);
    setTaskSteps([]);
    setHasHarcAnalysisDraft(false);
    setIsHarcAssignedToWorker(false);
    if (harcFileInputRef.current) {
      harcFileInputRef.current.value = '';
    }
    showToast('ล้างข้อมูลไฟล์ เอกสารวิเคราะห์ AI และรายการอุปกรณ์เรียบร้อยแล้ว', 'info');
  };

  const handleSummarizeHarcSteps = async (targetIdx?: number) => {
    if (taskSteps.length === 0) {
      showToast('No HARC activity process steps to summarize.', 'error');
      return;
    }
    const targetSteps = typeof targetIdx === 'number'
      ? [taskSteps[targetIdx]].filter(Boolean)
      : taskSteps;
    if (targetSteps.length === 0) return;

    if (typeof targetIdx === 'number') {
      setSummarizingStepIdx(targetIdx);
    } else {
      setIsSummarizingSteps(true);
    }

    try {
      const response = await fetch('/api/summarize-harc-steps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taskTitle: newTaskTitle,
          taskDescription: newTaskDesc,
          steps: targetSteps
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || 'Failed to summarize HARC steps with AI');
      }

      const summaries: Array<{ stepIndex: number; workerSummary: string }> = Array.isArray(data?.summaries) ? data.summaries : [];
      if (summaries.length === 0) {
        throw new Error('AI did not return any step summaries');
      }

      setTaskSteps(prev => {
        const next = [...prev];
        if (typeof targetIdx === 'number') {
          const item = summaries[0];
          if (item?.workerSummary && next[targetIdx]) {
            next[targetIdx] = { ...next[targetIdx], workerSummary: item.workerSummary };
          }
        } else {
          summaries.forEach(item => {
            if (typeof item.stepIndex === 'number' && next[item.stepIndex] && item.workerSummary) {
              next[item.stepIndex] = { ...next[item.stepIndex], workerSummary: item.workerSummary };
            }
          });
        }
        return next;
      });

      showToast(
        typeof targetIdx === 'number'
          ? `AI summarized Step ${targetIdx + 1} for worker follow-up`
          : `AI summarized all ${summaries.length} HARC step(s) for easy worker follow-up`,
        'success'
      );
    } catch (err) {
      showToast(formatErrorMessage(err), 'error');
    } finally {
      setIsSummarizingSteps(false);
      setSummarizingStepIdx(null);
    }
  };

  const handleAssignHarcToWorker = () => {
    if (isHarcAssignedToWorker) {
      setIsHarcAssignedToWorker(false);
      showToast('ซ่อนข้อมูล HARC และยกเลิกการส่งชุดอุปกรณ์ไปยัง Worker ชั่วคราว', 'info');
      return;
    }

    if (requiredEquipmentDevices.length === 0) {
      const defaultPpe = [
        "Safety Helmet (EN 397 / ANSI Z89.1)",
        "High-Visibility Reflective Vest (Class 3)",
        "Safety Eyewear (ANSI Z87.1)",
        "Cut-Resistant Impact Hand Protection (Level 5)",
        "Steel-Toe Anti-Puncture Safety Boots"
      ];
      setRequiredEquipmentDevices([
        ...defaultPpe,
        "4-Gas Portable Multi-Gas Detector (O2/LEL/CO/H2S)",
        "LOTO Safety Padlocks & Danger Warning Tags",
        "Class ABC Dry Chemical Fire Extinguisher",
        "Barricade Warning Tape & Safety Cones"
      ]);
      if (checkedEquipment.length === 0) {
        setCheckedEquipment(defaultPpe);
      }
    }
    setIsHarcAssignedToWorker(true);
    showToast('เปิดหน้าต่างตรวจสอบและเตรียมส่งข้อมูลขั้นตอน อุปกรณ์ และความเสี่ยงให้ Responsible Worker', 'success');
  };

  const [now, setNow] = useState(new Date());
  const [heartbeatCountdown, setHeartbeatCountdown] = useState(10);
  const [heartbeatCount, setHeartbeatCount] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setHeartbeatCountdown(prev => {
        if (prev > 1) return prev - 1;
        setHeartbeatCount(c => c + 1);
        return 10;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const ACTIVITY_TEMPLATES = [
    {
      id: 'template_pre_shipping',
      name: 'Checklist ก่อนส่งของ (Before Shipping)',
      title: 'Checklist ก่อนส่งของ - FBO',
      description: 'Standard procedure before shipping goods to customers or FBO.',
      steps: [
        { name: '1. รับข้อมูลงานจาก FBO', description: 'Receive job information, labels, and SDS from FBO.', status: 'pending' },
        { name: '2. ตรวจสอบสินค้าก่อนส่ง', description: 'Check details, quantity, condition, and readiness. Take photos.', status: 'pending' },
        { name: '3. กรณีพบปัญหา', description: 'Contact FBO immediately and wait for confirmation before proceeding.', status: 'pending' }
      ]
    },
    {
      id: 'template_after_receiving',
      name: 'Checklist หลังรับของ (After Receiving)',
      title: 'Checklist หลังรับของ - FBO',
      description: 'Standard procedure after receiving goods at the warehouse.',
      steps: [
        { name: '1. รับข้อมูลงานจาก FBO', description: 'Receive job information, labels, and SDS from FBO.', status: 'pending' },
        { name: '2. ระหว่างการรับของ', description: 'Verify details, quantity, condition, and attach Labels/SDS. Take photos.', status: 'pending' },
        { name: '3. กรณีพบปัญหา', description: 'Contact FBO immediately and wait for confirmation before proceeding.', status: 'pending' },
        { name: '4. หลังรับของ', description: 'Take photos, upload to LINE album, store in designated area, and notify admin.', status: 'pending' }
      ]
    },
    {
      id: 'template_checking',
      name: 'Checklist ระหว่างการเช็คของ (Inbound/Checking)',
      title: 'Checklist ระหว่างการเช็คของ - FBO',
      description: 'Procedure during cargo checking and inspection at the base.',
      steps: [
        { name: '1. รับข้อมูลงานจาก FBO', description: 'Receive job information and cargo details from FBO.', status: 'pending' },
        { name: '2. ระหว่างการเช็คของ', description: 'Verify details, quantity, and condition. Upload photos to LINE and confirm with admin.', status: 'pending' },
        { name: '3. กรณีพบปัญหา', description: 'Contact FBO immediately and wait for confirmation before proceeding.', status: 'pending' }
      ]
    },
    {
      id: 'template_packing_fbo',
      name: 'Warehouse Packing (FBO Standard)',
      title: 'Warehouse Packing & SDS Verification (FBO)',
      description: 'Standard warehouse activity for packing items according to FBO requirements including SDS verification.',
      steps: [
        { name: '1. Receive FBO Data', description: 'Validate packing list, labels, and SDS availability from FBO.', status: 'pending' },
        { name: '2. Pre-Packing Inspection', description: 'Verify details, qty, condition. Photo before packing. Confirm with FBO.', status: 'pending' },
        { name: '3. Issue Resolution', description: 'Immediate contact with FBO for confirmation if any problems are encountered.', status: 'pending' },
        { name: '4. Post-Packing & Admin Report', description: 'Attach Label/SDS. Photo after packing. Upload to LINE. Notify Admin.', status: 'pending' }
      ]
    },
    {
      id: 'template_warehouse_receiving',
      name: 'Warehouse Receiving (Standard FBO)',
      title: 'Warehouse Receiving & Inbound Inspection (FBO)',
      description: 'Standard procedure for receiving goods from FBO including inspection and storage induction.',
      steps: [
        { name: '1. Receive FBO Data', description: 'Validate packing list, labels, and SDS availability from FBO.', status: 'pending' },
        { name: '2. Inbound Inspection', description: 'Verify details, qty, and condition. Check Label/SDS. Photo of items.', status: 'pending' },
        { name: '3. Issue Management', description: 'Contact FBO immediately for confirmation if any discrepancies or damage found.', status: 'pending' },
        { name: '4. Storage & Reporting', description: 'Upload photos to LINE. Store in designated area. Notify admin of completion.', status: 'pending' }
      ]
    },
    {
      id: 'template_stock_check',
      name: 'Monthly Inventory Check (Monthly)',
      title: 'Monthly Inventory & Stock Verification (FBO)',
      description: 'Regular verification of warehouse stock accuracy and physical condition.',
      steps: [
        { name: '1. Inventory Data Retrieval', description: 'Obtain current stock record and details from FBO/System.', status: 'pending' },
        { name: '2. Physical Verification', description: 'Verify details, qty, and condition in person. Photo and upload to LINE.', status: 'pending' },
        { name: '3. Discrepancy Reporting', description: 'Contact FBO/Admin immediately for confirmation if stock counts differ.', status: 'pending' },
        { name: '4. Admin Confirmation', description: 'Confirm final accuracy with Admin and submit report.', status: 'pending' }
      ]
    },
    {
      id: 'template_maintenance_base',
      name: 'Maintenance Base Servicing (Periodic)',
      title: 'Maintenance Base Equipment Servicing',
      description: 'Periodic maintenance of base equipment and machinery to ensure operational readiness.',
      steps: [
        { name: 'Equipment Assessment', description: 'Evaluate current performance metrics and identify maintenance needs.', status: 'pending' },
        { name: 'Part Replacement & Cleaning', description: 'Replace worn components and perform deep cleaning of machinery.', status: 'pending' },
        { name: 'Safety System Testing', description: 'Verify all emergency stops and safety sensors are functioning correctly.', status: 'pending' },
        { name: 'Performance Validation', description: 'Run test cycles and document servicing completion.', status: 'pending' }
      ]
    },
    {
      id: 'template_safety_inspection',
      name: 'Facility Safety & HSE Inspection',
      title: 'Monthly Comprehensive Safety Audit',
      description: 'Thorough inspection of all facility areas for HSE compliance and hazard prevention.',
      steps: [
        { name: 'Fire Safety Check', description: 'Inspect extinguishers, alarms, and emergency exit clarity.', status: 'pending' },
        { name: 'Storage Hazard Audit', description: 'Check for proper chemical storage and rack stability.', status: 'pending' },
        { name: 'PPE Compliance Review', description: 'Verify all personnel are utilizing correct protective equipment.', status: 'pending' },
        { name: 'Audit Report Submission', description: 'Document findings and assign corrective actions if needed.', status: 'pending' }
      ]
    }
  ];

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (appUser && appUser.role !== 'admin' && appUser.company) {
      setSelectedCompanyDashboard(appUser.company);
    }
  }, [appUser]);

  useEffect(() => {
    if (!appUser?.uid) return;

    const cachedUsers = loadLocalCache<AppUser[]>('sdx_cache_users');
    if (cachedUsers) {
      setAllUsers(cachedUsers);
      setWorkers(appUser.role === 'admin' ? cachedUsers : cachedUsers.filter(u => u.company === appUser.company));
    }
    const cachedAssets = loadLocalCache<Asset[]>('sdx_cache_assets');
    if (cachedAssets) setAssets(cachedAssets);
    const cachedTasks = loadLocalCache<Task[]>('sdx_cache_tasks');
    if (cachedTasks) {
      setTasks(appUser.role === 'admin' ? cachedTasks : cachedTasks.filter(t => t.company === appUser.company));
    }
    const cachedZones = loadLocalCache<WorkZone[]>('sdx_cache_workZones');
    if (cachedZones) setWorkZones(cachedZones);

    const qUsers = query(collection(db, 'users'));
    const unsubUsers = onSnapshot(qUsers, (snapshot) => {
      const users = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() } as AppUser));
      setAllUsers(users);
      setWorkers(appUser.role === 'admin' ? users : users.filter(u => u.company === appUser.company));
      saveLocalCache('sdx_cache_users', users);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'users'));

    const qAssets = query(collection(db, 'assets'));
    const unsubAssets = onSnapshot(qAssets, (snapshot) => {
      const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Asset));
      setAssets(list);
      saveLocalCache('sdx_cache_assets', list.map(({ photoUrl, ...rest }) => rest));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'assets'));

    const qTasks = query(collection(db, 'tasks'));
    const unsubTasks = onSnapshot(qTasks, (snapshot) => {
      const allTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Task));
      setTasks(appUser.role === 'admin' ? allTasks : allTasks.filter(t => t.company === appUser.company));
      saveLocalCache('sdx_cache_tasks', allTasks);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'tasks'));

    const qZones = query(collection(db, 'workZones'));
    const unsubZones = onSnapshot(qZones, (snapshot) => {
      const zones = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WorkZone));
      setWorkZones(zones);
      saveLocalCache('sdx_cache_workZones', zones);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'workZones'));

    const qFeedback = query(collection(db, 'feedback'), orderBy('createdAt', 'desc'));
    const unsubFeedback = onSnapshot(qFeedback, (snapshot) => {
      const allFeedback = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Feedback));
      setFeedback(appUser.role === 'admin' ? allFeedback : allFeedback.filter(f => f.company === appUser.company));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'feedback'));

    const qLogs = query(collection(db, 'system_logs'), orderBy('timestamp', 'desc'), limit(100));
    const unsubLogs = onSnapshot(qLogs, (snapshot) => {
      setSystemLogs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as any)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'system_logs'));

    return () => {
      unsubUsers();
      unsubAssets();
      unsubTasks();
      unsubZones();
      unsubFeedback();
      unsubLogs();
    };
  }, [appUser?.uid, appUser?.role, appUser?.company]);

  useEffect(() => {
    if (!appUser?.uid || (activeTab !== 'User Management' && activeTab !== 'Reports')) return;

    const sevenDaysAgo = format(subDays(new Date(), 7), 'yyyy-MM-dd');
    const qWeekly = query(
      collection(db, 'tasks'),
      where('date', '>=', sevenDaysAgo)
    );

    const unsubWeekly = onSnapshot(qWeekly, (snapshot) => {
      const allWeeklyTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Task));
      setWeeklyTasks(appUser.role === 'admin' ? allWeeklyTasks : allWeeklyTasks.filter(t => t.company === appUser.company));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'tasks'));

    const qWeeklyFeedback = query(
      collection(db, 'feedback'),
      where('createdAt', '>=', sevenDaysAgo)
    );

    const unsubWeeklyFeedback = onSnapshot(qWeeklyFeedback, (snapshot) => {
      const allWeeklyFeedback = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Feedback));
      setWeeklyFeedback(appUser.role === 'admin' ? allWeeklyFeedback : allWeeklyFeedback.filter(f => f.company === appUser.company));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'feedback'));

    return () => {
      unsubWeekly();
      unsubWeeklyFeedback();
    };
  }, [appUser?.uid, appUser?.role, appUser?.company, activeTab]);

  const fetchLocationHistory = async (workerId: string) => {
    setIsHistoryLoading(true);
    try {
      const q = query(
        collection(db, 'users', workerId, 'locationHistory'),
        orderBy('timestamp', 'desc'),
        limit(100)
      );
      const querySnapshot = await getDocs(q);
      const history = querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      } as LocationHistoryEntry));
      setLocationHistory(history);
    } catch (error) {
      console.error("Error fetching location history:", formatErrorMessage(error));
      handleFirestoreError(error, OperationType.LIST, `users/${workerId}/locationHistory`);
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const fetchTaskHistory = async (workerId: string) => {
    setIsTaskHistoryLoading(true);
    try {
      const q = query(
        collection(db, 'tasks'),
        where('assignedTo', '==', workerId)
      );
      const querySnapshot = await getDocs(q);
      let tasks = querySnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      } as Task));
      
      // Client-side sort by date descending
      tasks.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      
      setTaskHistory(tasks);
    } catch (error) {
      console.error("Error fetching task history:", formatErrorMessage(error));
      handleFirestoreError(error, OperationType.LIST, 'tasks');
    } finally {
      setIsTaskHistoryLoading(false);
    }
  };

  useEffect(() => {
    workers.forEach(worker => {
      if (worker.location) {
        const newPoint: [number, number] = [worker.location.lat, worker.location.lng];
        setWorkerPaths(prev => {
          const currentPath = prev[worker.uid] || [];
          const lastPoint = currentPath[currentPath.length - 1];
          
          // Only add if it's a new location (avoid duplicate points)
          if (!lastPoint || lastPoint[0] !== newPoint[0] || lastPoint[1] !== newPoint[1]) {
            return {
              ...prev,
              [worker.uid]: [...currentPath, newPoint].slice(-100) // Keep last 100 points
            };
          }
          return prev;
        });
      }

      const prevStatus = prevWorkerStatuses.current[worker.uid];
      if (prevStatus && prevStatus !== worker.status) {
        const notification = {
          id: Math.random().toString(36).substr(2, 9),
          message: `${worker.name} is now ${worker.status.toUpperCase()}`,
          type: worker.status === 'emergency' ? 'error' : (worker.status === 'break' ? 'warning' : 'info') as any
        };
        setNotifications(prev => [notification, ...prev].slice(0, 5));
        
        setTimeout(() => {
          setNotifications(prev => prev.filter(n => n.id !== notification.id));
        }, 5000);
      }
      prevWorkerStatuses.current[worker.uid] = worker.status;
    });
  }, [workers]);

  useEffect(() => {
    if (workZones.length === 0 || workers.length === 0) return;

    workers.forEach(worker => {
      if (!worker.location) return;
      const point: [number, number] = [worker.location.lat, worker.location.lng];
      
      if (!workerZoneStatus.current[worker.uid]) {
        workerZoneStatus.current[worker.uid] = {};
      }

      workZones.forEach(zone => {
        const isInside = pointInPolygon(point, zone.points);
        const wasInside = workerZoneStatus.current[worker.uid][zone.id];

        if (isInside && !wasInside) {
          // Entered zone
          setZoneAlerts(prev => [{
            id: Math.random().toString(36).substr(2, 9),
            workerName: worker.name,
            zoneName: zone.name,
            zoneDescription: zone.description,
            type: 'enter' as const,
            time: new Date()
          }, ...prev].slice(0, 5)); // Keep last 5 alerts
        } else if (!isInside && wasInside) {
          // Exited zone
          setZoneAlerts(prev => [{
            id: Math.random().toString(36).substr(2, 9),
            workerName: worker.name,
            zoneName: zone.name,
            zoneDescription: zone.description,
            type: 'exit' as const,
            time: new Date()
          }, ...prev].slice(0, 5));
        }

        workerZoneStatus.current[worker.uid][zone.id] = isInside;
      });
    });
  }, [workers, workZones]);

  // Auto-dismiss alerts after 8 seconds
  useEffect(() => {
    if (zoneAlerts.length === 0) return;
    
    const timeout = setTimeout(() => {
      setZoneAlerts(prev => prev.slice(0, prev.length - 1));
    }, 8000);

    return () => clearTimeout(timeout);
  }, [zoneAlerts]);

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAssetName || !newAssetType || !appUser) return;

    try {
      const newAsset: Omit<Asset, 'id'> = {
        name: newAssetName,
        type: newAssetType,
        serialNumber: newAssetSerial,
        description: newAssetDesc,
        status: 'available',
        createdAt: new Date().toISOString()
      };
      await addDoc(collection(db, 'assets'), newAsset);
      setIsAssetModalOpen(false);
      setNewAssetName('');
      setNewAssetType('');
      setNewAssetSerial('');
      setNewAssetDesc('');
      showToast('Asset created successfully', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'assets');
    }
  };

  const logActivity = async (message: string, type: 'info' | 'warning' | 'error' | 'success' = 'info', taskId?: string) => {
    try {
      await addDoc(collection(db, 'system_logs'), {
        message,
        type,
        task: taskId || null,
        user: appUser?.name || 'Unknown User',
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error("Error logging activity:", formatErrorMessage(error));
    }
  };

  const handleExportLogs = () => {
    if (systemLogs.length === 0) {
      showToast('No logs available to export', 'info');
      return;
    }

    try {
      const headers = ['Timestamp', 'Type', 'User', 'Message', 'Task Ref'];
      const csvData = systemLogs.map(log => [
        new Date(log.timestamp).toISOString(),
        log.type.toUpperCase(),
        log.user,
        `"${log.message.replace(/"/g, '""')}"`, 
        log.task || 'N/A'
      ]);

      const csvContent = [
        headers.join(','),
        ...csvData.map(row => row.join(','))
      ].join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `system_logs_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      
      showToast('Logs exported successfully', 'success');
      logActivity('System logs were exported to CSV', 'info');
    } catch (error) {
      console.error("Error exporting logs:", formatErrorMessage(error));
      showToast('Failed to export logs', 'error');
    }
  };

  const handleClearLogs = async () => {
    setIsClearingLogs(true);
    try {
      const q = query(collection(db, 'system_logs'));
      const snapshot = await getDocs(q);
      const deletePromises = snapshot.docs.map(doc => deleteDoc(doc.ref));
      await Promise.all(deletePromises);
      showToast('System logs cleared successfully', 'success');
      logActivity('System logs were cleared by supervisor', 'warning');
    } catch (error) {
      console.error("Error clearing logs:", formatErrorMessage(error));
      showToast('Failed to clear logs', 'error');
    } finally {
      setIsClearingLogs(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle || !newTaskWorker || !appUser) {
      showToast('Please fill in all required fields (Title, Assignee)', 'error');
      return;
    }

    // Validation for "Properly Filled" status
    if (!newTaskDesc.trim()) {
      showToast('Please provide a task description', 'error');
      return;
    }
    if (taskSteps.length === 0) {
      showToast('Please add at least one sequential project step', 'error');
      return;
    }
    if (taskSteps.some(s => !s.name.trim() || !s.description.trim())) {
      showToast('Please fill in all names and descriptions for sequential steps', 'error');
      return;
    }

    try {
      const isCompanyTask = newTaskWorker.startsWith('COMPANY_');
      const assignedCompany = isCompanyTask ? newTaskWorker.replace('COMPANY_', '') : '';
      const worker = !isCompanyTask ? workers.find(w => w.uid === newTaskWorker) : null;
      let taskData: any = {
        title: newTaskTitle,
        description: newTaskDesc,
        assignedTo: isCompanyTask ? '' : newTaskWorker,
        assignedBy: appUser.uid,
        assignedByName: appUser.name || appUser.email || 'Supervisor',
        assignedByRole: appUser.role || 'supervisor',
        company: isCompanyTask ? assignedCompany : (worker?.company || ''),
        startTime: newTaskStartTime,
        endTime: newTaskEndTime,
        endDate: newTaskEndDate,
        priority: newTaskPriority,
        isOutsourced: newTaskIsOutsourced,
        assetIds: newTaskAssetIds,
        steps: taskSteps,
        taskImage: newTaskImage,
        excelSummary: excelSummary || '',
        excelChecklist: excelChecklist || [],
        checkedEquipment: checkedEquipment || [],
        requiredEquipmentDevices: requiredEquipmentDevices || [],
      };
      
      let targetTaskId = editingTaskId || '';
      if (editingTaskId) {
        // If editing, include the status from state
        taskData = {
          ...taskData,
          date: newTaskDate,
          status: newTaskStatus
        };
        await updateDoc(doc(db, 'tasks', editingTaskId), taskData);
        logActivity(`Updated task: ${newTaskTitle}`, 'info', editingTaskId);
      } else {
        taskData = {
          ...taskData,
          date: newTaskDate,
          status: 'pending' as const,
          createdAt: new Date().toISOString()
        };
        const taskRef = await addDoc(collection(db, 'tasks'), taskData);
        targetTaskId = taskRef.id;
        logActivity(`Created new task: ${newTaskTitle}`, 'success', taskRef.id);
      }

      // Update asset statuses & assign worker/task authorization for warehouse physical check / cargo counting
      for (const assetId of newTaskAssetIds) {
        const assetRef = doc(db, 'assets', assetId);
        const isInspection =
          newTaskTitle.toLowerCase().includes('inspection') ||
          newTaskTitle.toLowerCase().includes('maintenance') ||
          newTaskTitle.toLowerCase().includes('physical') ||
          newTaskTitle.toLowerCase().includes('count') ||
          newTaskTitle.toLowerCase().includes('customs');
        const assetUpdates: Record<string, any> = {
          status: isInspection ? 'maintenance' : 'in-use',
          physicalCheckTaskId: targetTaskId
        };
        if (!isCompanyTask && worker) {
          assetUpdates.physicalCheckAssignedTo = String(worker.uid || '');
          assetUpdates.physicalCheckAssignedName = String(worker.name || worker.email || '');
          assetUpdates.physicalCheckAssignedAt = new Date().toISOString();
          assetUpdates.physicalCheckAssignedBy = String(appUser.name || appUser.email || 'Supervisor');
        } else if (isCompanyTask) {
          assetUpdates.physicalCheckAssignedTo = '';
          assetUpdates.physicalCheckAssignedName = assignedCompany ? `${assignedCompany} (Team)` : '';
          assetUpdates.physicalCheckAssignedAt = new Date().toISOString();
          assetUpdates.physicalCheckAssignedBy = String(appUser.name || appUser.email || 'Supervisor');
        }
        await updateDoc(assetRef, assetUpdates);
      }

      setIsModalOpen(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskWorker('');
      setNewTaskStartTime('09:00');
      setNewTaskEndTime('11:00');
      setNewTaskPriority('Medium');
      setNewTaskIsOutsourced(false);
      setNewTaskAssetIds([]);
      setTaskAssetSearch('');
      setTaskCustomsFilter('ALL');
      setTaskSteps([]);
      setExcelSummary('');
      setExcelChecklist([]);
      setCheckedEquipment([]);
      setEditingTaskId(null);
      showToast(editingTaskId ? 'Task updated successfully' : 'Task assigned successfully', 'success');
    } catch (error) {
      showToast('Failed to create/update task. Please try again.', 'error');
      handleFirestoreError(error, OperationType.CREATE, 'tasks');
    }
  };

  const [soloCheckedRules, setSoloCheckedRules] = useState<string[]>([]);
  const [soloRuleComments, setSoloRuleComments] = useState<{ [key: string]: string }>({});
  const [soloMethodVerified, setSoloMethodVerified] = useState(false);

  const handleCreateSoloTask = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Comprehensive Validation for Third Party Assignments
    const isBasicValid = newTaskTitle && newTaskWorker && appUser;
    const isDetailedValid = newTaskDesc.trim() && taskSteps.length > 0 && taskSteps.every(s => s.name.trim() && s.description.trim());
    const isSafetyValid = editingTaskId ? true : (soloCheckedRules.length > 0 && soloMethodVerified);
    
    if (!isBasicValid || !isDetailedValid || !isSafetyValid) {
      if (!isDetailedValid) {
        showToast('Please fill in Description and all Sequential Steps properly', 'error');
      } else if (!isSafetyValid) {
        showToast('Please complete Safety Verification (Lifesaving Rules & Method)', 'error');
      }
      return;
    }

    const isCompanyTask = newTaskWorker.startsWith('COMPANY_');
    const assignedCompany = isCompanyTask ? newTaskWorker.replace('COMPANY_', '') : '';
    const worker = !isCompanyTask ? workers.find(w => w.uid === newTaskWorker) : null;
    const acceptanceLoc = worker?.location ? { ...worker.location } : { lat: 37.42, lng: -122.08 };

    try {
      const combinedExcelSummary = isHarcAssignedToWorker
        ? [
            harcPreliminaryRiskSummary ? `[สรุปความเสี่ยงในการทำงานเบื้องต้น / Preliminary Risk Summary]\n${harcPreliminaryRiskSummary}` : '',
            excelSummary
          ].filter(Boolean).join('\n\n')
        : '';

      let taskData: any = {
        title: newTaskTitle,
        description: newTaskDesc,
        assignedTo: isCompanyTask ? '' : newTaskWorker,
        assignedBy: appUser.uid,
        assignedByName: appUser.name || appUser.email || 'Supervisor',
        assignedByRole: appUser.role || 'supervisor',
        company: isCompanyTask ? assignedCompany : (worker?.company || ''),
        endDate: newTaskEndDate,
        priority: newTaskPriority,
        isSoloTask: true,
        isOutsourced: newTaskIsOutsourced,
        assetIds: newTaskAssetIds,
        lifesavingRulesChecked: true,
        methodVerified: true,
        checkedRules: soloCheckedRules,
        ruleComments: soloRuleComments,
        acceptanceLocation: acceptanceLoc,
        steps: taskSteps,
        preliminaryRiskSummary: isHarcAssignedToWorker ? (harcPreliminaryRiskSummary || '') : '',
        excelSummary: combinedExcelSummary,
        excelChecklist: isHarcAssignedToWorker ? (excelChecklist || []) : [],
        checkedEquipment: isHarcAssignedToWorker ? (checkedEquipment || []) : [],
        requiredEquipmentDevices: isHarcAssignedToWorker ? (requiredEquipmentDevices || []) : [],
      };
      
      let targetSoloTaskId = editingTaskId || '';
      if (editingTaskId) {
        taskData = {
          ...taskData,
          date: newTaskDate,
        };
        await updateDoc(doc(db, 'tasks', editingTaskId), taskData);
        logActivity(`Updated project assignment (Solo): ${newTaskTitle}`, 'info', editingTaskId);
      } else {
        taskData = {
          ...taskData,
          date: newTaskDate,
          startTime: format(new Date(), 'HH:mm'),
          endTime: format(new Date(Date.now() + 2 * 60 * 60 * 1000), 'HH:mm'),
          status: 'pending' as const,
          createdAt: new Date().toISOString()
        };
        const taskRef = await addDoc(collection(db, 'tasks'), taskData);
        targetSoloTaskId = taskRef.id;
        logActivity(`Created new project assignment (Solo): ${newTaskTitle}`, 'success', taskRef.id);
      }

      // Update asset statuses & assign worker/task authorization for warehouse physical check / cargo counting
      for (const assetId of newTaskAssetIds) {
        const assetRef = doc(db, 'assets', assetId);
        const isInspection =
          newTaskTitle.toLowerCase().includes('inspection') ||
          newTaskTitle.toLowerCase().includes('maintenance') ||
          newTaskTitle.toLowerCase().includes('physical') ||
          newTaskTitle.toLowerCase().includes('count') ||
          newTaskTitle.toLowerCase().includes('customs');
        const assetUpdates: Record<string, any> = {
          status: isInspection ? 'maintenance' : 'in-use',
          physicalCheckTaskId: targetSoloTaskId
        };
        if (!isCompanyTask && worker) {
          assetUpdates.physicalCheckAssignedTo = String(worker.uid || '');
          assetUpdates.physicalCheckAssignedName = String(worker.name || worker.email || '');
          assetUpdates.physicalCheckAssignedAt = new Date().toISOString();
          assetUpdates.physicalCheckAssignedBy = String(appUser.name || appUser.email || 'Supervisor');
        } else if (isCompanyTask) {
          assetUpdates.physicalCheckAssignedTo = '';
          assetUpdates.physicalCheckAssignedName = assignedCompany ? `${assignedCompany} (Team)` : '';
          assetUpdates.physicalCheckAssignedAt = new Date().toISOString();
          assetUpdates.physicalCheckAssignedBy = String(appUser.name || appUser.email || 'Supervisor');
        }
        await updateDoc(assetRef, assetUpdates);
      }

      setIsSoloModalOpen(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskWorker('');
      setNewTaskPriority('Medium');
      setNewTaskAssetIds([]);
      setTaskAssetSearch('');
      setTaskCustomsFilter('ALL');
      setTaskSteps([]);
      setSoloCheckedRules([]);
      setSoloRuleComments({});
      setSoloMethodVerified(false);
      setUploadedHarcFileName('');
      setExcelSummary('');
      setHarcPreliminaryRiskSummary('');
      setHasHarcAnalysisDraft(false);
      setIsHarcAssignedToWorker(false);
      setSbsTransportConfirmed(false);
      setExcelChecklist([]);
      setCheckedEquipment([]);
      setRequiredEquipmentDevices([]);
      setEditingTaskId(null);
      if (harcFileInputRef.current) harcFileInputRef.current.value = '';
      showToast(editingTaskId ? 'Task updated successfully' : 'Solo task assigned successfully', 'success');
    } catch (error) {
      showToast('Failed to create/update solo task. Please try again.', 'error');
      handleFirestoreError(error, OperationType.CREATE, 'tasks');
    }
  };

  const handleCompleteTask = async () => {
    if (!taskToComplete) return;
    try {
      await updateDoc(doc(db, 'tasks', taskToComplete), {
        status: 'completed',
        endTime: new Date().toISOString()
      });
      setTaskToComplete(null);
      showToast('Task marked as completed', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'tasks');
    }
  };

  const handleVerifyTask = async (taskId: string, isApproved: boolean) => {
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        status: isApproved ? 'verified' : 'rejected'
      });
      const task = tasks.find(t => t.id === taskId);
      logActivity(`Task ${isApproved ? 'Verified' : 'Rejected'}: ${task?.title || taskId}`, isApproved ? 'success' : 'error', taskId);
      showToast(`Task ${isApproved ? 'verified' : 'rejected'} successfully`, 'success');
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, status: isApproved ? 'verified' : 'rejected' });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'tasks');
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!canManageTasks) return;
    try {
      await deleteDoc(doc(db, 'tasks', taskId));
      showToast('Task deleted successfully', 'success');
      logActivity(`Deleted task entry (ID: ${taskId})`, 'warning');
      if (selectedTaskForView?.id === taskId) {
        setIsTaskViewModalOpen(false);
        setSelectedTaskForView(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'tasks');
    }
  };

  const handleUpdateRole = async () => {
    if (!selectedUserForRole || (!canManageTasks)) return;
    setIsUpdatingRole(true);
    try {
      const updateData: Record<string, any> = {};
      updateData.role = newRole || 'worker';
      updateData.position = newPosition ?? selectedUserForRole.position ?? '';
      updateData.company = selectedUserForRole.company ?? '';
      updateData.canViewCertificates = !!newCanViewCertificates;

      console.log("Checking updateData for undefined values:");
      Object.keys(updateData).forEach(key => {
        if (updateData[key] === undefined) {
          console.error(`FIELD '${key}' IS UNDEFINED!`);
        } else {
          console.log(`FIELD '${key}' is:`, updateData[key]);
        }
      });

      // Ensure no undefined fields
      const cleanUpdateData = Object.entries(updateData).reduce((acc, [key, value]) => {
        if (value !== undefined) {
          acc[key] = value;
        } else {
          console.error(`Field ${key} is undefined and will be removed.`);
        }
        return acc;
      }, {} as Record<string, any>);

      console.log("Updating user profile with (clean):", cleanUpdateData);

      // Final sanity check
      for (const key in cleanUpdateData) {
        if (cleanUpdateData[key] === undefined) {
          console.error(`CRITICAL: Field ${key} still contains undefined value!`);
          delete cleanUpdateData[key];
        }
      }

      await updateDoc(doc(db, 'users', selectedUserForRole.uid), cleanUpdateData);
      setIsRoleModalOpen(false);
      showToast('User profile updated successfully', 'success');
    } catch (error) {
      console.error("Firestore update error:", formatErrorMessage(error));
      handleFirestoreError(error, OperationType.UPDATE, `users/${selectedUserForRole.uid}`);
    } finally {
      setIsUpdatingRole(false);
    }
  };

  const [supervisorReplyDrafts, setSupervisorReplyDrafts] = useState<Record<string, string>>({});
  const [sendingFeedbackReplyId, setSendingFeedbackReplyId] = useState<string | null>(null);

  const handleUpdateFeedbackStatus = async (feedbackId: string, newStatus: Feedback['status']) => {
    try {
      await updateDoc(doc(db, 'feedback', feedbackId), { status: newStatus });
      showToast('Feedback status updated', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `feedback/${feedbackId}`);
    }
  };

  const handleReplyToFeedback = async (feedbackId: string) => {
    const replyText = (supervisorReplyDrafts[feedbackId] || '').trim();
    if (!replyText || !appUser) return;
    setSendingFeedbackReplyId(feedbackId);
    try {
      await updateDoc(doc(db, 'feedback', feedbackId), {
        supervisorReply: replyText,
        repliedByName: appUser.name || appUser.email || 'Supervisor',
        repliedAt: new Date().toISOString(),
        status: 'reviewed'
      });
      setSupervisorReplyDrafts(prev => ({ ...prev, [feedbackId]: '' }));
      showToast('Reply sent to worker', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `feedback/${feedbackId}`);
      showToast('Failed to send reply', 'error');
    } finally {
      setSendingFeedbackReplyId(null);
    }
  };

  const handleOpenCreateTask = () => {
    setEditingTaskId(null);
    setNewTaskTitle('');
    setNewTaskDesc('');
    setNewTaskWorker('');
    setNewTaskEndDate('');
    setNewTaskPriority('Medium');
    setNewTaskAssetIds([]);
    setTaskAssetSearch('');
    setTaskCustomsFilter('ALL');
    setTaskSteps([]);
    setNewTaskStatus('pending');
    setNewTaskImage(null);
    setIsModalOpen(true);
  };

  const handleOpenCreateSoloTask = () => {
    setEditingTaskId(null);
    setNewTaskTitle('');
    setNewTaskDesc('');
    setNewTaskWorker('');
    setNewTaskEndDate('');
    setNewTaskPriority('Medium');
    setNewTaskAssetIds([]);
    setTaskAssetSearch('');
    setTaskCustomsFilter('ALL');
    setTaskSteps([]);
    setNewTaskStatus('pending');
    setSoloCheckedRules([]);
    setSoloRuleComments({});
    setSoloMethodVerified(false);
    setUploadedHarcFileName('');
    setExcelChecklist([]);
    setExcelSummary('');
    setHarcPreliminaryRiskSummary('');
    setHasHarcAnalysisDraft(false);
    setIsHarcAssignedToWorker(false);
    setRequiredEquipmentDevices([]);
    setCheckedEquipment([]);
    if (harcFileInputRef.current) harcFileInputRef.current.value = '';
    setIsSoloModalOpen(true);
  };

  const handleEditTask = (task: Task) => {
    setEditingTaskId(task.id);
    setNewTaskTitle(task.title);
    setNewTaskDesc(task.description || '');
    setNewTaskWorker(task.assignedTo === '' ? `COMPANY_${task.company}` : task.assignedTo);
    setNewTaskPriority(task.priority);
    setNewTaskDate(task.date || format(new Date(), 'yyyy-MM-dd'));
    setNewTaskEndDate(task.endDate || format(new Date(), 'yyyy-MM-dd'));
    if (task.endTime) setNewTaskEndTime(task.endTime);
    if (task.startTime) setNewTaskStartTime(task.startTime);
    setNewTaskIsOutsourced(task.isOutsourced || false);
    setNewTaskAssetIds(task.assetIds || []);
    setTaskAssetSearch('');
    setTaskCustomsFilter('ALL');
    setTaskSteps((task.steps || []).map(s => ({
      ...s,
      activity: s.activity || s.name,
      consequence: s.consequence || '',
      requiredEquipment: s.requiredEquipment || ''
    })));
    setNewTaskStatus(task.status);
    setNewTaskImage(task.taskImage || null);
    
    if (task.isSoloTask) {
      const taskHasHarc = Boolean(
        task.preliminaryRiskSummary ||
        task.excelSummary ||
        (task.excelChecklist && task.excelChecklist.length > 0) ||
        (task.checkedEquipment && task.checkedEquipment.length > 0) ||
        (task.requiredEquipmentDevices && task.requiredEquipmentDevices.length > 0)
      );
      setSoloCheckedRules(task.checkedRules || []);
      setSoloRuleComments(task.ruleComments || {});
      setSoloMethodVerified(task.methodVerified || false);
      setUploadedHarcFileName('');
      setExcelChecklist(task.excelChecklist || []);
      setExcelSummary(task.excelSummary || '');
      setHarcPreliminaryRiskSummary(task.preliminaryRiskSummary || '');
      setCheckedEquipment(task.checkedEquipment || []);
      setRequiredEquipmentDevices(task.requiredEquipmentDevices || []);
      setHasHarcAnalysisDraft(taskHasHarc);
      setIsHarcAssignedToWorker(taskHasHarc);
      setIsSoloModalOpen(true);
    } else {
      setIsModalOpen(true);
    }
  };

  const handleDeleteUser = (user: AppUser) => {
    if (!canManageTasks) return;
    setUserToDelete(user);
    setIsDeleteModalOpen(true);
  };

  const executeDeleteUser = async () => {
    if (!canManageTasks || !userToDelete) return;
    setIsDeletingUser(true);
    try {
      await deleteDoc(doc(db, 'users', userToDelete.uid));
      showToast(`User ${userToDelete.name} deleted successfully.`, 'success');
      setIsDeleteModalOpen(false);
      setUserToDelete(null);
    } catch (error) {
      showToast(`Failed to delete user: ${(error as Error).message}`, 'error');
      handleFirestoreError(error, OperationType.DELETE, 'users');
    } finally {
      setIsDeletingUser(false);
    }
  };

  const parseClientExcelFallback = (workbook: XLSX.WorkBook) => {
    try {
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const rawData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
      
      if (!rawData || rawData.length === 0) {
        return {
          summary: "Hazard Analysis document imported.",
          instructions: "Please comply with standard Life Saving Rules and required work authorization.",
          checklist: ["Verify Work Permit & Authorization", "Inspect PPE", "Confirm Risk Controls"],
          steps: [{ name: "Safety Review", description: "Review work scope and verify safety barriers", status: "pending" as const }]
        };
      }

      let headerIdx = -1;
      const keywords = ['step', 'task', 'activity', 'hazard', 'risk', 'control', 'item', 'description', 'action'];
      for (let i = 0; i < Math.min(6, rawData.length); i++) {
        const rowStr = (rawData[i] || []).join(' ').toLowerCase();
        if (keywords.some(k => rowStr.includes(k))) {
          headerIdx = i;
          break;
        }
      }

      const headers = headerIdx >= 0 ? rawData[headerIdx].map((h: any) => String(h || '').toLowerCase().trim()) : [];
      const rows = headerIdx >= 0 ? rawData.slice(headerIdx + 1) : rawData;

      const steps: { 
        name: string; 
        activity?: string;
        description: string; 
        workerSummary?: string;
        status: 'pending';
        hazard: string;
        consequence?: string;
        prevention: string;
        mitigation: string;
        requiredEquipment?: string;
        safetyVerification: string;
      }[] = [];
      const checklistItems = new Set<string>();

      rows.forEach((r) => {
        if (!r || r.length === 0) return;
        const clean = r.map((c: any) => String(c ?? '').trim()).filter(Boolean);
        if (clean.length === 0) return;

        let name = `Step ${steps.length + 1}`;
        let activity = name;
        let hazard = "Uncontrolled hazardous energy or operational risk";
        let consequence = "Physical trauma, severe pinch injury, or secondary hazard impact";
        let prevention = "Adhere strictly to approved standard operating procedure";
        let mitigation = "Equip mandatory PPE and maintain active emergency stop authority";
        let requiredEquipment = "Safety Helmet, Safety Eyewear, Cut-5 Gloves, Steel-Toe Boots";
        let safetyVerification = `Confirm safety controls are established before executing ${name}`;
        let desc = clean.join(' | ');

        if (headers.length > 0) {
          const noCol = headers.findIndex((h: string) => /^(no\.?|item|seq|#)$/.test(h.trim()) || h.includes('ลำดับ') || h.includes('ข้อที่'));
          const taskCol = headers.findIndex((h: string) => h.includes('task') || h.includes('activity') || h.includes('step') || h.includes('work') || h.includes('process') || h.includes('name') || h.includes('กิจกรรม') || h.includes('กระบวนการ') || h.includes('ขั้นตอน'));
          const procCol = headers.findIndex((h: string) => h.includes('procedure') || h.includes('method') || h.includes('detail') || h.includes('instruction') || h.includes('desc') || h.includes('วิธีการ') || h.includes('รายละเอียด') || h.includes('วิธีปฏิบัติ'));
          const hazardCol = headers.findIndex((h: string) => h.includes('hazard') || h.includes('risk') || h.includes('failure') || h.includes('อันตราย') || h.includes('ความเสี่ยง'));
          const conseqCol = headers.findIndex((h: string) => h.includes('consequence') || h.includes('harm') || h.includes('impact') || h.includes('severity') || h.includes('effect') || h.includes('injury') || h.includes('ผลกระทบ'));
          const prevCol = headers.findIndex((h: string) => h.includes('prevent') || h.includes('proactive') || h.includes('existing control') || h.includes('engineering') || h.includes('hierarchy') || h.includes('ป้องกัน'));
          const mitCol = headers.findIndex((h: string) => h.includes('mitigat') || h.includes('recovery') || h.includes('corrective') || h.includes('emergency') || h.includes('contingency') || h.includes('barrier') || h.includes('บรรเทา') || h.includes('ลดผลกระทบ') || h.includes('แก้ไข') || h.includes('กรณีเกิดเหตุ'));
          const equipCol = headers.findIndex((h: string) => h.includes('ppe') || h.includes('equip') || h.includes('device') || h.includes('safety device') || h.includes('protect') || h.includes('อุปกรณ์'));
          const controlCol = headers.findIndex((h: string) => h.includes('control') || h.includes('precaution') || h.includes('measure') || h.includes('ควบคุม'));
          const verifyCol = headers.findIndex((h: string) => h.includes('verif') || h.includes('check') || h.includes('audit') || h.includes('test') || h.includes('ตรวจ'));

          const stepNoVal = noCol >= 0 && r[noCol] ? String(r[noCol]).trim() : '';
          if (taskCol >= 0 && r[taskCol]) {
            const rawTask = String(r[taskCol]).trim();
            activity = rawTask;
            name = stepNoVal && !rawTask.startsWith(stepNoVal) ? `${stepNoVal}. ${rawTask}` : rawTask;
          } else if (clean[0]) {
            activity = clean[0];
            name = clean[0];
          }

          if (hazardCol >= 0 && r[hazardCol]) {
            hazard = String(r[hazardCol]).trim();
          }

          if (conseqCol >= 0 && r[conseqCol]) {
            consequence = String(r[conseqCol]).trim();
          } else {
            const hLower = hazard.toLowerCase();
            if (hLower.includes('pressur') || hLower.includes('burst') || hLower.includes('leak')) {
              consequence = "High-pressure fluid injection, chemical spray burns, eye injury, atmospheric release";
            } else if (hLower.includes('electric') || hLower.includes('voltage') || hLower.includes('shock')) {
              consequence = "Severe electrical shock, thermal arc burns, cardiac arrest, or fatal electrocution";
            } else if (hLower.includes('fall') || hLower.includes('height') || hLower.includes('ladder') || hLower.includes('scaffold')) {
              consequence = "Fall from elevation resulting in multiple fractures, spinal injury, or fatality";
            } else if (hLower.includes('lift') || hLower.includes('crane') || hLower.includes('suspended') || hLower.includes('drop')) {
              consequence = "Struck by dropped object, catastrophic crush injury, bone fractures, fatality";
            } else if (hLower.includes('confined') || hLower.includes('gas') || hLower.includes('toxic') || hLower.includes('fume')) {
              consequence = "Oxygen deficiency, toxic gas inhalation, loss of consciousness, asphyxiation";
            } else if (hLower.includes('pinch') || hLower.includes('crush') || hLower.includes('rotat') || hLower.includes('machine')) {
              consequence = "Severe entanglement, hand crushing, finger amputation, open wound trauma";
            }
          }

          if (prevCol >= 0 && r[prevCol]) {
            prevention = String(r[prevCol]).trim();
            checklistItems.add(prevention);
          } else if (controlCol >= 0 && r[controlCol]) {
            prevention = String(r[controlCol]).trim();
            checklistItems.add(prevention);
          }

          if (mitCol >= 0 && r[mitCol]) {
            mitigation = String(r[mitCol]).trim();
            checklistItems.add(mitigation);
          } else {
            mitigation = "Standard PPE (safety helmet, protective eyewear, cut-resistant gloves) & immediate stop-work authority";
          }

          if (equipCol >= 0 && r[equipCol]) {
            requiredEquipment = String(r[equipCol]).trim();
          }

          if (verifyCol >= 0 && r[verifyCol]) {
            safetyVerification = String(r[verifyCol]).trim();
          } else {
            safetyVerification = `Inspect and verify ${name} prevention barriers and confirm zero unauthorized personnel in zone`;
          }

          if (procCol >= 0 && r[procCol] && String(r[procCol]).trim()) {
            desc = String(r[procCol]).trim();
          } else if (taskCol >= 0 && r[taskCol] && String(r[taskCol]).trim()) {
            desc = String(r[taskCol]).trim();
          } else {
            desc = clean.join(' — ');
          }
        } else if (clean.length >= 2) {
          activity = clean[0];
          name = clean[0];
          hazard = clean[1] || hazard;
          if (clean.length >= 3) {
            prevention = clean[2];
            checklistItems.add(clean[2]);
          }
          if (clean.length >= 4) {
            mitigation = clean[3];
            checklistItems.add(clean[3]);
          }
          desc = clean.join(' — ');
        }

        steps.push({
          name,
          activity,
          description: desc,
          workerSummary: `1) Action (ขั้นตอนปฏิบัติ): ${desc}\n2) Watch Out (ความเสี่ยง): ${hazard} → ${consequence}\n3) Prevention (วิธีป้องกัน): ${prevention}\n4) Mitigation & PPE (วิธีแก้ไขเมื่อเกิดเหตุ / PPE): ${mitigation} | PPE: ${requiredEquipment}`,
          status: 'pending',
          hazard,
          consequence,
          prevention,
          mitigation,
          requiredEquipment,
          safetyVerification
        });
      });

      const checklist = Array.from(checklistItems).filter(Boolean).slice(0, 15);
      if (checklist.length < 5) {
        const defaultControls = [
          "Verify Work Authorization & Approved JSA/HARC sign-off",
          "Inspect and Don Task-Specific PPE (Head, Eye, Hand, Foot Protection)",
          "Confirm Positive Energy Isolation / LOTO with zero-energy verification",
          "Barricade work perimeter, post warning signage and verify line of fire",
          "Inspect pre-use tools, electrical grounding, and machinery guards",
          "Confirm emergency response route, muster station, and stop-work authority"
        ];
        defaultControls.forEach(c => {
          if (!checklist.includes(c)) checklist.push(c);
        });
      }

      const defaultEquipmentDevices = [
        "Safety Helmet (EN 397 / ANSI Z89.1)",
        "High-Visibility Reflective Vest (Class 3)",
        "Safety Eyewear (ANSI Z87.1)",
        "Cut-Resistant Impact Hand Protection (Level 5)",
        "Steel-Toe Anti-Puncture Safety Boots",
        "4-Gas Portable Multi-Gas Detector (O2/LEL/CO/H2S)",
        "LOTO Safety Padlocks & Danger Warning Tags",
        "Class ABC Dry Chemical Fire Extinguisher",
        "Barricade Warning Tape & Safety Cones"
      ];

      const finalSteps = steps.length > 0 ? steps.slice(0, 25) : [
        {
          name: "1. Pre-Job Safety Briefing & Permit Verification",
          activity: "1. Pre-Job Safety Briefing & Permit Verification",
          description: "Review hazard analysis with work team and verify all permits are signed",
          status: "pending" as const,
          hazard: "Uncommunicated hazards, unauthorized personnel, lack of work scope clarity",
          consequence: "Work execution without safety controls leading to unforeseen physical trauma or uncontained hazard exposure",
          prevention: "Conduct pre-task toolbox briefing, verify valid PTW and JSA documents",
          mitigation: "Mandatory PPE inspection and radio communication check",
          requiredEquipment: "Safety Helmet, Safety Eyewear, High-Vis Vest, Steel-Toe Boots, Two-Way Radio",
          safetyVerification: "Sign off on JSA/Toolbox card and verify permits are active on site"
        },
        {
          name: "2. Operational Execution with Risk Controls",
          activity: "2. Operational Execution with Risk Controls",
          description: "Follow approved operational procedures with continuous risk controls",
          status: "pending" as const,
          hazard: "Pinch points, dropped objects, pressurized release or electrical shock",
          consequence: "Severe crushing of fingers, puncture wounds, eye impact, or thermal/electrical flash burns",
          prevention: "Maintain positive isolation, clear line of fire, and secure tools",
          mitigation: "High-dexterity cut-resistant gloves, safety glasses, secondary barrier",
          requiredEquipment: "Cut-5 Impact Gloves, ANSI Z87 Glasses, Safety Helmet, LOTO Padlock & Tag",
          safetyVerification: "Perform continuous hazard observation and verify physical controls"
        },
        {
          name: "3. Post-Work Inspection, Housekeeping & Sign-off",
          activity: "3. Post-Work Inspection, Housekeeping & Sign-off",
          description: "Clear work area, return tools, de-isolate, and close out permit",
          status: "pending" as const,
          hazard: "Residual energy, trip hazards, left-behind tools or debris",
          consequence: "Trips, falls, chemical spills, or accidental re-energization causing injury to subsequent shifts",
          prevention: "5S housekeeping walkthrough and procedural de-isolation",
          mitigation: "Hand protection during cleanup and proper waste disposal",
          requiredEquipment: "Cut-5 Gloves, Safety Boots, Waste Disposal Bags, Lock Removal Tool",
          safetyVerification: "Final visual walkthrough with supervisor and formal sign-off of permit return"
        }
      ];

      return {
        summary: `Hazard Analysis: Extracted ${finalSteps.length} operational steps with task-specific prevention, consequence analysis & mitigation controls, and ${checklist.length} verified safety checks from Excel.`,
        instructions: `Adhere strictly to all risk control measures, safety protocols, and PPE requirements identified in the hazard analysis sheet. Transportation strictly focuses on SBS team members; Client personnel transport is prohibited.`,
        checklist,
        requiredEquipmentDevices: defaultEquipmentDevices,
        steps: finalSteps
      };
    } catch (err) {
      console.error("Local Excel parsing error:", formatErrorMessage(err));
      return {
        summary: "Excel sheet imported.",
        instructions: "Follow standard safety requirements and PPE procedures.",
        checklist: ["Verify Work Authorization", "Inspect PPE", "Confirm Safety Protocols"],
        steps: [{ name: "Safety Inspection", description: "Verify work area safety", status: "pending" as const }]
      };
    }
  };

  const readFileAsDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file bytes'));
      reader.readAsDataURL(file);
    });
  };

  const extractTextFromPdfClient = async (arrayBuffer: ArrayBuffer): Promise<string> => {
    try {
      const pdfjsLib = await import('pdfjs-dist');
      if (pdfjsLib?.GlobalWorkerOptions) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.mjs', import.meta.url).toString();
      }
      const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
      const pdfDoc = await loadingTask.promise;
      const maxPages = Math.min(pdfDoc.numPages, 25);
      const pageTexts: string[] = [];
      for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageLines = (textContent.items as any[])
          .map(item => String(item?.str || '').trim())
          .filter(Boolean);
        if (pageLines.length > 0) {
          pageTexts.push(`--- PAGE ${pageNum} ---\n${pageLines.join(' ')}`);
        }
      }
      return pageTexts.join('\n\n');
    } catch (pdfErr) {
      console.warn('Client PDF text extraction fallback notice:', formatErrorMessage(pdfErr));
      return '';
    }
  };

  const parseClientPdfFallback = (extractedText: string, fileName: string) => {
    const cleanLines = extractedText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l.length > 3 && !/^---\s*PAGE\s+\d+\s*---$/i.test(l));

    const equipMatches: string[] = [];
    const equipTests: Array<[RegExp, string]> = [
      [/helmet|hard\s*hat|หมวกนิรภัย/i, "Safety Helmet (หมวกนิรภัย EN 397 / ANSI Z89.1)"],
      [/glass|goggle|eyewear|แว่นตา|แว่นนิรภัย/i, "Safety Eyewear / Goggles (แว่นตานิรภัย ANSI Z87.1)"],
      [/glove|ถุงมือ/i, "Cut / Impact Resistant Gloves (ถุงมือนิรภัย)"],
      [/boot|shoe|รองเท้านิรภัย|รองเท้าเซฟตี้/i, "Steel-Toe Safety Boots (รองเท้านิรภัยหัวเหล็ก)"],
      [/vest|reflective|เสื้อสะท้อนแสง/i, "High-Visibility Reflective Vest (เสื้อสะท้อนแสง)"],
      [/harness|lanyard|เข็มขัดนิรภัย|กันตก/i, "Fall Arrest Harness & Lanyard (ชุดกันตก)"],
      [/mask|respirator|n95|หน้ากาก/i, "Respiratory / Dust Mask (หน้ากากป้องกันฝุ่น/สารเคมี)"],
      [/gas|detector|ตรวจวัดก๊าซ/i, "4-Gas Portable Atmospheric Detector (เครื่องตรวจวัดก๊าซ)"],
      [/loto|lockout|ตัดแยกพลังงาน/i, "LOTO Padlocks & Warning Tags (ชุดตัดแยกพลังงาน LOTO)"],
      [/extinguisher|ถังดับเพลิง/i, "Fire Extinguisher (ถังดับเพลิง)"],
      [/forklift|โฟล์คลิฟท์/i, "Forklift & Spotter Communication (โฟล์คลิฟท์และผู้ให้สัญญาณ)"],
      [/crane|sling|hoist|เครน|สลิง/i, "Certified Lifting Slings & Rigging (สลิง/อุปกรณ์ยกหิ้ว)"]
    ];
    equipTests.forEach(([regex, label]) => {
      if (regex.test(extractedText)) equipMatches.push(label);
    });
    const devices = equipMatches.length > 0
      ? equipMatches
      : [
          "Safety Helmet (EN 397 / ANSI Z89.1)",
          "High-Visibility Reflective Vest (Class 3)",
          "Safety Eyewear (ANSI Z87.1)",
          "Cut-Resistant Hand Protection (Level 5)",
          "Steel-Toe Anti-Puncture Safety Boots"
        ];

    const stepCandidates = cleanLines
      .filter(l => /^((?:step|phase|task|ขั้นตอน)?\s*\d+[\.\)\-:]|[•\-●▪])\s*/i.test(l))
      .slice(0, 15);
    const sourceLines = stepCandidates.length > 0 ? stepCandidates : cleanLines.slice(0, 6);

    const steps = (sourceLines.length > 0 ? sourceLines : ["1. Verify Permit & Pre-Job Briefing", "2. Execute Work with Risk Controls", "3. Post-Work Inspection & Close Out"]).map((line, i) => {
      const equipStr = devices.slice(0, 4).join(', ');
      const hazardStr = "Operational hazard identified in document — verify pinch points, lifting zones, and hazardous energy";
      const prevStr = "Follow SOP strictly, enforce work perimeter barricade & pre-job inspection";
      const mitStr = "Wear mandatory PPE, apply Stop-Work Authority, and follow emergency protocol immediately";
      return {
        name: `${i + 1}. ${line.replace(/^\d+[\.\)\-:]\s*/, '').slice(0, 140)}`,
        activity: line,
        description: line,
        workerSummary: `1) Action (ขั้นตอนปฏิบัติ): ${line}\n2) Watch Out (ความเสี่ยง): ${hazardStr}\n3) Prevention (วิธีป้องกัน): ${prevStr}\n4) Mitigation & PPE (วิธีแก้ไขเมื่อเกิดเหตุ / PPE): ${mitStr} | PPE: ${equipStr}`,
        status: 'pending' as const,
        hazard: hazardStr,
        consequence: "Physical injury, cargo/equipment damage, or safety violation",
        prevention: prevStr,
        mitigation: mitStr,
        requiredEquipment: equipStr,
        safetyVerification: "Confirm safety barriers and PPE prior to starting step"
      };
    });

    return {
      preliminaryRiskSummary: `สรุปความเสี่ยงในการทำงานเบื้องต้น (${fileName}): งานมี ${steps.length} ขั้นตอนหลัก ต้องควบคุมอันตรายจากการปฏิบัติงาน จุดเสี่ยง/พลังงานตกค้าง และตรวจสอบความพร้อมของอุปกรณ์ (${devices.slice(0, 4).join(', ')}) ก่อนเริ่มงาน`,
      summary: `PDF Document Analyzed (${fileName}): ${steps.length} steps and ${devices.length} equipment/PPE items extracted.`,
      instructions: "Adhere strictly to documented steps, required PPE, and risk control barriers.",
      checklist: [
        "Verify Permit to Work (PTW) & Pre-Job Safety Briefing",
        "Inspect & Don all Required PPE & Safety Equipment",
        "Verify area barricade, isolation & clear line of fire",
        "Confirm emergency communication & Stop-Work Authority"
      ],
      requiredEquipmentDevices: devices,
      steps
    };
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingExcel(true);
    try {
      const lowerName = file.name.toLowerCase();
      const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf';
      const data = await file.arrayBuffer();

      let result: any = null;

      if (isPdf) {
        const [pdfBase64, extractedPdfText] = await Promise.all([
          readFileAsDataUrl(file),
          extractTextFromPdfClient(data)
        ]);

        try {
          const response = await fetch("/api/analyze-harc-document", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileType: 'pdf',
              fileName: file.name,
              pdfBase64,
              extractedPdfText
            })
          });

          if (response.ok) {
            result = await response.json();
          } else {
            console.warn("Backend PDF analysis returned non-200, falling back to local parser");
          }
        } catch (fetchErr) {
          console.warn("Could not reach /api/analyze-harc-document, falling back to local PDF parser:", formatErrorMessage(fetchErr));
        }

        if (!result || !result.summary) {
          result = parseClientPdfFallback(extractedPdfText, file.name);
        }
      } else {
        const workbook = XLSX.read(data);
        const allSheetCsvs = workbook.SheetNames.map(sheetName => {
          const sheet = workbook.Sheets[sheetName];
          const csv = XLSX.utils.sheet_to_csv(sheet);
          return `=== SHEET: ${sheetName} ===\n${csv}`;
        }).join('\n\n');

        try {
          const response = await fetch("/api/analyze-harc-document", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileType: 'excel',
              fileName: file.name,
              csvContent: allSheetCsvs
            })
          });

          if (response.ok) {
            result = await response.json();
          } else {
            console.warn("Backend Excel analysis returned non-200, falling back to local parser");
          }
        } catch (fetchErr) {
          console.warn("Could not reach /api/analyze-harc-document, falling back to local parser:", formatErrorMessage(fetchErr));
        }

        if (!result || !result.summary) {
          const fallback = parseClientExcelFallback(workbook);
          const uniqueHazards = Array.from(new Set((fallback.steps || []).map((s: any) => s.hazard).filter(Boolean))).slice(0, 4);
          result = {
            ...fallback,
            preliminaryRiskSummary: `สรุปความเสี่ยงในการทำงานเบื้องต้น (${file.name}): พบ ${(fallback.steps || []).length} ขั้นตอนหลัก ความเสี่ยงสำคัญที่ต้องเฝ้าระวัง ได้แก่ ${uniqueHazards.join(' | ')}`
          };
        }
      }

      setUploadedHarcFileName(file.name);
      setHarcPreliminaryRiskSummary(result.preliminaryRiskSummary || result.summary || '');
      setExcelSummary(result.summary || '');

      if (!newTaskDesc) {
        setNewTaskDesc(result.instructions || '');
      }
      setExcelChecklist(result.checklist || []);

      const incomingDevices = (result.requiredEquipmentDevices && result.requiredEquipmentDevices.length > 0)
        ? result.requiredEquipmentDevices
        : [
            "Safety Helmet (EN 397 / ANSI Z89.1)",
            "High-Visibility Reflective Vest (Class 3)",
            "Safety Eyewear (ANSI Z87.1)",
            "Cut-Resistant Impact Hand Protection (Level 5)",
            "Steel-Toe Anti-Puncture Safety Boots"
          ];
      setRequiredEquipmentDevices(incomingDevices);
      setCheckedEquipment(incomingDevices);

      const parsedSteps = (result.steps || []).map((s: any) => ({
        ...s,
        activity: s.activity || s.name,
        consequence: s.consequence || '',
        prevention: s.prevention || '',
        mitigation: s.mitigation || '',
        requiredEquipment: s.requiredEquipment || '',
        workerSummary: s.workerSummary || '',
        status: 'pending' as const,
        forecastEndTime: ''
      }));
      setTaskSteps(parsedSteps);
      setHasHarcAnalysisDraft(true);

      showToast(
        `AI วิเคราะห์ไฟล์ ${file.name} สำเร็จ (${parsedSteps.length} ขั้นตอน • ${incomingDevices.length} อุปกรณ์) — กด "Assign & Send to Responsible Worker" เพื่อแสดงรายละเอียดและส่งงาน`,
        'success'
      );
    } catch (error) {
      console.error("Error processing HARC document:", formatErrorMessage(error));
      showToast("ไม่สามารถประมวลผลไฟล์ได้ กรุณาตรวจสอบไฟล์ PDF หรือ Excel แล้วลองอีกครั้ง", 'error');
    } finally {
      setIsProcessingExcel(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName || !newUserEmail || !newUserPassword || isCreatingUser) return;
    
    if (newUserPassword.length < 6) {
      showToast('Password must be at least 6 characters long', 'error');
      return;
    }
    
    setIsCreatingUser(true);

    try {
      // Initialize secondary app to create user without signing out current admin
      const secondaryAppName = `secondary-${Date.now()}`;
      const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
      const secondaryAuth = getAuth(secondaryApp);
      
      const userCredential = await createUserWithEmailAndPassword(secondaryAuth, newUserEmail, newUserPassword);
      const newUid = userCredential.user.uid;
      
      // Sign out the secondary app immediately
      await authSignOut(secondaryAuth);
      
      // Create user document in Firestore
      const newUserDoc: AppUser = {
        uid: newUid,
        name: newUserName,
        email: newUserEmail,
        role: newUserRole,
        status: 'offline',
        createdAt: new Date().toISOString(),
        position: newUserPosition,
        company: newUserCompany
      };
      
      await setDoc(doc(db, 'users', newUid), newUserDoc);
      
      showToast(`User ${newUserName} created successfully!`, 'success');
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserPosition('');
      setNewUserCompany('');
      setNewUserRole('worker');
      
      // Close modal after success
      setTimeout(() => {
        setIsUserModalOpen(false);
      }, 2000);
      
    } catch (error: any) {
      console.error("Error creating user:", formatErrorMessage(error));
      showToast(error.message || "Failed to create user. Please try again.", 'error');
    } finally {
      setIsCreatingUser(false);
    }
  };

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowLeft = (nowMinutes / (24 * 60)) * 100;

  const dragControls = useDragControls();

  if (view === 'front') {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter(t => t.status === 'completed').length;
    const taskProgress = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    const activeWorkers = workers.filter(w => ['active', 'moving', 'idle'].includes(w.status)).length;
    const totalWorkers = workers.length;

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center p-8 font-sans overflow-y-auto">
        <div className="max-w-6xl w-full mt-8">
          <div className="text-center mb-12">
            <div className="w-24 h-24 bg-cyan-500 rounded-3xl flex items-center justify-center text-white shadow-2xl shadow-cyan-200 mx-auto mb-6 transform hover:scale-105 transition-transform cursor-default">
              <Activity className="w-14 h-14" />
            </div>
            <h1 className="text-5xl font-black text-slate-900 mb-4 tracking-tight">Project Overview</h1>
            <p className="text-slate-500 text-xl font-medium">Welcome back, {appUser?.name}. Here is the overall progress of your project.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-16">
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm flex flex-col justify-center items-center">
              <div className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-2">Project Progress</div>
              <div className="text-5xl font-black text-cyan-600 mb-2">{taskProgress}%</div>
              <div className="text-slate-500 font-medium">{completedTasks} of {totalTasks} tasks completed</div>
              <div className="w-full bg-slate-100 h-3 rounded-full mt-6 overflow-hidden">
                <div className="bg-cyan-500 h-full rounded-full transition-all duration-1000" style={{ width: `${taskProgress}%` }} />
              </div>
            </div>

            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm flex flex-col justify-center items-center">
              <div className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-2">Active Workforce</div>
              <div className="text-5xl font-black text-indigo-600 mb-2">{activeWorkers}</div>
              <div className="text-slate-500 font-medium">Out of {totalWorkers} total contractors</div>
              <div className="flex gap-2 mt-6">
                 <div className="px-3 py-1 bg-green-50 text-green-600 text-xs font-bold uppercase rounded-md tracking-wider">Active</div>
                 <div className="px-3 py-1 bg-slate-50 text-slate-500 text-xs font-bold uppercase rounded-md tracking-wider">{totalWorkers - activeWorkers} Offline</div>
              </div>
            </div>

            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm flex flex-col justify-center items-center">
              <div className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-2">Safety Alerts</div>
              <div className={`text-5xl font-black mb-2 ${zoneAlerts.length > 0 ? 'text-rose-500' : 'text-slate-300'}`}>{zoneAlerts.length}</div>
              <div className="text-slate-500 font-medium">{zoneAlerts.length > 0 ? 'Unresolved alerts' : 'No active alerts'}</div>
              <div className="mt-6">
                {zoneAlerts.length > 0 ? (
                  <span className="px-3 py-1 bg-rose-50 text-rose-600 text-xs font-bold uppercase rounded-md tracking-wider animate-pulse">Attention Needed</span>
                ) : (
                  <span className="px-3 py-1 bg-emerald-50 text-emerald-600 text-xs font-bold uppercase rounded-md tracking-wider">All Clear</span>
                )}
              </div>
            </div>
          </div>
          
          <h2 className="text-2xl font-black text-slate-800 mb-6 tracking-tight text-center">Module Access</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pb-20">
            {filteredSidebarItems.map((item, idx) => (
              <button 
                key={idx}
                onClick={() => {
                  setActiveTab(item.label);
                  setView('dashboard');
                }}
                className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm hover:shadow-2xl hover:shadow-cyan-100 hover:border-cyan-500 hover:-translate-y-2 transition-all duration-300 text-center flex flex-col items-center group relative overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-cyan-400 to-blue-500 opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="w-20 h-20 bg-slate-50 rounded-3xl flex items-center justify-center mb-8 group-hover:bg-cyan-50 transition-colors duration-300">
                  <item.icon className="w-10 h-10 text-slate-400 group-hover:text-cyan-600 transition-colors duration-300" />
                </div>
                <h3 className="text-2xl font-bold text-slate-800 mb-3 group-hover:text-cyan-700 transition-colors">{item.label}</h3>
                <p className="text-sm text-slate-500 leading-relaxed font-medium">{item.sub}</p>
              </button>
            ))}
          </div>
          
          <div className="mt-20 flex justify-center items-center gap-12 border-t border-slate-200 pt-10">
            <button onClick={logout} className="flex items-center gap-3 text-slate-400 font-bold hover:text-red-500 transition-colors group">
              <div className="p-2 rounded-lg group-hover:bg-red-50 transition-colors">
                <LogOut className="w-6 h-6" />
              </div>
              Sign Out
            </button>
            <div className="h-8 w-px bg-slate-200" />
            <div className="flex items-center gap-3 text-slate-400 font-bold">
              <div className="p-2 bg-slate-100 rounded-lg">
                <UserCog className="w-6 h-6" />
              </div>
              {appUser?.email}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const exportTaskToPDF = async (task: Task) => {
    // Hide buttons temporarily
    const buttonsToHide = document.querySelectorAll('.pdf-hide');
    buttonsToHide.forEach(el => (el as HTMLElement).style.display = 'none');
    
    // Temporarily remove translate links to avoid CORS errors with html-to-image
    const translateStyles = Array.from(document.querySelectorAll('link[href*="translate"], link[href*="gstatic"]'));
    const parentNodes = translateStyles.map(el => el.parentNode);
    translateStyles.forEach(el => el.remove());

    const element = document.getElementById(`task-modal-content-${task.id}`);
    if (!element) {
      translateStyles.forEach((el, index) => {
        if (parentNodes[index]) parentNodes[index]?.appendChild(el);
      });
      return;
    }
    
    // Expand the modal to its full height for PDF capture
    const originalMaxHeight = element.style.maxHeight;
    const originalOverflow = element.style.overflow;
    const scrollableChild = element.querySelector('.overflow-y-auto') as HTMLElement;
    const originalChildOverflow = scrollableChild ? scrollableChild.style.overflowY : '';
    const originalChildMaxHeight = scrollableChild ? scrollableChild.style.maxHeight : '';

    element.style.maxHeight = 'none';
    element.style.overflow = 'visible';
    if (scrollableChild) {
      scrollableChild.style.overflowY = 'visible';
      scrollableChild.style.maxHeight = 'none';
    }

    // Allow DOM to reflow
    await new Promise(r => setTimeout(r, 150));

    try {
      const imgData = await toPng(element, { 
        pixelRatio: 2, 
        backgroundColor: '#ffffff',
        filter: (node) => {
          const el = node as HTMLElement;
          if (el?.classList?.contains('skiptranslate') || el?.id === 'google_translate_element') {
            return false;
          }
          return true;
        }
      });
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'pt',
        format: 'a4'
      });
      
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (element.offsetHeight * pdfWidth) / element.offsetWidth;
      
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`Task_${task.title.replace(/\s+/g, '_')}.pdf`);
      showToast('PDF downloaded successfully', 'success');
    } catch (err) {
      console.error('Failed to export PDF:', formatErrorMessage(err));
      showToast('Failed to export PDF', 'error');
    } finally {
      element.style.maxHeight = originalMaxHeight;
      element.style.overflow = originalOverflow;
      if (scrollableChild) {
        scrollableChild.style.overflowY = originalChildOverflow;
        scrollableChild.style.maxHeight = originalChildMaxHeight;
      }

      buttonsToHide.forEach(el => (el as HTMLElement).style.display = '');
      translateStyles.forEach((el, index) => {
        if (parentNodes[index]) parentNodes[index]?.appendChild(el);
        else document.head.appendChild(el);
      });
    }
  };

  return (
    <div className="flex h-screen bg-white text-slate-800 font-sans overflow-hidden relative">
      {/* Sidebar Overlay for Mobile */}
      {!isSidebarCollapsed && (
        <div 
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[45] lg:hidden"
          onClick={() => setIsSidebarCollapsed(true)}
        />
      )}
      
      {/* Sidebar */}
      <div className={`fixed lg:relative top-0 left-0 bottom-0 ${isSidebarCollapsed ? '-translate-x-full lg:translate-x-0 lg:w-20' : 'translate-x-0 w-72'} border-r border-slate-200 flex flex-col h-full bg-white z-50 transition-all duration-300`}>
        <button 
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          className="hidden lg:block absolute -right-3 top-20 bg-white border border-slate-200 rounded-full p-1 shadow-sm z-[60] hover:bg-slate-50 text-slate-400 hover:text-cyan-500 transition-colors"
        >
          {isSidebarCollapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
        <div className={`p-6 border-b border-slate-200 flex items-center gap-3 ${isSidebarCollapsed ? 'justify-center px-2' : ''}`}>
          <div className="w-8 h-8 bg-cyan-500 rounded-lg flex items-center justify-center text-white shadow-sm shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          {!isSidebarCollapsed && <span className="font-black text-lg tracking-tight text-slate-800 truncate">{isSupplierAdmin ? "SUPPLIER OWNER" : "SUPERVISOR"}</span>}
        </div>
        <div className={`p-4 border-b border-slate-200 ${isSidebarCollapsed ? 'px-2' : ''}`}>
          <button 
            onClick={() => setView('front')}
            className={`flex items-center gap-3 px-4 py-3 w-full hover:bg-slate-50 text-slate-700 text-sm font-bold rounded-xl border border-slate-100 shadow-sm transition-all active:scale-95 ${isSidebarCollapsed ? 'justify-center px-0' : ''}`}
          >
            <Globe className="w-5 h-5 text-cyan-500 shrink-0" /> 
            {!isSidebarCollapsed && <span>Home Dashboard</span>}
          </button>
        </div>
        {!isSidebarCollapsed && <div className="p-4 text-[10px] font-bold text-slate-400 tracking-wider">MODULES</div>}
        <div className="flex-1 overflow-y-auto py-2">
          {filteredSidebarItems.map((item, idx) => (
            <div 
              key={idx} 
              onClick={() => setActiveTab(item.label)}
              className={`flex items-start gap-3 px-4 py-3 cursor-pointer ${activeTab === item.label ? 'bg-cyan-50 border-l-4 border-cyan-500' : 'hover:bg-slate-50 border-l-4 border-transparent'} ${isSidebarCollapsed ? 'justify-center px-0' : ''}`}
              title={isSidebarCollapsed ? item.label : ''}
            >
              <item.icon className={`w-5 h-5 mt-0.5 shrink-0 ${activeTab === item.label ? 'text-cyan-600' : 'text-slate-400'}`} />
              {!isSidebarCollapsed && (
                <div>
                  <div className={`text-sm font-medium ${activeTab === item.label ? 'text-cyan-700' : 'text-slate-700'}`}>{item.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">{item.sub}</div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className={`border-t border-slate-200 p-2 ${isSidebarCollapsed ? 'flex flex-col items-center gap-2' : ''}`}>
          <button className={`flex items-center gap-3 px-4 py-2 w-full hover:bg-slate-50 text-slate-600 text-sm font-medium rounded-md ${isSidebarCollapsed ? 'justify-center px-0' : ''}`} title="User Manual">
            <Book className="w-4 h-4 shrink-0" /> 
            {!isSidebarCollapsed && <span>User Manual</span>}
          </button>
          {(isAdmin || isSupervisor || isHSEOfficer || isSupplierAdmin) && (
            <button onClick={() => navigate('/worker')} className={`flex items-center gap-3 px-4 py-2 w-full hover:bg-indigo-50 text-indigo-600 text-sm font-medium rounded-md ${isSidebarCollapsed ? 'justify-center px-0' : ''}`} title="Switch to Worker Dashboard">
              <ExternalLink className="w-4 h-4 shrink-0" /> 
              {!isSidebarCollapsed && <span>Worker View</span>}
            </button>
          )}
          <button onClick={logout} className={`flex items-center gap-3 px-4 py-2 w-full hover:bg-red-50 text-red-600 text-sm font-medium rounded-md ${isSidebarCollapsed ? 'justify-center px-0' : ''}`} title="Log Out">
            <LogOut className="w-4 h-4 shrink-0" /> 
            {!isSidebarCollapsed && <span>Log Out</span>}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-white">
        {/* Header */}
        <div className="min-h-16 py-2 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2 px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button 
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="lg:hidden p-2 hover:bg-slate-100 rounded-lg text-slate-500"
            >
              <PanelLeftOpen className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 bg-cyan-500 rounded-lg flex items-center justify-center text-white shadow-sm shrink-0">
              {activeTab === 'Project Planner & Assignment' ? <MapIcon className="w-6 h-6" /> : 
               activeTab === 'Inventory & Customs Registry' ? <Package className="w-6 h-6" /> :
               activeTab === 'Settings' ? <Settings className="w-6 h-6" /> :
               activeTab === 'User Management' ? <UserCog className="w-6 h-6" /> :
               activeTab === 'Reports' ? <BarChart2 className="w-6 h-6" /> :
               activeTab === 'QHSE Feedback' ? <Shield className="w-6 h-6" /> :
               activeTab === 'Certificate Monitor' ? <FileText className="w-6 h-6" /> :
               <ClipboardList className="w-6 h-6" />}
            </div>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-800 leading-tight truncate">{activeTab}</h1>
              <p className="text-[10px] sm:text-xs text-slate-500 truncate">
                {activeTab === 'Project Planner & Assignment' ? 'Real-time worker tracking and project planning' : 
                 activeTab === 'Inventory & Customs Registry' ? 'Physical item specifications, dimensions, weight, HS Code, customs declarations & GPS location' :
                 activeTab === 'Reports' ? 'Analytics, performance metrics and achievement reports' :
                 activeTab === 'User Management' ? 'Manage workforce roles and access levels' :
                 activeTab === 'QHSE Feedback' ? 'Review reports from contractors and follow up for prevention and mitigation' :
                 activeTab === 'Certificate Monitor' ? 'Track and manage worker certifications' :
                 activeTab === 'Settings' ? 'System logs, cache management and settings' :
                 'Manage internal area assignments and safety verification'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap max-w-full">
            {activeTab === 'Project Planner & Assignment' && (
              <div className="bg-slate-100 p-1 rounded-xl flex items-center shadow-inner overflow-x-auto max-w-full">
                <button
                  onClick={() => setProjectSubTab('tracking')}
                  className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${projectSubTab === 'tracking' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Live Tracking
                </button>
                <button
                  onClick={() => setProjectSubTab('roster')}
                  className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${projectSubTab === 'roster' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Contractor Roster
                </button>
                <button
                  onClick={() => setProjectSubTab('tasks')}
                  className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${projectSubTab === 'tasks' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Tasks
                </button>
                <button
                  onClick={() => setProjectSubTab('gantt')}
                  className={`px-3 sm:px-4 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${projectSubTab === 'gantt' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  <BarChart2 className="w-3 h-3 inline mr-1" /> Gantt View
                </button>
              </div>
            )}
            {canManageTasks && (
              <button 
                onClick={handleOpenCreateTask}
                className="flex items-center gap-2 px-3 sm:px-4 py-2 bg-amber-500 text-white rounded-md text-xs sm:text-sm font-medium hover:bg-amber-600 shadow-sm transition-all transform active:scale-95 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Create Task
              </button>
            )}
            <button 
              onClick={() => {
                navigator.clipboard.writeText(window.location.origin);
                showToast('Login link copied to clipboard', 'success');
              }}
              className="flex items-center gap-2 px-3 sm:px-4 py-2 border border-slate-200 rounded-md text-xs sm:text-sm font-medium hover:bg-slate-50 whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" /> Share Portal
            </button>
            <button className="p-2 text-slate-400 hover:text-slate-600">
              <Bell className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Area */}
        {activeTab === 'User Management' && canManageTasks && (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50">
            <div className="w-full max-w-full mx-auto">
              <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
                <div>
                  <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">User Management</h2>
                  <p className="text-slate-500 text-sm font-medium">Manage workforce roles and access levels</p>
                </div>
                <button 
                  onClick={() => setIsUserModalOpen(true)}
                  className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-100 transition-all transform active:scale-95 font-bold text-sm"
                >
                  <Plus className="w-5 h-5" /> Add New User
                </button>
              </div>

              <PannableZoomable>
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[720px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">User</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Company</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Role</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Position</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Recent Activity</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Status</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allUsers.filter(worker => appUser?.role === 'admin' || worker.company === appUser?.company).map(worker => (
                        <tr key={worker.uid} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                                worker.role === 'third-party' ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'
                              }`}>
                                {worker.role === 'third-party' ? <Truck className="w-5 h-5" /> : worker.name.substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <p className="font-bold text-slate-900">{worker.name}</p>
                                <p className="text-xs text-slate-500">{worker.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-md text-[10px] font-bold ${
                              worker.company === 'KCE' ? 'bg-orange-50 text-orange-700 border border-orange-100' :
                              worker.company === 'SDX' ? 'bg-blue-50 text-blue-700 border border-blue-100' :
                              worker.company === 'Excellence' ? 'bg-indigo-50 text-indigo-700 border border-indigo-100' :
                              worker.company === 'TXP' ? 'bg-rose-50 text-rose-700 border border-rose-100' :
                              'bg-slate-100 text-slate-600'
                            }`}>
                              {worker.company || 'N/A'}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                              worker.role === 'admin' ? 'bg-purple-50 text-purple-700 border-purple-100' :
                              worker.role === 'supervisor' ? 'bg-blue-50 text-blue-700 border-blue-100' :
                              worker.role === 'hse-officer' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                              worker.role === 'third-party' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                              'bg-slate-50 text-slate-700 border-slate-100'
                            }`}>
                              {worker.role === 'third-party' ? 'Contractor' : worker.role === 'hse-officer' ? 'HSE Officer' : worker.role}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-slate-600 font-medium">
                            {worker.position || 'N/A'}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col gap-1.5 min-w-[120px]">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">Tasks (7d)</span>
                                <span className="text-xs font-black text-emerald-600">
                                  {weeklyTasks.filter(t => t.assignedTo === worker.uid && t.status === 'completed').length}
                                </span>
                              </div>
                              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                                <motion.div 
                                  initial={{ width: 0 }}
                                  animate={{ width: `${Math.min(100, (weeklyTasks.filter(t => t.assignedTo === worker.uid && t.status === 'completed').length / 10) * 100)}%` }}
                                  className="bg-emerald-500 h-full"
                                />
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <div className={`w-2 h-2 rounded-full ${
                                worker.status === 'working' ? 'bg-emerald-500' :
                                worker.status === 'emergency' ? 'bg-red-500' :
                                'bg-slate-300'
                              }`} />
                              <span className="text-xs font-bold text-slate-700 uppercase tracking-tight">{worker.status}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <button 
                                onClick={() => {
                                  setSelectedUserForRole(worker);
                                  setNewRole(worker.role);
                                  setNewPosition(worker.position || '');
                                  setNewCanViewCertificates(worker.canViewCertificates || false);
                                  setIsRoleModalOpen(true);
                                }}
                                className="text-indigo-600 hover:text-indigo-800 font-bold text-xs uppercase tracking-wider"
                              >
                                Edit Permissions
                              </button>
                              <button 
                                onClick={() => {
                                  setSelectedWorkerForHistory(worker);
                                  fetchLocationHistory(worker.uid);
                                  setIsHistoryModalOpen(true);
                                }}
                                className="text-slate-600 hover:text-slate-800 font-bold text-xs uppercase tracking-wider flex items-center gap-1"
                              >
                                <History className="w-3 h-3" /> View History
                              </button>
                              {(appUser?.email?.toLowerCase() === 'nitislb@gmail.com' || appUser?.role === 'supervisor' || appUser?.role === 'admin') && (
                                <button 
                                  onClick={() => {
                                    setSelectedUserForCerts(worker);
                                    setIsCertsModalOpen(true);
                                  }}
                                  className="text-emerald-600 hover:text-emerald-800 font-bold text-xs uppercase tracking-wider flex items-center gap-1"
                                >
                                  <FileText className="w-3 h-3" /> Certificates
                                </button>
                              )}
                              <button 
                                onClick={() => handleDeleteUser(worker)}
                                className="text-red-500 hover:text-red-700 font-bold text-xs uppercase tracking-wider flex items-center gap-1 ml-2"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </PannableZoomable>
            </div>
          </div>
        )}
        {activeTab === 'Certificate Monitor' && (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50">
            <div className="w-full max-w-full mx-auto">
               <CertificateMonitor users={allUsers} />
            </div>
          </div>
        )}

        {activeTab === 'Project Planner & Assignment' ? (
          <div className="flex-1 min-w-0 w-full flex overflow-hidden relative flex-col lg:flex-row">
            {projectSubTab === 'roster' ? (
              <div className="flex-1 min-w-0 w-full p-3 sm:p-5 overflow-y-auto overflow-x-hidden bg-slate-50 touch-pan">
                <div className="w-full max-w-full mx-auto">
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Contractor Name List & Roles</h3>
                      <p className="text-slate-500 text-sm font-medium">Manage project personnel and explicit responsibilities</p>
                    </div>
                    {canManageTasks && (
                      <button 
                        onClick={() => setIsUserModalOpen(true)}
                        className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-100 transition-all transform active:scale-95 font-bold text-sm"
                      >
                        <Plus className="w-5 h-5" /> Add Contractor
                      </button>
                    )}
                  </div>
                  
                  <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[640px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Contractor Name</th>
                          <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Project Responsibility</th>
                          <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Role Type</th>
                          <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Current Status</th>
                          <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {workers.filter(w => w.role === 'third-party' || w.role === 'worker').map(worker => (
                          <tr key={worker.uid} className="hover:bg-slate-50 transition-colors">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                                  worker.role === 'third-party' ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'
                                }`}>
                                  {worker.role === 'third-party' ? <Truck className="w-5 h-5" /> : worker.name.substring(0, 2).toUpperCase()}
                                </div>
                                <div>
                                  <p className="font-bold text-slate-900">{worker.name}</p>
                                  <div className="flex items-center gap-2">
                                    <span className="text-[9px] font-black uppercase text-slate-400">{worker.company || 'No Company'}</span>
                                    <span className="text-xs text-slate-500">{worker.email}</span>
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-sm font-bold text-slate-700">
                                {worker.position || 'Standard Worker'}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                e.g. Project owner, HSE, Advisor, Welder, Inspector, Cleaner...
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                                worker.role === 'third-party' ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-slate-50 text-slate-700 border-slate-100'
                              }`}>
                                {worker.role === 'third-party' ? 'Contractor' : 'Internal'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <div className={`w-2 h-2 rounded-full ${
                                  worker.status === 'working' ? 'bg-emerald-500' :
                                  worker.status === 'emergency' ? 'bg-red-500' :
                                  worker.status === 'break' ? 'bg-amber-500' :
                                  'bg-slate-300'
                                }`} />
                                <span className="text-xs font-bold text-slate-700 uppercase tracking-tight">{worker.status}</span>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              {canManageTasks && (
                                <button 
                                  onClick={() => {
                                    setSelectedUserForRole(worker);
                                    setNewRole(worker.role);
                                    setNewPosition(worker.position || '');
                                    setIsRoleModalOpen(true);
                                  }}
                                  className="text-indigo-600 hover:text-indigo-800 font-bold text-xs uppercase tracking-wider"
                                >
                                  Edit Profile
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : projectSubTab === 'tasks' ? (
              <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden bg-slate-50 p-3 sm:p-5 touch-pan">
                <div className="w-full max-w-full mx-auto">
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
                    <div>
                      <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Assigned Tasks</h3>
                      <p className="text-slate-500 text-sm font-medium">View and filter assignments</p>
                    </div>
                    <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                      <select
                        value={filterStatus}
                        onChange={(e) => setFilterStatus(e.target.value)}
                        className="border border-slate-200 rounded-xl px-3 py-2 font-bold text-xs sm:text-sm bg-white"
                      >
                        <option value="all">All Status</option>
                        <option value="pending">Pending</option>
                        <option value="in-progress">In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="verified">Verified</option>
                      </select>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as any)}
                        className="border border-slate-200 rounded-xl px-3 py-2 font-bold text-xs sm:text-sm bg-white"
                      >
                        <option value="date">Sort by Due Date</option>
                        <option value="priority">Sort by Priority</option>
                      </select>
                      <button
                        onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                        className="border border-slate-200 rounded-xl px-3 py-2 font-bold text-xs sm:text-sm bg-white hover:bg-slate-50 transition-colors"
                        title="Toggle Sort Order"
                      >
                        {sortOrder === 'asc' ? 'Ascending' : 'Descending'}
                      </button>
                      {canManageTasks && (
                        <button 
                          onClick={handleOpenCreateSoloTask}
                          className="flex items-center gap-2 px-4 py-2 bg-cyan-500 text-white rounded-xl hover:bg-cyan-600 shadow-lg shadow-cyan-100 transition-all font-bold text-xs sm:text-sm"
                        >
                          <Plus className="w-4 h-4" /> New Task
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {tasks
                      .filter(t => filterStatus === 'all' || t.status === filterStatus)
                      .sort((a, b) => {
                        if (sortBy === 'date') {
                          const dateA = new Date(a.date || a.createdAt).getTime();
                          const dateB = new Date(b.date || b.createdAt).getTime();
                          return sortOrder === 'asc' ? dateA - dateB : dateB - dateA;
                        } else {
                          const priorityWeight = { 'High': 3, 'Medium': 2, 'Low': 1 };
                          const weightA = priorityWeight[a.priority] || 0;
                          const weightB = priorityWeight[b.priority] || 0;
                          return sortOrder === 'asc' ? weightA - weightB : weightB - weightA;
                        }
                      })
                      .map(task => {
                        const worker = workers.find(w => w.uid === task.assignedTo);
                        return (
                          <div key={task.id} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                            <div className="flex items-start justify-between mb-4">
                              <h4 className="font-bold text-slate-800 text-lg">{task.title}</h4>
                              <span className={`text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest ${
                                task.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                                task.status === 'verified' ? 'bg-cyan-100 text-cyan-700' :
                                task.status === 'rejected' ? 'bg-red-100 text-red-700' :
                                task.status === 'in-progress' ? 'bg-indigo-100 text-indigo-700' :
                                'bg-slate-100 text-slate-600'
                              }`}>
                                {task.status.replace('-', ' ')}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-slate-500 mb-4 h-10 line-clamp-2">
                              {task.description || 'No description'}
                            </div>
                            <div className="flex items-center gap-3 pt-4 border-t border-slate-100">
                              <div className="flex-1">
                                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Assignee</div>
                                {task.assignedTo === '' ? (
                                  <div className="font-bold text-indigo-600 text-sm flex items-center gap-1">
                                    <Users className="w-4 h-4" />
                                    <span>{task.company} Team</span>
                                  </div>
                                ) : (
                                  <div 
                                    className="font-bold text-slate-700 text-sm hover:text-indigo-600 transition-colors cursor-pointer flex items-center gap-1 group"
                                    onClick={() => {
                                      const w = workers.find(w => w.uid === task.assignedTo);
                                      if (w) {
                                        setSelectedWorkerForTaskHistory(w);
                                        setIsTaskHistoryModalOpen(true);
                                      }
                                    }}
                                  >
                                    {worker?.name || 'Unknown User'}
                                    <ExternalLink className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                                  </div>
                                )}
                              </div>
                              <button 
                                onClick={() => {
                                  setSelectedTaskForView(task);
                                  setIsTaskViewModalOpen(true);
                                }}
                                className="px-4 py-2 bg-slate-50 text-slate-600 rounded-lg text-xs font-bold hover:bg-slate-100 transition-colors"
                              >
                                View Details
                              </button>
                              {canManageTasks && (
                                <button
                                  onClick={() => handleEditTask(task)}
                                  className="px-4 py-2 bg-indigo-50 text-indigo-600 rounded-lg text-xs font-bold hover:bg-indigo-100 transition-colors"
                                >
                                  Edit
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  onClick={() => handleDeleteTask(task.id)}
                                  className="px-4 py-2 bg-red-50 text-red-600 rounded-lg text-xs font-bold hover:bg-red-100 transition-colors"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    {tasks.filter(t => filterStatus === 'all' || t.status === filterStatus).length === 0 && (
                      <div className="col-span-full py-12 text-center text-slate-500 font-bold">
                        No tasks found.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : projectSubTab === 'gantt' ? (
              <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden bg-slate-50 p-3 sm:p-5 touch-pan">
                <div className="w-full max-w-full mx-auto">
                  <div className="flex items-center justify-between flex-wrap gap-3 mb-5">
                      <div className="flex items-center flex-wrap gap-3">
                        <div>
                          <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Project Timeline (Gantt Chart)</h3>
                          <div className="flex items-center gap-2">
                            <p className="text-slate-500 text-sm font-medium">Visualization of tasks over time and cross-worker assignment</p>
                            <span className="hidden lg:inline px-2 py-0.5 bg-cyan-50 border border-cyan-100 rounded text-[10px] font-black text-cyan-600 uppercase tracking-widest animate-fade-in">
                              Viewing: {format(ganttSelectedDate, 'MMMM yyyy')}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
                          <button 
                            onClick={() => setGanttOffset(prev => prev + 1)}
                            className="p-2 hover:bg-slate-50 text-slate-600 rounded-lg transition-colors border-r border-slate-100"
                            title="Go Back in Time"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button 
                            onClick={() => {
                              setGanttOffset(0);
                              setGanttSelectedDate(new Date());
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${ganttOffset === 0 && format(ganttSelectedDate, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd') ? 'bg-indigo-500 text-white shadow-lg' : 'bg-slate-50 text-slate-500 hover:text-slate-700'}`}
                          >
                            Today
                          </button>
                          <button 
                            onClick={() => setGanttOffset(prev => Math.max(-30, prev - 1))}
                            className="p-2 hover:bg-slate-50 text-slate-600 rounded-lg transition-colors border-l border-slate-100"
                            title="Go Forward in Time"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-sm ml-2">
                          <button 
                            onClick={() => setGanttZoom(prev => Math.max(0.5, prev - 0.1))}
                            className="p-2 hover:bg-slate-50 text-slate-600 rounded-lg transition-colors"
                            title="Zoom Out"
                          >
                            <Minimize2 className="w-4 h-4" />
                          </button>
                          <div className="px-2 text-[10px] font-black text-slate-400 uppercase">Zoom: {Math.round(ganttZoom * 100)}%</div>
                          <button 
                            onClick={() => setGanttZoom(prev => Math.min(2, prev + 0.1))}
                            className="p-2 hover:bg-slate-50 text-slate-600 rounded-lg transition-colors"
                            title="Zoom In"
                          >
                            <Maximize2 className="w-4 h-4" />
                          </button>
                          <div className="w-px h-4 bg-slate-200 mx-1" />
                          <button 
                            onClick={() => {
                              setIsGanttFitActive(!isGanttFitActive);
                              if (!isGanttFitActive) setGanttZoom(1);
                            }}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all ${isGanttFitActive ? 'bg-cyan-500 text-white shadow-lg' : 'bg-slate-50 text-slate-500 hover:text-slate-700'}`}
                          >
                            Fit Screen
                          </button>
                        </div>
                        <button
                          onClick={() => {
                            const project = PROJECTS.find(p => p.name === selectedCompanyDashboard);
                            if (project) handleAnalyzeProject(project);
                          }}
                          disabled={isAnalyzingProject}
                          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-black uppercase text-xs tracking-widest transition-all active:scale-95 shadow-lg ${
                            isAnalyzingProject ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-gradient-to-r from-indigo-600 to-cyan-500 text-white hover:shadow-indigo-200'
                          }`}
                        >
                          <Play className={`w-4 h-4 ${isAnalyzingProject ? 'animate-spin' : ''}`} />
                          {isAnalyzingProject ? 'Generating AI Strategic Summary...' : 'AI Strategic Summary'}
                        </button>
                        <div className="hidden sm:flex items-center gap-4 bg-white/50 backdrop-blur-md px-5 py-2.5 rounded-2xl border border-slate-200 shadow-sm shrink-0 font-mono">
                          <div className="flex items-center gap-2 text-slate-600 relative group cursor-pointer hover:bg-slate-100 px-3 py-1.5 rounded-xl transition-all">
                            <Calendar className="w-4 h-4" />
                            <input 
                              type="date"
                              value={format(ganttSelectedDate, 'yyyy-MM-dd')}
                              onChange={(e) => {
                                if (e.target.value) {
                                  setGanttSelectedDate(new Date(e.target.value));
                                  setGanttOffset(0);
                                }
                              }}
                              className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                            />
                            <span className="text-xs font-black uppercase">{format(ganttSelectedDate, 'PPP')}</span>
                          </div>
                          <div className="w-px h-5 bg-slate-200" />
                          <div className="flex items-center gap-2 text-cyan-600">
                            <Clock className="w-4 h-4" />
                            <span className="text-sm font-black">{format(now, 'HH:mm:ss')}</span>
                          </div>
                        </div>
                      </div>

                  </div>

                  <div className={`bg-slate-900 rounded-3xl border border-slate-800 shadow-2xl overflow-x-auto p-6 scroll-smooth touch-pan-x touch-pan-y`}>
                    <div className={`${isGanttFitActive ? 'w-full' : ''}`} style={{ minWidth: isGanttFitActive ? 'auto' : `${1200 * ganttZoom}px` }}>
                      {/* Gantt Legend */}
                      <div className="flex items-center gap-6 mb-8 px-6 py-4 bg-slate-800/50 rounded-2xl border border-slate-700/50 backdrop-blur-md">
                        <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 mr-2">Legend:</div>
                        <div className="flex items-center gap-2">
                          <div className="w-3.5 h-3.5 rounded-full bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.4)]"></div>
                          <span className="text-[10px] font-black text-slate-300 uppercase tracking-tight">Finished</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="w-3.5 h-3.5 rounded-full bg-yellow-400 shadow-[0_0_10px_rgba(250,204,21,0.4)]"></div>
                          <span className="text-[10px] font-black text-slate-300 uppercase tracking-tight">In Progress</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="w-3.5 h-3.5 rounded-full bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.4)] animate-pulse"></div>
                          <span className="text-[10px] font-black text-slate-300 uppercase tracking-tight">Overdue (Late)</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="w-3.5 h-3.5 rounded-full bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.4)]"></div>
                          <span className="text-[10px] font-black text-slate-300 uppercase tracking-tight">Issue / Hazard</span>
                        </div>
                        <div className="ml-auto flex items-center gap-4 border-l border-slate-700 pl-6">
                           <div className="flex items-center gap-1.5">
                             <div className="w-2 h-2 rounded-full bg-slate-600"></div>
                             <span className="text-[9px] font-bold text-slate-500 uppercase">Step Marker</span>
                           </div>
                        </div>
                      </div>

                      {/* Gantt Header */}
                      <div className={`grid border-b border-slate-800 pb-4 mb-6 ${isGanttFitActive ? 'grid-cols-[150px_1fr]' : 'grid-cols-[300px_1fr]'}`} style={{ columnGap: `${24 * ganttZoom}px` }}>
                        <div className="flex flex-col justify-end pl-4">
                          <div className="font-black text-[12px] text-cyan-400 uppercase tracking-[0.2em] self-start mb-1 shadow-cyan-900/20 drop-shadow-sm">
                            {format(ganttSelectedDate, 'MMMM yyyy')}
                          </div>
                          <div className="font-black text-[9px] text-slate-500 uppercase tracking-tighter opacity-70">Task & Project Timeline</div>
                        </div>
                        <div className="grid gap-0 relative" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
                          {Array.from({ length: 14 }).map((_, i) => {
                            const date = subDays(ganttSelectedDate, (3 + ganttOffset) - i);
                            const isToday = format(date, 'yyyy-MM-dd') === format(new Date(), 'yyyy-MM-dd');
                            const isFirstCol = i === 0;
                            const isNewMonth = date.getDate() === 1;
                            
                            return (
                              <div key={i} className={`text-center transition-all relative ${isToday ? 'scale-110 z-20' : ''}`}>
                                {(isFirstCol || isNewMonth) && (
                                  <div className="absolute -top-7 left-0 right-0 text-[9px] font-black text-cyan-500 uppercase tracking-[0.15em] whitespace-nowrap bg-slate-900/80 backdrop-blur-sm border border-slate-800 px-2 py-0.5 rounded-full z-10 shadow-lg">
                                    {format(date, 'MMMM')}
                                  </div>
                                )}
                                <div className={`font-black text-[9px] uppercase tracking-tighter mb-1 ${isToday ? 'text-cyan-400 font-black' : 'text-slate-500'}`}>
                                  {format(date, 'd')}
                                </div>
                                <div className={`text-[8px] font-bold uppercase tracking-widest transition-opacity ${isToday ? 'text-cyan-400 opacity-100' : 'text-slate-600 opacity-60'}`}>
                                  {format(date, 'EEE')}
                                </div>
                                {isToday && <div className="mt-1 h-1 w-full bg-cyan-400 rounded-full shadow-[0_0_10px_rgba(34,211,238,0.4)]"></div>}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Gantt Body */}
                      <div className="relative min-h-[400px]">
                        {/* Global Timeline Background Grid & Now Line */}
                        <div className={`absolute inset-0 grid pointer-events-none ${isGanttFitActive ? 'grid-cols-[150px_1fr]' : 'grid-cols-[300px_1fr]'}`} style={{ columnGap: `${24 * ganttZoom}px` }}>
                          <div className="border-r border-slate-800/50"></div>
                          <div className="relative h-full">
                            {/* Day Dividers */}
                            <div className="absolute inset-0 grid grid-cols-14 h-full">
                              {Array.from({ length: 14 }).map((_, i) => (
                                <div key={i} className="border-r border-slate-800/30 h-full"></div>
                              ))}
                            </div>
                            
                            {/* Now Line */}
                            {(() => {
                               const referenceDate = startOfDay(ganttSelectedDate);
                               const windowStart = subDays(referenceDate, 3 + ganttOffset);
                               const nowDiff = differenceInMinutes(now, windowStart) / (24 * 60);
                               const nowPos = (nowDiff / 14) * 100;
                               
                               if (nowPos >= 0 && nowPos <= 100) {
                                 return (
                                   <div 
                                     className="absolute top-0 bottom-0 w-px bg-cyan-400 z-30 shadow-[0_0_15px_rgba(34,211,238,0.6)]"
                                     style={{ left: `${nowPos}%` }}
                                   >
                                     <div className="absolute top-0 -translate-x-1/2 -top-4 bg-cyan-400 text-slate-900 text-[8px] font-black px-1.5 py-0.5 rounded shadow-lg whitespace-nowrap animate-pulse">
                                       NOW {format(now, 'HH:mm')}
                                     </div>
                                   </div>
                                 );
                               }
                               return null;
                            })()}
                          </div>
                        </div>

                        <div className="relative z-10 space-y-4">
                          {tasks
                          .sort((a, b) => {
                            if (sortBy === 'date') {
                              const dateA = new Date(a.date || a.createdAt).getTime();
                              const dateB = new Date(b.date || b.createdAt).getTime();
                              return sortOrder === 'asc' ? dateA - dateB : dateB - dateA;
                            } else {
                              const priorityWeight = { 'High': 3, 'Medium': 2, 'Low': 1 };
                              const weightA = priorityWeight[a.priority] || 0;
                              const weightB = priorityWeight[b.priority] || 0;
                              return sortOrder === 'asc' ? weightA - weightB : weightB - weightA;
                            }
                          })
                          .map(task => {
                          const referenceDate = startOfDay(ganttSelectedDate);
                          const windowStart = subDays(referenceDate, 3 + ganttOffset);
                          
                          const startDate = parseTaskTime(task.startTime, task.date);
                          const endDate = parseTaskTime(task.endTime, task.endDate || task.date);
                          const startDiff = differenceInMinutes(startDate, windowStart) / (24 * 60);
                          const endDiff = differenceInMinutes(endDate, windowStart) / (24 * 60);
                          
                          const leftPos = (startDiff / 14) * 100;
                          const rightPos = (endDiff / 14) * 100;
                          
                          const clampedLeft = Math.max(0, Math.min(100, leftPos));
                          const clampedRight = Math.max(0, Math.min(100, rightPos));
                          const clampedWidth = Math.max(1, clampedRight - clampedLeft);

                          const progress = task.steps && task.steps.length > 0 
                            ? Math.round((task.steps.filter(s => s.status === 'completed').length / task.steps.length) * 100)
                            : (task.status === 'completed' || task.status === 'verified' ? 100 : 0);

                          const hasIssues = task.steps?.some(s => s.situationStatus === 'HSE Issue' || s.situationStatus === 'Quality Issue');
                          
                          const overdueStep = task.steps?.find(s => {
                            if (s.status === 'completed') return false;
                            if (!s.forecastEndTime) return false;
                            const stepDateTime = new Date(`${s.forecastDate || task.date}T${s.forecastEndTime}`);
                            return stepDateTime < now;
                          });

                          const isOverdue = !!overdueStep;

                          if (rightPos < 0 || leftPos > 100) return null;

                          const getTaskColor = () => {
                            if (hasIssues) return 'bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.4)]';
                            if (isOverdue) return 'bg-orange-500 shadow-[0_0_15px_rgba(249,115,22,0.4)]';
                            if (task.status === 'completed' || task.status === 'verified') return 'bg-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.4)]';
                            if (task.status === 'rejected') return 'bg-rose-600 shadow-[0_0_15px_rgba(225,29,72,0.4)]';
                            if (task.status === 'in-progress') return 'bg-yellow-400 shadow-[0_0_20px_rgba(250,204,21,0.6)] text-slate-900 font-bold border-2 border-white/20 animate-pulse-slow';
                            return 'bg-slate-800 border-slate-700 text-slate-300';
                          };

                          return (
                            <div key={task.id} className={`grid items-start min-h-[100px] group border-b border-slate-800/50 last:border-0 hover:bg-slate-800/20 transition-all rounded-xl py-4 pr-4 ${isGanttFitActive ? 'grid-cols-[150px_1fr]' : 'grid-cols-[300px_1fr]'}`} style={{ columnGap: `${24 * ganttZoom}px` }}>
                                <div className="pl-4 border-l-4 border-cyan-500 py-2 relative">
                                  <div className="flex flex-col gap-1 mb-2 pr-4">
                                    <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{task.priority} Priority</div>
                                    <div className="text-sm font-black text-slate-200 truncate group-hover:text-cyan-400 transition-colors uppercase tracking-tight" title={task.title}>{task.title}</div>
                                    <div className="flex items-center gap-2 mt-1">
                                      <div className={`text-[9px] font-black px-1.5 py-0.5 rounded ${progress === 100 ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                                        {progress}%
                                      </div>
                                      <div className="text-[10px] text-slate-400 font-bold uppercase truncate">
                                        {task.assignedTo === '' ? `${task.company} Team` : workers.find(w => w.uid === task.assignedTo)?.name || 'Unassigned'}
                                      </div>
                                      {hasIssues && (
                                        <div className="flex items-center gap-1 bg-red-500/20 text-red-500 px-1.5 py-0.5 rounded text-[9px] font-black animate-pulse">
                                          <AlertTriangle className="w-2.5 h-2.5" />
                                          {task.steps?.reduce((acc, s) => acc + (s.situations?.length || 0), 0) || 1} ISSUES
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  
                                  {/* Step summary for sidebar */}
                                  <div className="flex flex-wrap gap-1 mt-3">
                                    {task.steps?.slice(0, 4).map((s, i) => (
                                      <div key={i} className={`w-1.5 h-1.5 rounded-full ${s.status === 'completed' ? 'bg-emerald-500' : s.status === 'in-progress' ? 'bg-yellow-400' : 'bg-slate-700'}`} />
                                    ))}
                                    {task.steps && task.steps.length > 4 && <span className="text-[8px] text-slate-600 font-black">+{task.steps.length - 4}</span>}
                                  </div>

                                  {/* Quick Actions */}
                                  <div className="flex items-center gap-2 mt-4 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button 
                                      onClick={() => handleEditTask(task)}
                                      className="text-[9px] font-black uppercase bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-lg hover:bg-slate-700 text-slate-300 flex items-center gap-1.5 shadow-xl transition-all hover:scale-105 active:scale-95"
                                    >
                                      <Calendar className="w-3 h-3 text-cyan-400" /> Reschedule
                                    </button>
                                    <button 
                                      onClick={async () => {
                                        setAnalyzingTaskId(task.id);
                                        setIsAnalyzing(true);
                                        try {
                                          const relatedFeedback = feedback.filter(f => f.taskId === task.id);
                                          const response = await fetch('/api/analyze-project', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ project: task, feedback: relatedFeedback })
                                          });
                                          const data = await response.json();
                                          if (data.analysis) {
                                            setAnalysisResult(data.analysis);
                                          } else {
                                            showToast(data.error || 'Analysis failed', 'error');
                                          }
                                        } catch (error) {
                                          showToast('Failed to connect to analysis service', 'error');
                                        } finally {
                                          setIsAnalyzing(false);
                                          setAnalyzingTaskId(null);
                                        }
                                      }}
                                      disabled={isAnalyzing}
                                      className="text-[9px] font-black uppercase bg-indigo-600 border border-indigo-500 px-3 py-1.5 rounded-lg hover:bg-indigo-700 text-white flex items-center gap-1.5 shadow-xl transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                      {isAnalyzing && analyzingTaskId === task.id ? (
                                        <Activity className="w-3 h-3 animate-pulse" />
                                      ) : (
                                        <TrendingUp className="w-3 h-3" />
                                      )}
                                      AI Analysis
                                    </button>
                                  </div>
                                </div>
                              
                              <div className="relative h-full flex flex-col justify-start">
                                {/* Main Task Bar Container */}
                                <div className="relative h-10 bg-slate-800/30 rounded-2xl overflow-hidden border border-slate-800 group/bar mx-2">
                                  {/* Base Task Duration Bar */}
                                  <motion.div 
                                    initial={{ opacity: 0, scaleX: 0 }}
                                    animate={{ opacity: 1, scaleX: 1 }}
                                    className={`absolute top-0 bottom-0 rounded-2xl cursor-pointer hover:scale-y-105 transition-all flex items-center px-6 z-10 ${getTaskColor()}`}
                                    style={{ left: `${clampedLeft}%`, width: `${clampedWidth}%`, transformOrigin: 'left' }}
                                    onClick={() => {
                                      setSelectedTaskForView(task);
                                      setIsTaskViewModalOpen(true);
                                    }}
                                  >
                                    <div className="flex items-center justify-between w-full relative z-20">
                                      <div className="flex items-center gap-2">
                                        <span className={`text-[10px] font-black truncate uppercase drop-shadow-md tracking-wider ${getTaskColor().includes('yellow-400') ? 'text-slate-900' : 'text-white'}`}>
                                          {task.status}
                                        </span>
                                        {isOverdue && <AlertTriangle className="w-3.5 h-3.5 text-white animate-bounce shrink-0" />}
                                      </div>
                                      <span className={`text-xs font-black drop-shadow-md ${getTaskColor().includes('yellow-400') ? 'text-slate-900' : 'text-white'}`}>{progress}%</span>
                                    </div>
                                    
                                    {/* INTERNAL PROGRESS & STATUS SEGMENTS */}
                                    <div className="absolute inset-0 flex">
                                      {task.steps && task.steps.length > 0 ? (
                                        task.steps.map((step, stepIdx) => (
                                          <div 
                                            key={stepIdx}
                                            style={{ width: `${100 / task.steps!.length}%` }}
                                            className={`h-full border-r border-black/10 last:border-r-0 ${
                                              step.status === 'completed' ? 'bg-black/10' :
                                              step.status === 'in-progress' ? 'bg-white/10' :
                                              'bg-transparent'
                                            }`}
                                          />
                                        ))
                                      ) : (
                                        <div 
                                          className="absolute top-0 left-0 bottom-0 pointer-events-none rounded-l-2xl opacity-20 bg-black/30"
                                          style={{ width: `${progress}%` }}
                                        />
                                      )}
                                    </div>
                                  </motion.div>
                                </div>

                                {/* Step Sequence & Date Adjusters Below Bar */}
                                {task.steps && task.steps.length > 0 && (
                                  <div className="mt-4 flex flex-wrap gap-2.5 px-4 overflow-x-auto pb-2">
                                    {task.steps.map((step, idx) => (
                                      <div 
                                        key={idx}
                                        className={`group/step-label relative flex items-center gap-2.5 p-1.5 px-3 rounded-2xl border transition-all hover:bg-slate-800/80 ${
                                          step.situationStatus && step.situationStatus !== 'Normal' ? 'bg-red-500/10 border-red-500/30 text-red-100' :
                                          step.status === 'completed' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100' :
                                          step.status === 'in-progress' ? 'bg-yellow-400/10 border-yellow-400/30 text-yellow-100' :
                                          'bg-slate-800/50 border-slate-700 text-slate-400'
                                        }`}
                                      >
                                        <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black shrink-0 ${
                                          step.status === 'completed' ? 'bg-emerald-500 text-white' :
                                          step.status === 'in-progress' ? 'bg-yellow-500 text-slate-900' :
                                          'bg-slate-700 text-slate-400'
                                        }`}>
                                          {idx + 1}
                                        </div>
                                        
                                        <div className="flex flex-col min-w-[80px]">
                                          <span className="text-[10px] font-black uppercase tracking-tight truncate max-w-[120px]">{step.name}</span>
                                          <div className="flex items-center gap-2 mt-0.5">
                                            {/* Step Status Adjuster */}
                                            <select 
                                              value={step.status}
                                              onChange={async (e) => {
                                                const newStatus = e.target.value as any;
                                                const updatedSteps = [...(task.steps || [])];
                                                updatedSteps[idx] = { ...step, status: newStatus };
                                                let updates: any = { steps: updatedSteps };
                                                
                                                if (newStatus === 'in-progress' && task.status === 'pending') {
                                                  updates.status = 'in-progress';
                                                }
                                                
                                                await updateDoc(doc(db, 'tasks', task.id), updates);
                                                showToast(`Step status updated`, 'success');
                                              }}
                                              className={`bg-transparent border-0 p-0 text-[10px] font-black uppercase outline-none cursor-pointer transition-colors ${
                                                step.status === 'completed' ? 'text-emerald-400' :
                                                step.status === 'in-progress' ? 'text-yellow-400' :
                                                'text-slate-500'
                                              }`}
                                            >
                                              <option value="pending" className="bg-slate-900 text-slate-400 font-bold uppercase">Pending</option>
                                              <option value="in-progress" className="bg-slate-900 text-yellow-400 font-bold uppercase">In Progress</option>
                                              <option value="completed" className="bg-slate-900 text-emerald-400 font-bold uppercase">Completed</option>
                                            </select>

                                            <div className="w-px h-2.5 bg-slate-700 mx-1" />

                                            {/* Step Date Adjuster */}
                                            <input 
                                              type="date"
                                              value={step.forecastDate || task.date}
                                              onChange={async (e) => {
                                                const newDate = e.target.value;
                                                const updatedSteps = [...(task.steps || [])];
                                                updatedSteps[idx] = { ...step, forecastDate: newDate };
                                                await updateDoc(doc(db, 'tasks', task.id), { steps: updatedSteps });
                                                showToast(`Step "${step.name}" date updated`, 'success');
                                              }}
                                              className="bg-transparent border-0 p-0 text-[9px] font-bold text-cyan-400/80 outline-none hover:text-cyan-300 transition-colors w-20 cursor-pointer"
                                            />
                                            <div className="flex items-center gap-1 text-[9px] font-bold text-slate-400">
                                              <Clock className="w-2.5 h-2.5" />
                                              <input
                                                type="time"
                                                value={step.forecastEndTime || ''}
                                                onChange={async (e) => {
                                                  const newTime = e.target.value;
                                                  const updatedSteps = [...(task.steps || [])];
                                                  updatedSteps[idx] = { ...step, forecastEndTime: newTime };
                                                  await updateDoc(doc(db, 'tasks', task.id), { steps: updatedSteps });
                                                  showToast(`Step "${step.name}" time updated`, 'success');
                                                }}
                                                className="bg-transparent border-0 p-0 text-[9px] font-bold text-slate-400 outline-none hover:text-slate-300 transition-colors w-12 cursor-pointer"
                                              />
                                            </div>
                                          </div>
                                        </div>

                                        <button 
                                          onClick={() => {
                                            setSelectedTaskForView(task);
                                            setIsTaskViewModalOpen(true);
                                          }}
                                          className="opacity-0 group-hover/step-label:opacity-100 p-1 hover:bg-white/10 rounded-lg transition-all"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                        </button>

                                        {step.situationStatus && step.situationStatus !== 'Normal' && (
                                          <AlertTriangle className="w-3 h-3 text-red-500 animate-pulse ml-1" />
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
              <>
                {/* Task List */}
                <div className={`flex-1 min-w-0 w-full border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 overflow-y-auto p-3 sm:p-5 flex flex-col transition-all duration-300 ${!isMapFullscreen && !isMapClosed && !isMapMinimized ? 'lg:max-w-[420px] xl:max-w-[500px]' : ''}`}>
                  <div className="w-full max-w-full mx-auto">
                    <div className="flex items-center justify-between mb-5">
                      <div>
                        <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Project Status & Monitoring</h3>
                        <p className="text-slate-500 text-sm font-medium">Real-time safety monitoring and task tracking</p>
                      </div>
                      {canManageTasks && (
                        <button 
                          onClick={() => setIsSoloModalOpen(true)}
                          className="flex items-center justify-center w-10 h-10 bg-cyan-500 text-white rounded-xl hover:bg-cyan-600 shadow-lg shadow-cyan-100 transition-all transform active:scale-95 font-bold"
                          title="New Project Assignment"
                        >
                          <Plus className="w-5 h-5" />
                        </button>
                      )}
                    </div>
                    
                    <div className="grid grid-cols-1 gap-4">
                      {workers.filter(w => w.status !== 'offline').length === 0 ? (
                        <div className="col-span-full bg-white border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center">
                          <Users className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                          <p className="text-slate-500 font-bold">No workers currently active.</p>
                          <p className="text-slate-400 text-sm mt-1">Assign a new task to get started.</p>
                        </div>
                      ) : (
                        workers.filter(w => w.status !== 'offline' || tasks.some(t => t.assignedTo === w.uid && (t.status === 'in-progress' || t.status === 'pending'))).map(worker => {
                          const workerTask = tasks.find(t => t.assignedTo === worker.uid && (t.status === 'in-progress' || t.status === 'pending'));

                      return (
                        <div key={worker.uid} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
                          <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 font-bold">
                                {worker.name.substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900 block">{worker.name}</span>
                                  {worker.role === 'third-party' && (
                                    <span className="text-[8px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full font-black uppercase tracking-tighter border border-amber-200">3rd Party</span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">{worker.position || 'Field Worker'}</span>
                                  <button
                                    onClick={() => {
                                      setSelectedWorkerForTaskHistory(worker);
                                      fetchTaskHistory(worker.uid);
                                      setIsTaskHistoryModalOpen(true);
                                    }}
                                    className="text-[10px] text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 font-bold uppercase tracking-wider flex items-center gap-1 transition-colors rounded px-1.5 py-0.5 -ml-1 border border-transparent hover:border-indigo-100"
                                  >
                                    <History className="w-3 h-3" /> View History
                                  </button>
                                </div>
                              </div>
                            </div>
                            <span className={`text-[10px] px-3 py-1 rounded-full font-black uppercase tracking-wider ${
                              worker.status === 'working' ? 'bg-emerald-100 text-emerald-700' :
                              worker.status === 'break' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'
                            }`}>
                              {worker.status}
                            </span>
                          </div>
                          {workerTask && (
                            <div className="mt-4 pt-4 border-t border-slate-100">
                              <div className="flex items-center justify-between mb-3">
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <p className="text-sm font-bold text-slate-800 truncate">{workerTask.title}</p>
                                  {workerTask.isSoloTask && (
                                    <span className="text-[9px] bg-cyan-100 text-cyan-700 px-2 py-0.5 rounded-full font-black uppercase shrink-0">Solo</span>
                                  )}
                                </div>
                                <span className={`text-[9px] px-2 py-0.5 rounded-full font-black uppercase shrink-0 ${
                                  workerTask.priority === 'High' ? 'bg-red-100 text-red-700' :
                                  workerTask.priority === 'Medium' ? 'bg-amber-100 text-amber-700' :
                                  'bg-slate-100 text-slate-700'
                                }`}>
                                  {workerTask.priority}
                                </span>
                              </div>
                              
                              {workerTask.isSoloTask && (
                                <div className="flex flex-col gap-2 mb-4">
                                  <div className="flex gap-1.5">
                                    <div className={`flex-1 h-1.5 rounded-full ${workerTask.lifesavingRulesChecked ? 'bg-emerald-500' : 'bg-slate-200'}`} title="9 Lifesaving Rules Checked" />
                                    <div className={`flex-1 h-1.5 rounded-full ${workerTask.methodVerified ? 'bg-emerald-500' : 'bg-slate-200'}`} title="Method Verified" />
                                  </div>
                                  {workerTask.checkedRules && workerTask.checkedRules.length > 0 && (
                                    <div className="flex flex-wrap gap-1">
                                      {LIFESAVING_RULES.filter(r => workerTask.checkedRules?.includes(r.id)).slice(0, 3).map(rule => (
                                        <span key={rule.id} className="text-[7px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded font-bold uppercase" title={workerTask.ruleComments?.[rule.id] || rule.detail}>
                                          {rule.label.split(' ')[0]}...
                                        </span>
                                      ))}
                                      {workerTask.checkedRules.length > 3 && (
                                        <span className="text-[7px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded font-bold uppercase">
                                          +{workerTask.checkedRules.length - 3} More
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
                                <div className={`text-xs flex items-center gap-1.5 font-bold ${
                                  workerTask.endDate && workerTask.endTime && new Date() > parseTaskTime(workerTask.endTime, workerTask.endDate)
                                    ? 'text-red-500 animate-pulse'
                                    : 'text-slate-500'
                                }`}>
                                  <Clock className="w-4 h-4" /> 
                                  {workerTask.endDate ? `Due: ${format(parseTaskTime(workerTask.endTime || '23:59', workerTask.endDate), 'PPp')}` : 'No deadline'}
                                </div>
                                <div className="flex items-center gap-3">
                                  {workerTask.startTime && (
                                    <span className="text-xs text-slate-400 font-medium">
                                      Started: {format(parseTaskTime(workerTask.startTime, workerTask.date), 'HH:mm')}
                                    </span>
                                  )}
                                  <button
                                    onClick={() => {
                                      setSelectedTaskForView(workerTask);
                                      setIsTaskViewModalOpen(true);
                                    }}
                                    className="px-3 py-1 bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded-lg text-xs font-bold transition-colors"
                                  >
                                    View Work Order
                                  </button>
                                  <button
                                    onClick={() => setTaskToComplete(workerTask.id)}
                                    className="px-3 py-1 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 rounded-lg text-xs font-bold transition-colors"
                                  >
                                    Mark Completed
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Floating Draggable Map */}
            {!isMapClosed && (
              <motion.div 
                drag={!isMapFullscreen && isMapMinimized}
                dragMomentum={false}
                animate={{ 
                  x: isMapFullscreen ? 0 : undefined, 
                  y: isMapFullscreen ? 0 : undefined 
                }}
                className={`bg-white shadow-2xl border border-slate-200 overflow-hidden z-[100] flex flex-col transition-all duration-300 ${
                  isMapFullscreen 
                    ? 'fixed inset-4 w-auto h-auto rounded-2xl' 
                    : isMapMinimized 
                      ? 'fixed bottom-4 right-4 top-auto left-auto w-64 h-10 rounded-2xl' 
                      : 'relative flex-1 min-w-0 min-h-[320px] lg:min-h-0 lg:m-3 m-2 rounded-2xl shadow-sm'
                }`}
                initial={{ x: 0, y: 0 }}
              >
                {/* Drag Handle */}
                <div 
                  className={`h-10 bg-slate-800 flex items-center justify-between px-4 shrink-0 touch-none ${isMapFullscreen ? 'cursor-default' : 'cursor-move'}`}
                >
                  <div className="flex items-center gap-2">
                    <MapIcon className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-bold text-white uppercase tracking-wider">Live Worker Map</span>
                    {!isMapMinimized && (
                      <div className="flex items-center gap-2 ml-4">
                        <button 
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            if (isDrawing) {
                              if (currentPolygon.length > 2) {
                                const name = prompt("Enter Zone Name:", `Zone ${workZones.length + 1}`);
                                const description = prompt("Enter Zone Purpose/Risks:", "Standard work zone area.");
                                if (name) {
                                  addDoc(collection(db, 'workZones'), { 
                                    name, 
                                    description: description || undefined,
                                    points: currentPolygon,
                                    createdAt: new Date().toISOString()
                                  }).catch(e => handleFirestoreError(e, OperationType.CREATE, 'workZones'));
                                }
                              }
                              setIsDrawing(false);
                              setCurrentPolygon([]);
                            } else {
                              setIsDrawing(true);
                            }
                          }}
                          className={`px-2 py-1 rounded text-xs font-bold ${isDrawing ? 'bg-red-500 text-white' : 'bg-slate-700 text-slate-300 hover:bg-slate-600'}`}
                        >
                          {isDrawing ? 'Finish Zone' : 'Draw Zone'}
                        </button>
                        {isDrawing && (
                          <button 
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => {
                              setIsDrawing(false);
                              setCurrentPolygon([]);
                            }}
                            className="px-2 py-1 bg-slate-700 text-slate-300 hover:bg-slate-600 rounded text-xs font-bold"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-2 px-3 py-1 bg-slate-800 rounded-lg border border-slate-700 mr-2">
                      <div className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" />
                      <span className="text-[10px] font-black text-cyan-500 uppercase tracking-widest">
                        Heartbeat: {heartbeatCountdown}s ({heartbeatCount})
                      </span>
                      <button 
                        onClick={() => setHeartbeatCountdown(10)}
                        className="ml-1 p-1 hover:bg-slate-700 rounded text-slate-400 hover:text-cyan-400 transition-all"
                        title="Manual Heartbeat Refresh"
                      >
                        <Zap className="w-3 h-3" />
                      </button>
                    </div>
                    <button 
                      onClick={() => setIsMapMinimized(!isMapMinimized)}
                      className="p-1 hover:bg-slate-700 rounded transition-colors text-slate-400 hover:text-white"
                      title={isMapMinimized ? "Restore" : "Minimize"}
                    >
                      <Minimize2 className="w-3.5 h-3.5" />
                    </button>
                    <button 
                      onClick={() => {
                        setIsMapFullscreen(!isMapFullscreen);
                        setIsMapMinimized(false);
                      }}
                      className="p-1 hover:bg-slate-700 rounded transition-colors text-slate-400 hover:text-white"
                      title={isMapFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    <button 
                      onClick={() => setIsMapClosed(true)}
                      className="p-1 hover:bg-red-500/20 rounded transition-colors text-slate-400 hover:text-red-400"
                      title="Close"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {!isMapMinimized && (
                  <div 
                    className="flex-1 relative"
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                <MapContainer 
                  center={[37.42, -122.08]} 
                  zoom={13} 
                  style={{ height: '100%', width: '100%' }}
                  dragging={true}
                  scrollWheelZoom={true}
                  doubleClickZoom={true}
                  touchZoom={true}
                >
                  <MapUpdater workers={workers} isFullscreen={isMapFullscreen} isMinimized={isMapMinimized} />
                  <MapResizer isFullscreen={isMapFullscreen} isMinimized={isMapMinimized} />
                  <LocateControl />
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <MapDrawingTool 
                    isDrawing={isDrawing} 
                    onAddPoint={(p) => setCurrentPolygon(prev => [...prev, p])} 
                  />
                  {workZones.map(zone => (
                    <Polygon 
                      key={zone.id} 
                      positions={zone.points} 
                      pathOptions={{ color: 'blue', fillColor: 'blue', fillOpacity: 0.2 }}
                    >
                      <Popup>{zone.name}</Popup>
                    </Polygon>
                  ))}
                  {currentPolygon.length > 0 && (
                    <Polyline 
                      positions={currentPolygon} 
                      pathOptions={{ color: 'red', dashArray: '5, 10' }} 
                    />
                  )}
                  {workers.filter(w => w.location).map(worker => {
                    const workerTask = tasks.find(t => t.assignedTo === worker.uid && t.status === 'in-progress');
                    const path = workerPaths[worker.uid] || [];
                    
                    return (
                      <React.Fragment key={worker.uid}>
                        {path.length > 1 && (
                          <Polyline 
                            positions={path}
                            pathOptions={{ color: '#4f46e5', weight: 3, opacity: 0.5, lineCap: 'round' }}
                          />
                        )}
                        <Marker position={[worker.location!.lat, worker.location!.lng]}>
                          <Popup>
                            <div className="p-2 min-w-[200px]">
                              <div className="flex items-center gap-2 mb-2">
                                <div className={`w-2 h-2 rounded-full ${
                                  worker.status === 'working' ? 'bg-emerald-500' :
                                  worker.status === 'break' ? 'bg-amber-500' :
                                  worker.status === 'emergency' ? 'bg-red-500 animate-pulse' : 'bg-slate-400'
                                }`} />
                                <span className="font-bold text-slate-900">{worker.name}</span>
                                <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ml-auto ${
                                  worker.status === 'working' ? 'bg-emerald-100 text-emerald-700' :
                                  worker.status === 'break' ? 'bg-amber-100 text-amber-700' :
                                  worker.status === 'emergency' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {worker.status || 'Offline'}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 mb-2">{worker.position || 'Worker'}</p>
                              
                              {workerTask && (
                                <div className="mb-3 p-2 bg-slate-50 rounded-lg border border-slate-200">
                                  <div className="text-[10px] font-bold text-slate-400 uppercase mb-1">Current Task</div>
                                  <div className="text-xs font-bold text-slate-800">{workerTask.title}</div>
                                </div>
                              )}
                              
                              {workerTask?.isSoloTask && (
                                <div className="mb-3 p-3 bg-cyan-50 rounded-xl border border-cyan-100">
                                  <div className="flex items-center gap-1.5 text-[10px] font-black text-cyan-700 uppercase mb-2">
                                    <Shield className="w-3.5 h-3.5" /> Solo Safety Verified
                                  </div>
                                  <div className="space-y-2">
                                    {LIFESAVING_RULES.filter(r => workerTask.checkedRules?.includes(r.id)).map(rule => (
                                      <div key={rule.id} className="bg-white/60 p-1.5 rounded border border-cyan-200/50">
                                        <p className="text-[9px] font-bold text-cyan-800">{rule.label}</p>
                                        <p className="text-[8px] text-cyan-600 leading-tight mt-0.5">
                                          {workerTask.ruleComments?.[rule.id] || rule.detail}
                                        </p>
                                      </div>
                                    ))}
                                    {(!workerTask.checkedRules || workerTask.checkedRules.length === 0) && (
                                      <p className="text-[10px] text-cyan-600 font-medium">Rules & Method accepted at checkpoint.</p>
                                    )}
                                  </div>
                                </div>
                              )}

                              <div className="space-y-1 mb-3">
                                {worker.location?.heading !== null && worker.location?.heading !== undefined && (
                                  <div className="flex items-center gap-1 text-xs text-slate-600">
                                    <Navigation className="w-3 h-3" style={{ transform: `rotate(${worker.location.heading}deg)` }} />
                                    <span>Heading: {Math.round(worker.location.heading)}°</span>
                                  </div>
                                )}
                                <div className="flex items-center gap-1 text-xs text-slate-600">
                                  <Clock className="w-3 h-3" />
                                  <span>Last update: {worker.lastHeartbeat ? format(new Date(worker.lastHeartbeat), 'HH:mm:ss') : 'N/A'}</span>
                                </div>
                                {worker.steps !== undefined && (
                                  <div className="flex items-center gap-1 text-xs text-indigo-600 font-bold">
                                    <Footprints className="w-3 h-3" />
                                    <span>Steps: {worker.steps.toLocaleString()}</span>
                                  </div>
                                )}
                              </div>

                              <button 
                                onClick={() => {
                                  setSelectedTaskForView(workerTask);
                                  setIsTaskViewModalOpen(true);
                                }}
                                className="flex items-center justify-center gap-2 w-full bg-indigo-50 hover:bg-indigo-100 text-indigo-700 py-1.5 rounded-md text-xs font-bold transition-colors mb-2"
                              >
                                <ClipboardList className="w-3 h-3" /> View Work Order
                              </button>
                              <a 
                                href={`https://www.google.com/maps/search/?api=1&query=${worker.location!.lat},${worker.location!.lng}`}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center justify-center gap-2 w-full bg-slate-100 hover:bg-slate-200 text-slate-700 py-1.5 rounded-md text-xs font-medium transition-colors"
                              >
                                <ExternalLink className="w-3 h-3" /> View on Google Maps
                              </a>
                            </div>
                          </Popup>
                        </Marker>
                        
                        {workerTask?.isSoloTask && workerTask.acceptanceLocation && (
                          <>
                            <Marker 
                              position={[workerTask.acceptanceLocation.lat, workerTask.acceptanceLocation.lng]}
                              icon={L.divIcon({
                                className: 'custom-div-icon',
                                html: `<div class="w-6 h-6 bg-amber-500 rounded-full border-2 border-white shadow-lg flex items-center justify-center text-white"><svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></div>`,
                                iconSize: [24, 24],
                                iconAnchor: [12, 12]
                              })}
                            >
                              <Popup>
                                <div className="p-2">
                                  <p className="text-[10px] font-black text-amber-600 uppercase mb-1">Safety Checkpoint</p>
                                  <p className="text-xs font-bold text-slate-800">Rules Accepted Here</p>
                                  <p className="text-[10px] text-slate-500 mt-1">{format(new Date(workerTask.createdAt), 'HH:mm:ss')}</p>
                                </div>
                              </Popup>
                            </Marker>
                            <Polyline 
                              positions={[
                                [workerTask.acceptanceLocation.lat, workerTask.acceptanceLocation.lng],
                                [worker.location!.lat, worker.location!.lng]
                              ]}
                              color="#f59e0b"
                              dashArray="5, 10"
                              weight={2}
                            />
                          </>
                        )}
                      </React.Fragment>
                    );
                  })}
                </MapContainer>
                
                {/* Real-time Indicator Overlay */}
                <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[1000] pointer-events-none">
                  <div className="bg-slate-900/80 backdrop-blur-md px-4 py-1.5 rounded-full border border-white/10 flex items-center gap-2 shadow-2xl">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-[10px] font-bold text-white uppercase tracking-widest">Live Real-time Feed</span>
                  </div>
                </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* Re-open Map Button if closed */}
            {isMapClosed && (
              <button 
                onClick={() => setIsMapClosed(false)}
                className="absolute bottom-4 right-4 bg-slate-800 text-white p-3 rounded-full shadow-lg hover:bg-slate-700 transition-all z-[100] flex items-center gap-2"
              >
                <MapIcon className="w-5 h-5" />
                <span className="text-xs font-bold uppercase tracking-wider pr-2">Open Map</span>
              </button>
            )}
              </>
            )}
          </div>
        ) : activeTab === 'Company Dashboards' ? (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50">
            <div className="w-full max-w-full mx-auto space-y-5">
              
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl shadow-sm border border-slate-200">
                <div className="flex bg-slate-100 p-1 rounded-xl w-full sm:w-auto overflow-x-auto custom-scrollbar">
                  {(appUser?.role === 'admin' ? COMPANIES : (appUser?.company ? [appUser.company] : [])).map(company => (
                    <button
                      key={company}
                      onClick={() => setSelectedCompanyDashboard(company)}
                      className={`px-6 py-2.5 rounded-lg text-sm font-bold transition-all whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-indigo-500 ${selectedCompanyDashboard === company ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      {company}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-4">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as any)}
                    className="border border-slate-200 rounded-xl px-4 py-2 font-bold text-sm bg-white"
                  >
                    <option value="date">Sort by Due Date</option>
                    <option value="priority">Sort by Priority</option>
                  </select>
                  <button
                    onClick={() => setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')}
                    className="border border-slate-200 rounded-xl px-4 py-2 font-bold text-sm bg-white hover:bg-slate-50 transition-colors flex items-center gap-2"
                  >
                    <TrendingUp className={`w-4 h-4 ${sortOrder === 'desc' ? 'rotate-180' : ''} transition-transform`} />
                    {sortOrder === 'asc' ? 'Asc' : 'Desc'}
                  </button>
                  <div className="flex items-center gap-2 text-sm bg-indigo-50 px-4 py-2 rounded-xl border border-indigo-100">
                    <Building2 className="w-5 h-5 text-indigo-600" />
                    <span className="font-bold text-indigo-900">{selectedCompanyDashboard} Dashboard</span>
                  </div>
                </div>
              </div>

              {/* Stats / Overview */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between relative overflow-hidden group hover:border-indigo-200 transition-colors">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-50 rounded-bl-full -mr-4 -mt-4 transition-transform group-hover:scale-110" />
                  <div className="relative z-10">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Company Workforce</p>
                    <p className="text-3xl font-black text-slate-800">{workers.filter(w => w.company === selectedCompanyDashboard).length}</p>
                  </div>
                  <div className="relative z-10 w-12 h-12 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shadow-inner">
                    <Users className="w-6 h-6" />
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between relative overflow-hidden group hover:border-orange-200 transition-colors">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-orange-50 rounded-bl-full -mr-4 -mt-4 transition-transform group-hover:scale-110" />
                  <div className="relative z-10">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Active Work Orders</p>
                    <p className="text-3xl font-black text-slate-800">{tasks.filter(t => (t.company === selectedCompanyDashboard || workers.find(w => w.uid === t.assignedTo)?.company === selectedCompanyDashboard) && t.status === 'in-progress').length}</p>
                  </div>
                  <div className="relative z-10 w-12 h-12 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shadow-inner">
                    <Activity className="w-6 h-6" />
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between relative overflow-hidden group hover:border-emerald-200 transition-colors">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-50 rounded-bl-full -mr-4 -mt-4 transition-transform group-hover:scale-110" />
                  <div className="relative z-10">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Completed Tasks</p>
                    <p className="text-3xl font-black text-slate-800">{tasks.filter(t => (t.company === selectedCompanyDashboard || workers.find(w => w.uid === t.assignedTo)?.company === selectedCompanyDashboard) && t.status === 'completed').length}</p>
                  </div>
                  <div className="relative z-10 w-12 h-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-inner">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                </div>
              </div>

              {/* Task Details table */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 bg-slate-50/50 flex items-center justify-between">
                  <h3 className="font-bold text-slate-800 flex items-center gap-2">
                    <ClipboardList className="w-5 h-5 text-slate-400" />
                    Work Order Task Details
                  </h3>
                  <span className="text-xs font-bold text-slate-500 bg-white px-3 py-1 rounded-full border border-slate-200 shadow-sm">
                    {tasks.filter(t => t.company === selectedCompanyDashboard || workers.find(w => w.uid === t.assignedTo)?.company === selectedCompanyDashboard).length} Total Tasks
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-white border-b border-slate-200">
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest hidden md:table-cell">Due Date</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Work Order</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Priority</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Assigned Worker</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                        <th className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {tasks
                        .filter(t => t.company === selectedCompanyDashboard || workers.find(w => w.uid === t.assignedTo)?.company === selectedCompanyDashboard)
                        .sort((a, b) => {
                          if (sortBy === 'date') {
                            const dateA = new Date(a.date || a.createdAt).getTime();
                            const dateB = new Date(b.date || b.createdAt).getTime();
                            return sortOrder === 'asc' ? dateA - dateB : dateB - dateA;
                          } else {
                            const priorityWeight = { 'High': 3, 'Medium': 2, 'Low': 1 };
                            const weightA = priorityWeight[a.priority] || 0;
                            const weightB = priorityWeight[b.priority] || 0;
                            return sortOrder === 'asc' ? weightA - weightB : weightB - weightA;
                          }
                        })
                        .map(task => {
                          const worker = workers.find(w => w.uid === task.assignedTo);
                          return (
                            <tr key={task.id} className="hover:bg-slate-50/80 transition-colors group">
                              <td className="px-6 py-4 hidden md:table-cell">
                                <div className="text-xs font-bold text-slate-700 bg-slate-100 px-2 py-1 rounded w-fit">{task.date || safeFormat(task.createdAt, 'yyyy-MM-dd')}</div>
                                <div className="text-[10px] text-slate-400 font-bold mt-1.5 flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {safeFormat(task.createdAt, 'HH:mm')}
                                </div>
                              </td>
                              <td className="px-6 py-4">
                                <div className="font-bold text-slate-800 text-sm">{task.title}</div>
                                {task.description && (
                                  <div className="text-xs text-slate-500 max-w-xs truncate mt-1">{task.description}</div>
                                )}
                              </td>
                              <td className="px-6 py-4">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded uppercase tracking-tighter border ${
                                  task.priority === 'High' ? 'bg-red-50 text-red-700 border-red-100' :
                                  task.priority === 'Medium' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                                  'bg-slate-50 text-slate-600 border-slate-100'
                                }`}>
                                  {task.priority}
                                </span>
                              </td>
                              <td className="px-6 py-4">
                                {worker ? (
                                  <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-full bg-indigo-50 border border-indigo-100 flex items-center justify-center shrink-0">
                                      <User className="w-4 h-4 text-indigo-500" />
                                    </div>
                                    <div>
                                      <span className="text-xs font-bold text-slate-700 block">{worker.name}</span>
                                      {worker.position && <span className="text-[10px] text-slate-500 font-medium">{worker.position}</span>}
                                    </div>
                                  </div>
                                ) : task.assignedTo === '' ? (
                                  <span className="text-xs font-bold text-indigo-600 italic bg-indigo-50 border border-indigo-100 px-2 py-1 rounded inline-flex items-center gap-1.5">
                                    <Users className="w-3 h-3" /> All {task.company} Employees
                                  </span>
                                ) : (
                                  <span className="text-xs font-bold text-slate-400 italic bg-slate-50 px-2 py-1 rounded inline-flex items-center gap-1.5">
                                    <AlertTriangle className="w-3 h-3" /> Unassigned
                                  </span>
                                )}
                              </td>
                              <td className="px-6 py-4">
                                <span className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-widest inline-flex items-center gap-1.5 shadow-sm ${
                                  task.status === 'completed' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                  task.status === 'verified' ? 'bg-cyan-50 text-cyan-700 border border-cyan-200' :
                                  task.status === 'rejected' ? 'bg-red-50 text-red-700 border border-red-200' :
                                  task.status === 'in-progress' ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' :
                                  'bg-white text-slate-600 border border-slate-300'
                                }`}>
                                  {task.status === 'completed' && <CheckCircle2 className="w-3 h-3" />}
                                  {task.status === 'in-progress' && <Activity className="w-3 h-3" />}
                                  {task.status.replace('-', ' ')}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-right">
                                <button
                                  onClick={() => {
                                    setSelectedTaskForView(task);
                                    setIsTaskViewModalOpen(true);
                                  }}
                                  className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-all border border-transparent hover:border-indigo-100 group-hover:shadow-sm"
                                  title="View Details"
                                >
                                  <ExternalLink className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          );
                      })}
                      {tasks.filter(t => t.company === selectedCompanyDashboard || workers.find(w => w.uid === t.assignedTo)?.company === selectedCompanyDashboard).length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-16 text-center bg-slate-50/50">
                            <div className="inline-flex justify-center items-center w-16 h-16 rounded-full bg-white shadow-sm border border-slate-100 mb-4">
                              <Building2 className="w-8 h-8 text-slate-300" />
                            </div>
                            <h3 className="text-slate-700 font-bold mb-1">No Active Tasks</h3>
                            <p className="text-slate-500 font-medium text-sm max-w-sm mx-auto">There are currently no tasks or work orders assigned to {selectedCompanyDashboard}.</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

        ) : activeTab === 'QHSE Feedback' ? (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50 touch-pan">
            <div className="w-full max-w-full mx-auto">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
                <div>
                  <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">QHSE Feedback & Reports</h2>
                  <p className="text-slate-500 text-sm font-medium">Review reports from contractors and follow up for prevention and mitigation</p>
                </div>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[640px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Report Info</th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Description & Need</th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-4 text-[10px] font-black text-slate-500 uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {feedback.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-6 py-12 text-center text-slate-500 font-medium bg-slate-50/10">
                           <Shield className="w-12 h-12 text-slate-200 mx-auto mb-4" />
                           No QHSE Feedback submitted yet.
                        </td>
                      </tr>
                    ) : (
                      feedback.map((f) => (
                        <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className={`p-2 rounded-lg ${
                                f.type === 'safety' ? 'bg-red-50 text-red-600' :
                                f.type === 'equipment' ? 'bg-amber-50 text-amber-600' :
                                f.type === 'process' ? 'bg-indigo-50 text-indigo-600' :
                                'bg-slate-50 text-slate-600'
                              }`}>
                                {f.type === 'safety' ? <Shield className="w-4 h-4" /> :
                                 f.type === 'equipment' ? <Wrench className="w-4 h-4" /> :
                                 f.type === 'process' ? <Activity className="w-4 h-4" /> :
                                 <MessageSquare className="w-4 h-4" />}
                              </div>
                              <div>
                                <p className="text-sm font-bold text-slate-700">{f.userName}</p>
                                <p className="text-[10px] text-slate-400 font-bold uppercase">{f.company || 'Direct'} • {format(new Date(f.createdAt), 'MMM d, HH:mm')}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <p className="text-sm text-slate-600 font-medium max-w-md whitespace-pre-wrap">{f.description}</p>
                            <div className="flex flex-wrap gap-2 mt-1.5">
                              <span className="text-[10px] font-black text-indigo-600 uppercase tracking-widest bg-indigo-50 px-2 py-0.5 rounded inline-block">
                                {f.type} report
                              </span>
                              {f.targetUserName && (
                                <span className="text-[10px] font-black text-purple-700 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded inline-block">
                                  To: {f.targetUserName}
                                </span>
                              )}
                              {f.assetName && (
                                <span className="text-[10px] font-black text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded inline-block">
                                  Item: {f.assetName}
                                </span>
                              )}
                              {f.taskTitle && (
                                <span className="text-[10px] font-black text-emerald-600 uppercase tracking-widest bg-emerald-50 px-2 py-0.5 rounded inline-block flex items-center gap-1">
                                  <Briefcase className="w-3 h-3" />
                                  Project: {f.taskTitle}
                                </span>
                              )}
                            </div>
                            {f.supervisorReply && (
                              <div className="mt-2 p-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-xs text-indigo-950 max-w-md">
                                <span className="text-[9px] font-black uppercase text-indigo-700 block">
                                  Reply by {f.repliedByName || 'Supervisor'}:
                                </span>
                                <span className="font-medium">{f.supervisorReply}</span>
                              </div>
                            )}
                            <div className="mt-2 flex items-center gap-1.5 max-w-md">
                              <input
                                type="text"
                                placeholder={f.supervisorReply ? 'Update reply to worker...' : 'Reply back to worker...'}
                                value={supervisorReplyDrafts[f.id] || ''}
                                onChange={(e) => setSupervisorReplyDrafts(prev => ({ ...prev, [f.id]: e.target.value }))}
                                className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              <button
                                type="button"
                                disabled={sendingFeedbackReplyId === f.id || !(supervisorReplyDrafts[f.id] || '').trim()}
                                onClick={() => handleReplyToFeedback(f.id)}
                                className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black uppercase rounded-lg disabled:opacity-50 cursor-pointer"
                              >
                                {sendingFeedbackReplyId === f.id ? '...' : 'Reply'}
                              </button>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-tighter ${
                              f.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' :
                              f.status === 'reviewed' ? 'bg-blue-100 text-blue-700' :
                              'bg-amber-100 text-amber-700 animate-pulse'
                            }`}>
                              {f.status}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              {f.status === 'pending' && (
                                <button 
                                  onClick={() => handleUpdateFeedbackStatus(f.id, 'reviewed')}
                                  className="px-3 py-1.5 bg-blue-600 text-white text-[10px] font-black uppercase rounded-lg hover:bg-blue-700 transition-all active:scale-95"
                                >
                                  Mark Reviewed
                                </button>
                              )}
                              {f.status === 'reviewed' && (
                                <button 
                                  onClick={() => handleUpdateFeedbackStatus(f.id, 'resolved')}
                                  className="px-3 py-1.5 bg-emerald-600 text-white text-[10px] font-black uppercase rounded-lg hover:bg-emerald-700 transition-all active:scale-95"
                                >
                                  Mark Resolved
                                </button>
                              )}
                              {f.status === 'resolved' && (
                                <div className="text-emerald-500">
                                  <CheckCircle2 className="w-5 h-5" />
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : activeTab === 'Reports' ? (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden bg-slate-50 p-3 sm:p-5 touch-pan">
            <div className="w-full max-w-full mx-auto space-y-6">
              {/* Performance Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <div className="p-2 bg-blue-50 rounded-lg">
                      <Activity className="w-6 h-6 text-blue-600" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Weekly Output</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900">{weeklyTasks.length}</div>
                  <div className="mt-2 text-xs font-bold text-slate-500 uppercase tracking-tight">Tasks assigned (7d)</div>
                </div>
                
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <div className="p-2 bg-emerald-50 rounded-lg">
                      <TrendingUp className="w-6 h-6 text-emerald-600" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Avg. Completion</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900">
                    {weeklyTasks.length > 0 
                      ? Math.round((weeklyTasks.filter(t => ['completed', 'verified'].includes(t.status)).length / weeklyTasks.length) * 100)
                      : 0}%
                  </div>
                  <div className="mt-2 text-xs font-bold text-slate-500 uppercase tracking-tight">Success rate</div>
                </div>

                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <div className="p-2 bg-indigo-50 rounded-lg">
                      <Clock className="w-6 h-6 text-indigo-600" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Avg. Duration</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900">
                    {(() => {
                      const completed = weeklyTasks.filter(t => (t.status === 'completed' || t.status === 'verified') && t.completedAt && t.createdAt);
                      if (completed.length === 0) return 'N/A';
                      const totalMins = completed.reduce((acc, t) => {
                        const start = new Date(t.createdAt);
                        const end = new Date(t.completedAt!);
                        return acc + Math.abs(differenceInMinutes(end, start));
                      }, 0);
                      const avg = Math.round(totalMins / completed.length);
                      return avg > 60 ? `${Math.floor(avg/60)}h ${avg%60}m` : `${avg}m`;
                    })()}
                  </div>
                  <div className="mt-2 text-xs font-bold text-slate-500 uppercase tracking-tight">Time to delivery</div>
                </div>

                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-4">
                    <div className="p-2 bg-rose-50 rounded-lg">
                      <Shield className="w-6 h-6 text-rose-600" />
                    </div>
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Safety Quality</span>
                  </div>
                  <div className="text-3xl font-black text-slate-900">
                    {weeklyTasks.filter(t => t.status === 'rejected').length}
                  </div>
                  <div className="mt-2 text-xs font-bold text-slate-500 uppercase tracking-tight">Tasks rejected by HSE</div>
                </div>
              </div>

              {/* Data Visualizations */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Weekly Task Distribution */}
                <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Worker Performance</h3>
                      <p className="text-xs text-slate-500 font-medium">Comparison of task completion per contractor (Last 7d)</p>
                    </div>
                    <BarChart2 className="w-5 h-5 text-slate-300" />
                  </div>
                  <div className="h-80">
                    <WorkerPerformanceChart
                      data={workers.map(w => {
                        const wTasks = weeklyTasks.filter(t => t.assignedTo === w.uid);
                        return {
                          name: w.name,
                          assigned: wTasks.length,
                          completed: wTasks.filter(t => ['completed', 'verified'].includes(t.status)).length
                        };
                      }).filter(d => d.assigned > 0)}
                    />
                  </div>
                </div>

                {/* Progress Over Time */}
                <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Project Momentum</h3>
                      <p className="text-xs text-slate-500 font-medium">Daily throughput of project tasks (Last 7d)</p>
                    </div>
                    <TrendingUp className="w-5 h-5 text-slate-300" />
                  </div>
                  <div className="h-80">
                    <ProjectMomentumChart
                      data={Array.from({ length: 7 }).map((_, i) => {
                        const d = format(subDays(new Date(), 6 - i), 'yyyy-MM-dd');
                        const dTasks = weeklyTasks.filter(t => t.date === d);
                        return {
                          date: format(subDays(new Date(), 6 - i), 'MMM d'),
                          total: dTasks.length,
                          completed: dTasks.filter(t => ['completed', 'verified'].includes(t.status)).length
                        };
                      })}
                    />
                  </div>
                </div>

                {/* Task Performance Explorer */}
                <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200 lg:col-span-2">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Task Performance Explorer</h3>
                      <p className="text-xs text-slate-500 font-medium">Gather deep KPI intelligence from specific task tickets</p>
                    </div>
                    <Cpu className="w-5 h-5 text-indigo-500" />
                  </div>

                  <div className="flex flex-col gap-6 mb-8">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="relative">
                        <select 
                          value={selectedTaskIdForKPI}
                          onChange={(e) => setSelectedTaskIdForKPI(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500 appearance-none shadow-inner transition-all hover:bg-white"
                        >
                          <option value="">Select a task ticket to analyze...</option>
                          {tasks.slice().sort((a,b) => {
                            const dateA = new Date(a.createdAt || a.date).getTime();
                            const dateB = new Date(b.createdAt || b.date).getTime();
                            return dateB - dateA;
                          }).map(task => (
                            <option key={task.id} value={task.id}>
                              {format(new Date(task.date), 'MMM d')} - {task.title} [{task.status.toUpperCase()}]
                            </option>
                          ))}
                        </select>
                        <Ticket className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
                      </div>

                      <div className="relative flex items-center gap-2 px-4 py-2.5 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl transition-all hover:border-indigo-300 group">
                        <input 
                          type="file"
                          accept=".pdf,.doc,.docx,.txt,image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                setKpiFile({ name: file.name, data: reader.result as string });
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                          className="absolute inset-0 opacity-0 cursor-pointer"
                        />
                        <div className="flex items-center gap-2 overflow-hidden">
                          <Download className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0" />
                          <span className="text-xs font-bold text-slate-500 truncate">
                            {kpiFile ? kpiFile.name : 'Upload Supplementary PDF/Info...'}
                          </span>
                        </div>
                        {kpiFile && (
                          <button 
                            onClick={() => setKpiFile(null)}
                            className="ml-auto p-1 hover:bg-red-50 text-red-400 rounded-lg"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <button 
                      onClick={handleGatherTaskKPI}
                      disabled={isAnalyzingTask || !selectedTaskIdForKPI}
                      className="w-full px-6 py-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2"
                    >
                      {isAnalyzingTask ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          Gathering Intelligence...
                        </>
                      ) : (
                        <>
                          <Zap className="w-5 h-5 text-amber-300" />
                          Gather Data KPI & Safety Audit
                        </>
                      )}
                    </button>
                  </div>

                  {taskAnalysisResult ? (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-slate-900 rounded-2xl p-6 border border-slate-800"
                    >
                      <div className="flex items-center justify-between mb-4 border-b border-slate-800 pb-4">
                        <div className="flex items-center gap-2">
                          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Intelligence Report Generated</span>
                        </div>
                        <button 
                          onClick={() => setTaskAnalysisResult(null)}
                          className="text-slate-500 hover:text-slate-300 transition-colors"
                        >
                          <PanelLeftClose className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="article-content text-slate-300 prose-invert max-w-none">
                        <Markdown>{taskAnalysisResult}</Markdown>
                      </div>
                    </motion.div>
                  ) : !selectedTaskIdForKPI ? (
                    <div className="py-12 flex flex-col items-center justify-center border-2 border-dashed border-slate-100 rounded-3xl bg-slate-50/50">
                      <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center text-slate-200 mb-4 shadow-sm">
                        <BarChart2 className="w-8 h-8" />
                      </div>
                      <p className="text-sm font-bold text-slate-400">Select a task above to start intelligence gathering</p>
                    </div>
                  ) : (
                    <div className="py-12 flex flex-col items-center justify-center border-2 border-dashed border-slate-100 rounded-3xl bg-slate-50/50">
                      <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center text-indigo-500 mb-4 shadow-sm">
                        <Activity className="w-8 h-8" />
                      </div>
                      <p className="text-sm font-bold text-slate-600">Ready to gather performance data for this task</p>
                      <p className="text-[10px] uppercase font-black text-slate-400 mt-1 tracking-widest">Click the "Gather Data KPI" button</p>
                    </div>
                  )}
                </div>

                {/* Safety Incident Summary */}
                <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200 lg:col-span-2">
                  <div className="flex items-center justify-between mb-8">
                    <div>
                      <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">Safety & Quality Summary</h3>
                      <p className="text-xs text-slate-500 font-medium">Worker-reported issues and compliance verification</p>
                    </div>
                    <Shield className="w-5 h-5 text-slate-300" />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
                    <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100">
                      <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">HSE Verify Rate</div>
                      <div className="text-3xl font-black text-slate-800">
                        {(() => {
                          const completed = weeklyTasks.filter(t => t.status === 'completed' || t.status === 'verified' || t.status === 'rejected');
                          if (completed.length === 0) return '0%';
                          const verified = weeklyTasks.filter(t => t.status === 'verified').length;
                          return `${Math.round((verified / completed.length) * 100)}%`;
                        })()}
                      </div>
                    </div>
                    <div className="bg-rose-50 p-5 rounded-2xl border border-rose-100">
                      <div className="text-[9px] font-black text-rose-400 uppercase tracking-widest mb-1">Safety Reports</div>
                      <div className="text-3xl font-black text-rose-600">
                        {weeklyFeedback.filter(f => f.type === 'safety').length}
                      </div>
                      <div className="text-[8px] text-rose-500 font-bold uppercase mt-1">From Field Workers</div>
                    </div>
                    <div className="bg-amber-50 p-5 rounded-2xl border border-amber-100">
                      <div className="text-[9px] font-black text-amber-400 uppercase tracking-widest mb-1">Quality Issues</div>
                      <div className="text-3xl font-black text-amber-600">
                        {weeklyFeedback.filter(f => f.type === 'equipment' || f.type === 'process').length + 
                         weeklyTasks.reduce((acc, t) => acc + (t.steps?.filter(s => s.situationStatus === 'Quality Issue').length || 0), 0)}
                      </div>
                      <div className="text-[8px] text-amber-500 font-bold uppercase mt-1">Feedback & Situations</div>
                    </div>
                    <div className="bg-indigo-50 p-5 rounded-2xl border border-indigo-100">
                      <div className="text-[9px] font-black text-indigo-400 uppercase tracking-widest mb-1">Field Triggers</div>
                      <div className="text-3xl font-black text-indigo-600">
                        {weeklyTasks.reduce((acc, t) => acc + (t.steps?.filter(s => s.situationStatus === 'HSE Issue').length || 0), 0) + zoneAlerts.length}
                      </div>
                      <div className="text-[8px] text-indigo-500 font-bold uppercase mt-1">HSE Alerts & Geofencing</div>
                    </div>
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-slate-100">
                          <th className="pb-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Report Source</th>
                          <th className="pb-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Incident / Report Detail</th>
                          <th className="pb-4 text-[10px] font-black text-slate-400 uppercase tracking-wider">Type</th>
                          <th className="pb-4 text-[10px] font-black text-slate-400 uppercase tracking-wider text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {[
                          ...weeklyTasks.filter(t => t.status === 'rejected').map(t => ({ id: t.id, user: workers.find(w => w.uid === t.assignedTo)?.name || t.company, detail: `Rejected Task: ${t.title}`, type: 'Rejection', date: t.date, color: 'text-red-600' })),
                          ...weeklyFeedback.map(f => ({ id: f.id, user: f.userName, detail: f.description, type: `Feedback: ${f.type}`, date: f.createdAt, color: 'text-indigo-600' })),
                          ...weeklyTasks.flatMap(t => (t.steps || []).filter(s => s.situationStatus && s.situationStatus !== 'Normal').map((s, idx) => ({ 
                            id: `${t.id}-step-${idx}`, 
                            user: workers.find(w => w.uid === t.assignedTo)?.name || t.company, 
                            detail: `Step Issue (${t.title}): ${s.situationNote || s.name}`, 
                            type: s.situationStatus, 
                            date: t.date,
                            color: s.situationStatus === 'HSE Issue' ? 'text-rose-600' : 'text-amber-600'
                          })))
                        ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 8).map(report => (
                          <tr key={report.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="py-4">
                              <span className="text-sm font-bold text-slate-700">{report.user}</span>
                            </td>
                            <td className="py-4">
                              <p className="text-sm text-slate-600 font-medium line-clamp-1 max-w-xs">{report.detail}</p>
                            </td>
                            <td className="py-4">
                              <span className={`text-[10px] font-black uppercase tracking-widest ${report.color}`}>
                                {report.type}
                              </span>
                            </td>
                            <td className="py-4 text-xs text-slate-400 font-bold text-right">
                              {format(new Date(report.date), 'MMM d, HH:mm')}
                            </td>
                          </tr>
                        ))}
                        {weeklyTasks.filter(t => t.status === 'rejected').length === 0 && weeklyFeedback.length === 0 && (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-slate-400 font-medium text-sm">
                              No safety or quality reports recorded this week.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'Inventory & Customs Registry' ? (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50">
            <div className="w-full max-w-full mx-auto">
              <InventoryManager
                items={assets as any}
                workers={allUsers}
                tasks={tasks as any}
                currentUser={appUser || undefined}
                showToast={showToast}
              />
            </div>
          </div>
        ) : activeTab === 'Settings' ? (
          <div className="flex-1 min-w-0 w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5 bg-slate-50">
            <div className="w-full max-w-full mx-auto">
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">System Settings & Logs</h2>
                  <p className="text-slate-500 text-sm font-medium">Audit logs, system history and maintenance</p>
                </div>
                <div className="flex items-center gap-4">
                  <button 
                    onClick={handleExportLogs}
                    className="flex items-center gap-2 px-6 py-3 bg-white text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-50 shadow-sm transition-all font-bold"
                  >
                    <Download className="w-5 h-5 text-cyan-500" />
                    Export CSV
                  </button>
                  <button 
                    onClick={handleClearLogs}
                    disabled={isClearingLogs}
                    className="flex items-center gap-2 px-6 py-3 bg-red-600 text-white rounded-xl hover:bg-red-700 shadow-lg shadow-red-100 transition-all font-bold disabled:opacity-50"
                  >
                    {isClearingLogs ? <Loader2 className="w-5 h-5 animate-spin" /> : <Trash2 className="w-5 h-5" />}
                    Clear System Logs
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-6 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5 text-slate-400" />
                    <span className="text-xs font-black text-slate-500 uppercase tracking-widest">Recent Activity Stream</span>
                  </div>
                  <span className="text-[10px] font-black text-slate-400 uppercase bg-slate-100 px-2 py-1 rounded">Last 100 entries</span>
                </div>
                <div className="divide-y divide-slate-50 max-h-[600px] overflow-y-auto">
                  {systemLogs.length > 0 ? systemLogs.map((log) => (
                    <div key={log.id} className="p-4 hover:bg-slate-50/50 transition-colors">
                      <div className="flex items-start gap-4">
                        <div className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                          log.type === 'error' ? 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]' :
                          log.type === 'warning' ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.5)]' :
                          log.type === 'success' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' :
                          'bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]'
                        }`} />
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-sm font-black text-slate-700">{log.message}</span>
                            <span className="text-xs font-bold text-slate-400">{format(new Date(log.timestamp), 'MMM d, HH:mm:ss')}</span>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3 h-3 text-slate-400" />
                              <span className="text-xs font-bold text-slate-500">{log.user}</span>
                            </div>
                            {log.task && (
                              <div className="flex items-center gap-1.5">
                                <Ticket className="w-3 h-3 text-slate-400" />
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">Task Ref: {log.task.substring(0, 8)}...</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )) : (
                    <div className="py-20 flex flex-col items-center justify-center text-slate-400">
                      <Activity className="w-12 h-12 mb-4 opacity-20" />
                      <p className="font-bold uppercase tracking-widest text-xs">No system logs recorded yet</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Modals */}
      <AnimatePresence>
        {isTaskHistoryModalOpen && selectedWorkerForTaskHistory && (
          <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[80vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-200">
                    <History className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Task History</h3>
                    <p className="text-slate-500 text-sm font-medium">Historical tasks for {selectedWorkerForTaskHistory.name}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsTaskHistoryModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-xl transition-colors text-slate-400 hover:text-slate-600"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {isTaskHistoryLoading ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-4">
                    <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                    <p className="text-slate-500 font-bold uppercase tracking-widest text-xs">Fetching task history...</p>
                  </div>
                ) : taskHistory.length > 0 ? (
                  <div className="space-y-4">
                    {taskHistory.map((task) => (
                      <div key={task.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 hover:border-indigo-200 transition-colors">
                        <div className="flex items-start justify-between gap-4 mb-3">
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="font-bold text-slate-800">{task.title}</h4>
                              {task.isSoloTask && (
                                <span className="text-[9px] bg-cyan-100 text-cyan-700 px-2 py-0.5 rounded-full font-black uppercase">Solo</span>
                              )}
                            </div>
                            <div className="flex items-center gap-4 text-xs font-medium text-slate-500">
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5" />
                                {format(parseTaskTime(task.date), 'MMM d, yyyy')}
                              </span>
                              {task.startTime && (
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5" />
                                  {format(parseTaskTime(task.startTime, task.date), 'HH:mm')}
                                  {task.endTime ? ` - ${format(parseTaskTime(task.endTime, task.date), 'HH:mm')}` : ''}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                            task.status === 'verified' ? 'bg-cyan-100 text-cyan-700' :
                            task.status === 'rejected' ? 'bg-red-100 text-red-700' :
                            task.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                            task.status === 'in-progress' ? 'bg-blue-100 text-blue-700' :
                            'bg-slate-200 text-slate-700'
                          }`}>
                            {task.status}
                          </span>
                        </div>
                        {task.description && (
                          <p className="text-sm text-slate-600 mb-3 line-clamp-2">{task.description}</p>
                        )}
                        {task.completionNote && (
                          <div className="mt-3 p-3 bg-white rounded-lg border border-slate-100 text-sm">
                            <span className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Completion Notes</span>
                            <p className="text-slate-700 italic">{task.completionNote}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                      <ClipboardList className="w-10 h-10 text-slate-300" />
                    </div>
                    <h4 className="text-slate-800 font-bold mb-1">No task history found</h4>
                    <p className="text-slate-500 text-sm max-w-xs">This worker hasn't been assigned any tasks yet.</p>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button
                  onClick={() => setIsTaskHistoryModalOpen(false)}
                  className="px-8 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl font-bold hover:bg-slate-100 transition-all active:scale-95 uppercase tracking-wider text-xs flex gap-2 items-center"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isCertsModalOpen && selectedUserForCerts && (
          <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[80vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-600 flex items-center justify-center text-white shadow-lg shadow-emerald-200">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Certificate Management</h3>
                    <p className="text-slate-500 text-sm font-medium">Managing certificates for {selectedUserForCerts.name}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsCertsModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-xl transition-colors text-slate-400 hover:text-slate-600"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6">
                <CertificateManager user={selectedUserForCerts} />
              </div>
            </motion.div>
          </div>
        )}

        {isHistoryModalOpen && selectedWorkerForHistory && (
          <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-white sticky top-0 z-10">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-200">
                    <History className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Location History</h3>
                    <p className="text-slate-500 text-sm font-medium">Recent movements for {selectedWorkerForHistory.name}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setIsHistoryModalOpen(false)}
                  className="p-2 hover:bg-slate-100 rounded-xl transition-colors text-slate-400 hover:text-slate-600"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                {isHistoryLoading ? (
                  <div className="flex flex-col items-center justify-center py-20 gap-4">
                    <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                    <p className="text-slate-500 font-bold uppercase tracking-widest text-xs">Fetching history...</p>
                  </div>
                ) : locationHistory.length > 0 ? (
                  <div className="space-y-4">
                    {locationHistory.map((entry, idx) => (
                      <div key={entry.id} className="flex items-start gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-100 hover:border-indigo-200 transition-all group">
                        <div className="mt-1">
                          <div className="w-8 h-8 rounded-full bg-white border-2 border-slate-200 flex items-center justify-center text-slate-400 group-hover:border-indigo-400 group-hover:text-indigo-600 transition-colors">
                            <span className="text-[10px] font-black">{locationHistory.length - idx}</span>
                          </div>
                        </div>
                        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Timestamp</p>
                            <p className="text-sm font-bold text-slate-700">
                              {format(new Date(entry.timestamp), 'MMM d, yyyy HH:mm:ss')}
                            </p>
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Coordinates</p>
                              <p className="text-sm font-mono font-medium text-indigo-600">
                                {entry.lat.toFixed(6)}, {entry.lng.toFixed(6)}
                              </p>
                            </div>
                            <a 
                              href={`https://www.google.com/maps?q=${entry.lat},${entry.lng}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 bg-white rounded-lg border border-slate-200 text-slate-400 hover:text-indigo-600 hover:border-indigo-200 transition-all"
                              title="View on Google Maps"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                      <MapIcon className="w-10 h-10 text-slate-300" />
                    </div>
                    <h4 className="text-slate-800 font-bold mb-1">No history found</h4>
                    <p className="text-slate-500 text-sm max-w-xs">This worker hasn't recorded any location history yet.</p>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button
                  onClick={() => setIsHistoryModalOpen(false)}
                  className="px-8 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl font-bold hover:bg-slate-100 transition-all active:scale-95 uppercase tracking-wider text-xs"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Image Preview Modal */}
      <AnimatePresence>
        {previewImage && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-slate-900/90 backdrop-blur-md z-[5000] flex items-center justify-center p-4"
            onClick={() => setPreviewImage(null)}
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative max-w-5xl w-full h-full flex flex-col"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex justify-end p-4">
                <button 
                  onClick={() => setPreviewImage(null)}
                  className="bg-white/10 hover:bg-white/20 text-white p-3 rounded-full transition-all"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
              <div className="flex-1 flex items-center justify-center overflow-hidden">
                <img src={previewImage} alt="Reference Preview" className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl" />
              </div>
              <div className="p-6 text-center">
                <p className="text-white/60 text-sm font-medium">Task Reference Guide Photo • Tap outside to close</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {isUserModalOpen && canManageTasks && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="p-6 border-b border-slate-100 bg-indigo-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <UserCog className="w-6 h-6" />
                <h3 className="text-xl font-bold uppercase tracking-tight">Add New User</h3>
              </div>
              <button onClick={() => setIsUserModalOpen(false)} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  placeholder="John Doe"
                />
              </div>
              
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  placeholder="john@example.com"
                />
              </div>
              
              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  placeholder="••••••••"
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Role</label>
                  <select
                    value={newUserRole}
                    onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                    className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white"
                  >
                    <option value="worker">Worker</option>
                    <option value="third-party">Contractor (3rd Party)</option>
                    <option value="supervisor">Supervisor</option>
                    <option value="hse-officer">HSE Officer</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Company</label>
                  <select
                    value={newUserCompany}
                    onChange={(e) => setNewUserCompany(e.target.value)}
                    className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white"
                  >
                    <option value="">Select Company...</option>
                    {(appUser?.role === 'admin' ? COMPANIES : (appUser?.company ? [appUser.company] : [])).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1">Position</label>
                <input
                  type="text"
                  value={newUserPosition}
                  onChange={(e) => setNewUserPosition(e.target.value)}
                  className="w-full border-2 border-slate-100 rounded-xl px-4 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                  placeholder="e.g. Field Tech, Supplier, Contractor"
                />
              </div>
              
              <button
                type="submit"
                disabled={isCreatingUser}
                className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-black uppercase tracking-widest hover:bg-indigo-700 shadow-lg shadow-indigo-100 transition-all active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isCreatingUser ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <UserPlus className="w-5 h-5" /> Create Account
                  </>
                )}
              </button>
            </form>
          </motion.div>
        </div>
      )}

      {/* Role Management Modal */}
      <AnimatePresence>
        {isRoleModalOpen && selectedUserForRole && (
          <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100"
            >
              <div className="p-8">
                <div className="flex items-center justify-between mb-8">
                  <div>
                    <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Edit Permissions</h3>
                    <p className="text-slate-500 text-sm font-medium">Update role for {selectedUserForRole.name}</p>
                  </div>
                  <button 
                    onClick={() => setIsRoleModalOpen(false)}
                    className="p-2 hover:bg-slate-100 rounded-full transition-colors"
                  >
                    <X className="w-6 h-6 text-slate-400" />
                  </button>
                </div>

                <div className="space-y-6">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-3">Select New Role</label>
                    <div className="grid grid-cols-1 gap-3">
                      {(['worker', 'third-party', 'supervisor', 'hse-officer', 'admin'] as UserRole[]).map((role) => (
                        <button
                          key={role}
                          onClick={() => setNewRole(role)}
                          className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${
                            newRole === role 
                              ? 'border-indigo-600 bg-indigo-50/50' 
                              : 'border-slate-100 hover:border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className={`p-2 rounded-lg ${
                              role === 'admin' ? 'bg-purple-100 text-purple-600' :
                              role === 'supervisor' ? 'bg-blue-100 text-blue-600' :
                              role === 'hse-officer' ? 'bg-emerald-100 text-emerald-600' :
                              role === 'third-party' ? 'bg-amber-100 text-amber-600' :
                              'bg-slate-200 text-slate-600'
                            }`}>
                              {role === 'admin' ? <Shield className="w-5 h-5" /> : 
                               role === 'supervisor' ? <Users className="w-5 h-5" /> : 
                               role === 'hse-officer' ? <Shield className="w-5 h-5" /> : 
                               role === 'third-party' ? <Truck className="w-5 h-5" /> :
                               <User className="w-5 h-5" />}
                            </div>
                            <div className="text-left">
                              <p className={`font-bold uppercase tracking-tight ${newRole === role ? 'text-indigo-900' : 'text-slate-700'}`}>
                                {role === 'third-party' ? 'Contractor' : role === 'hse-officer' ? 'HSE Officer' : role}
                              </p>
                              <p className="text-[10px] text-slate-500 font-medium">
                                {role === 'admin' ? 'Full system access & user management' :
                                 role === 'supervisor' ? 'Can assign tasks & view all reports' :
                                 role === 'hse-officer' ? 'Focuses on safety modules & reports' :
                                 role === 'third-party' ? 'External workforce for project assignments' :
                                 'Field personnel for area assignments'}
                              </p>
                            </div>
                          </div>
                          {newRole === role && (
                            <div className="w-6 h-6 bg-indigo-600 rounded-full flex items-center justify-center">
                              <Check className="w-4 h-4 text-white" />
                            </div>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Project Responsibility (Optional)</label>
                      <input
                        type="text"
                        value={newPosition}
                        onChange={(e) => setNewPosition(e.target.value)}
                        placeholder="e.g. Project owner, HSE, Advisor, Welder..."
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Company</label>
                      <select
                        value={selectedUserForRole.company || ''}
                        onChange={(e) => {
                          setSelectedUserForRole({ ...selectedUserForRole, company: e.target.value });
                        }}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-700"
                      >
                        <option value="">Select Company...</option>
                        {(appUser?.role === 'admin' ? COMPANIES : (appUser?.company ? [appUser.company] : [])).map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-100 transition-colors">
                      <input 
                        type="checkbox" 
                        checked={newCanViewCertificates}
                        onChange={(e) => setNewCanViewCertificates(e.target.checked)}
                        className="w-5 h-5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                      />
                      <div>
                        <div className="text-sm font-bold text-slate-800">Authorize Certificate Dashboard Access</div>
                        <div className="text-xs text-slate-500">Allow this user to view their own certificate dashboard.</div>
                      </div>
                    </label>
                  </div>

                  <div className="pt-4 flex gap-3">
                    <button 
                      onClick={() => setIsRoleModalOpen(false)}
                      className="flex-1 px-6 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all"
                    >
                      Cancel
                    </button>
                    <button 
                      onClick={handleUpdateRole}
                      disabled={isUpdatingRole || (newRole === selectedUserForRole.role && newPosition === (selectedUserForRole.position || '') && newCanViewCertificates === (selectedUserForRole.canViewCertificates || false))}
                      className="flex-1 px-6 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 shadow-lg shadow-indigo-100 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      {isUpdatingRole ? (
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        'Save Changes'
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete User Modal */}
      <AnimatePresence>
        {isDeleteModalOpen && userToDelete && (
          <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-100 p-8 text-center"
            >
              <div className="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
                <AlertTriangle className="w-8 h-8" />
              </div>
              <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight mb-2">Delete User</h3>
              <p className="text-slate-500 font-medium mb-8">
                Are you sure you want to delete <span className="font-bold text-slate-800">{userToDelete.name}</span>? This action cannot be undone and will permanently remove their access to the system.
              </p>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="flex-1 px-6 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all"
                  disabled={isDeletingUser}
                >
                  Cancel
                </button>
                <button 
                  onClick={executeDeleteUser}
                  disabled={isDeletingUser}
                  className="flex-1 px-6 py-4 bg-red-600 text-white rounded-2xl font-bold hover:bg-red-700 shadow-lg shadow-red-100 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isDeletingUser ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    'Delete'
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* New Task Modal */}
      {isAssetModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.9, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="bg-white rounded-[2rem] shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200"
          >
            <div className="p-8 border-b border-slate-100 bg-slate-50/50">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-2xl font-black text-slate-900 uppercase tracking-tight">Add New Asset</h2>
                <button onClick={() => setIsAssetModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-6 h-6 text-slate-400" />
                </button>
              </div>
              <p className="text-slate-500 text-sm font-medium">Register a new equipment or tool in the system</p>
            </div>
            
            <form onSubmit={handleCreateAsset} className="p-8 space-y-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Asset Name</label>
                  <input 
                    type="text" 
                    value={newAssetName}
                    onChange={(e) => setNewAssetName(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all font-medium"
                    placeholder="e.g. Forklift, Power Drill"
                    required
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Type</label>
                    <select 
                      value={newAssetType}
                      onChange={(e) => setNewAssetType(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all font-medium"
                      required
                    >
                      <option value="">Select Type</option>
                      <option value="Equipment">Equipment</option>
                      <option value="Tool">Tool</option>
                      <option value="Vehicle">Vehicle</option>
                      <option value="Safety Gear">Safety Gear</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Serial Number</label>
                    <input 
                      type="text" 
                      value={newAssetSerial}
                      onChange={(e) => setNewAssetSerial(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all font-medium"
                      placeholder="e.g. SN-12345"
                    />
                  </div>
                </div>
                
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Description</label>
                  <textarea 
                    value={newAssetDesc}
                    onChange={(e) => setNewAssetDesc(e.target.value)}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all font-medium h-24 resize-none"
                    placeholder="Additional details about the asset..."
                  />
                </div>
              </div>
              
              <div className="flex gap-4 pt-4">
                <button 
                  type="button"
                  onClick={() => setIsAssetModalOpen(false)}
                  className="flex-1 px-6 py-4 border border-slate-200 text-slate-600 rounded-2xl font-bold hover:bg-slate-50 transition-all"
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  className="flex-2 px-6 py-4 bg-amber-500 text-white rounded-2xl font-bold hover:bg-amber-600 shadow-lg shadow-amber-100 transition-all transform active:scale-95"
                >
                  Create Asset
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col border border-slate-200">
            <div className="p-8 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-black text-slate-900 uppercase tracking-tight">{editingTaskId ? 'Edit Task Assignment' : 'New Task Assignment'}</h2>
                <p className="text-slate-500 text-sm font-medium">Define task scope and assign personnel</p>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                <X className="w-6 h-6 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateTask} className="flex-1 overflow-y-auto p-8 space-y-6">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Title</label>
                <input 
                  type="text" 
                  required
                  value={newTaskTitle}
                  onChange={e => setNewTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description (Optional)</label>
                <textarea 
                  value={newTaskDesc}
                  onChange={e => setNewTaskDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  rows={3}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Guide Photo (Optional)</label>
                <input 
                  type="file" 
                  accept="image/*"
                  onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onloadend = () => setNewTaskImage(reader.result as string);
                      reader.readAsDataURL(file);
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                />
                {newTaskImage && <img src={newTaskImage} alt="Preview" className="mt-2 h-20" />}
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Assign To</label>
                <select 
                  required
                  value={newTaskWorker}
                  onChange={e => setNewTaskWorker(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                >
                  <option value="">Select a worker or company...</option>
                  <optgroup label="Companies">
                    {(appUser?.role === 'admin' ? COMPANIES : (appUser?.company ? [appUser.company] : [])).map(c => (
                      <option key={`COMPANY_${c}`} value={`COMPANY_${c}`}>All {c} Employees</option>
                    ))}
                  </optgroup>
                  <optgroup label="Workers">
                    {workers.map(w => (
                      <option key={w.uid} value={w.uid}>{w.name}</option>
                    ))}
                  </optgroup>
                </select>
                {newTaskWorker && (newTaskWorker.includes('SBS') || workers.find(w => w.uid === newTaskWorker)?.company === 'SBS') && (
                  <p className="mt-1 text-[9px] font-bold text-amber-600 uppercase flex items-center gap-1 bg-amber-50 p-1 rounded border border-amber-100">
                    <AlertTriangle className="w-2.5 h-2.5" /> SBS transport must NOT involve Client employees
                  </p>
                )}
              </div>
              <div className="flex gap-4">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Start Time</label>
                  <input 
                    type="time" 
                    required
                    value={newTaskStartTime}
                    onChange={e => setNewTaskStartTime(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">End Time</label>
                  <input 
                    type="time" 
                    required
                    value={newTaskEndTime}
                    onChange={e => setNewTaskEndTime(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
              </div>
              <div className="flex gap-4">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Start Date</label>
                  <input 
                    type="date" 
                    required
                    value={newTaskDate}
                    onChange={e => setNewTaskDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">End Date</label>
                  <input 
                    type="date" 
                    required
                    value={newTaskEndDate}
                    onChange={e => setNewTaskEndDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>
              </div>
              {editingTaskId && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Status</label>
                  <select 
                    value={newTaskStatus}
                    onChange={(e) => {
                      setNewTaskStatus(e.target.value as any);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="pending">Pending</option>
                    <option value="in-progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="verified">Verified</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <div className="flex-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">Priority</label>
                  <div className="flex gap-2">
                    {(['Low', 'Medium', 'High'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setNewTaskPriority(p)}
                        className={`flex-1 py-2 text-xs font-bold rounded-md border transition-all ${
                          newTaskPriority === p
                            ? p === 'High' ? 'bg-red-500 border-red-500 text-white' :
                              p === 'Medium' ? 'bg-amber-500 border-amber-500 text-white' :
                              'bg-slate-500 border-slate-500 text-white'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <input 
                    type="checkbox" 
                    id="isOutsourced"
                    checked={newTaskIsOutsourced}
                    onChange={e => setNewTaskIsOutsourced(e.target.checked)}
                    className="w-4 h-4 text-cyan-600 border-slate-300 rounded focus:ring-cyan-500"
                  />
                  <label htmlFor="isOutsourced" className="text-sm font-bold text-slate-700">Outsourced</label>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-sm font-medium text-slate-700 font-bold uppercase text-[10px] tracking-wider">
                    Assign Assets / Import Customs Cargoes (Physical Check & Count)
                  </label>
                  <span className="text-[10px] font-bold text-cyan-700">
                    Selected: {newTaskAssetIds.length}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-md p-2 bg-slate-50 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={taskAssetSearch}
                        onChange={e => setTaskAssetSearch(e.target.value)}
                        placeholder="Search Customs No., Item No., Name, S/N..."
                        className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded text-xs focus:outline-none focus:ring-1 focus:ring-cyan-500"
                      />
                      {taskAssetSearch && (
                        <button
                          type="button"
                          onClick={() => setTaskAssetSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                          title="Clear search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <select
                      value={taskCustomsFilter}
                      onChange={e => setTaskCustomsFilter(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-cyan-500"
                    >
                      <option value="ALL">All Import Customs Clearances ({assets.length} items)</option>
                      {importCustomsEntries.map(entry => (
                        <option key={entry.number} value={entry.number}>
                          {entry.number} ({entry.count} items · {entry.totalQty} units){entry.owner ? ` — ${entry.owner}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span className="text-slate-500 font-medium">
                      Showing {filteredTaskAssets.length} of {assets.length} cargo item(s)
                    </span>
                    <div className="flex items-center gap-1.5">
                      {filteredTaskAssets.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const matchingIds = filteredTaskAssets.map(a => a.id);
                            setNewTaskAssetIds(prev => Array.from(new Set([...prev, ...matchingIds])));
                          }}
                          className="px-2 py-1 rounded bg-cyan-600 text-white font-bold hover:bg-cyan-700 transition-colors"
                        >
                          Select All Matching ({filteredTaskAssets.length})
                        </button>
                      )}
                      {newTaskAssetIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setNewTaskAssetIds([])}
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-slate-600 font-bold hover:bg-slate-100 transition-colors"
                        >
                          Clear Selected ({newTaskAssetIds.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
                    {filteredTaskAssets.length === 0 ? (
                      <p className="text-xs text-slate-400 italic p-2">
                        {assets.length === 0 ? 'No assets available' : 'No cargo items match this Import Customs Clearance search.'}
                      </p>
                    ) : (
                      filteredTaskAssets.map(asset => {
                        const customsNo = asset.customsDeclarationNumber || asset.importCustomsNumber;
                        const qtyLabel = `${asset.quantity ?? 1} ${asset.unit || 'EA'}`;
                        return (
                          <label key={asset.id} className="flex items-start gap-2 hover:bg-white p-1.5 rounded transition-colors cursor-pointer border border-transparent hover:border-slate-200">
                            <input 
                              type="checkbox"
                              checked={newTaskAssetIds.includes(asset.id)}
                              onChange={e => {
                                if (e.target.checked) {
                                  setNewTaskAssetIds(prev => (prev.includes(asset.id) ? prev : [...prev, asset.id]));
                                } else {
                                  setNewTaskAssetIds(prev => prev.filter(id => id !== asset.id));
                                }
                              }}
                              className="w-3.5 h-3.5 mt-0.5 text-cyan-600 border-slate-300 rounded shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-slate-700 truncate">
                                  {asset.itemNumber ? <span className="font-mono text-[10px] text-cyan-700 mr-1">[{asset.itemNumber}]</span> : null}
                                  {asset.name} <span className="text-[9px] text-slate-400 uppercase">({asset.type})</span>
                                </span>
                                <span className="text-[10px] font-bold text-indigo-700 shrink-0">Qty: {qtyLabel}</span>
                              </div>
                              {(customsNo || asset.shipmentOwner || asset.physicalCheckAssignedName) && (
                                <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[10px] text-slate-500">
                                  {customsNo && <span className="font-mono font-bold text-emerald-700">Customs: {customsNo}</span>}
                                  {asset.shipmentOwner && <span className="text-violet-700 font-medium">Owner: {asset.shipmentOwner}</span>}
                                  {asset.physicalCheckAssignedName && <span className="text-cyan-700 font-semibold">Check: {asset.physicalCheckAssignedName}</span>}
                                </div>
                              )}
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2 font-bold uppercase text-[10px] tracking-wider">Sequential Task Steps</label>
                <div className="space-y-3 mb-4">
                  {taskSteps.map((step, idx) => (
                    <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-xl relative group">
                      <button 
                        type="button"
                        onClick={() => setTaskSteps(taskSteps.filter((_, i) => i !== idx))}
                        className="absolute -top-2 -right-2 bg-red-500 text-white p-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-sm"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <div className="grid grid-cols-1 gap-2">
                        <input
                          type="text"
                          placeholder="Step Name"
                          value={step.name}
                          onChange={(e) => {
                            const newSteps = [...taskSteps];
                            newSteps[idx].name = e.target.value;
                            setTaskSteps(newSteps);
                          }}
                          className="text-xs font-bold bg-white border border-slate-200 rounded px-2 py-1.5 focus:ring-1 focus:ring-cyan-500 outline-none"
                        />
                        <textarea
                          placeholder="Description"
                          value={step.description}
                          onChange={(e) => {
                            const newSteps = [...taskSteps];
                            newSteps[idx].description = e.target.value;
                            setTaskSteps(newSteps);
                          }}
                          className="text-xs bg-white border border-slate-200 rounded px-2 py-1.5 focus:ring-1 focus:ring-cyan-500 outline-none h-16 resize-none"
                        />
                        <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg">
                          <label className="text-[9px] font-black uppercase text-rose-700 tracking-wider flex items-center justify-between mb-1">
                            <span className="flex items-center gap-1">
                              <ShieldAlert className="w-3 h-3 text-rose-600 shrink-0" />
                              Hazardous Consequence
                            </span>
                            <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">Risk Assessment</span>
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Document specific hazardous consequence, harm, or injury severity associated with this task step..."
                            value={step.consequence || ''}
                            onChange={(e) => {
                              const newSteps = [...taskSteps];
                              newSteps[idx].consequence = e.target.value;
                              setTaskSteps(newSteps);
                            }}
                            className="w-full text-xs bg-white border border-rose-200 rounded p-2 outline-none text-rose-950 font-semibold resize-none focus:ring-1 focus:ring-rose-400 placeholder:text-rose-300"
                          />
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> Date:
                          </label>
                          <input
                            type="date"
                            value={step.forecastDate || ''}
                            onChange={(e) => {
                              const newSteps = [...taskSteps];
                              newSteps[idx].forecastDate = e.target.value;
                              setTaskSteps(newSteps);
                            }}
                            className="text-[10px] bg-white border border-slate-200 rounded px-2 py-1 focus:ring-1 focus:ring-cyan-500 outline-none font-bold"
                          />
                          <label className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1 ml-2">
                            <Clock className="w-3 h-3" /> Time:
                          </label>
                          <input
                            type="time"
                            value={step.forecastEndTime}
                            onChange={(e) => {
                              const newSteps = [...taskSteps];
                              newSteps[idx].forecastEndTime = e.target.value;
                              setTaskSteps(newSteps);
                            }}
                            className="text-[10px] bg-white border border-slate-200 rounded px-2 py-1 focus:ring-1 focus:ring-cyan-500 outline-none font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTaskSteps([...taskSteps, { name: '', description: '', status: 'pending', forecastEndTime: '' }])}
                    className="w-full py-2 border-2 border-dashed border-slate-200 rounded-xl text-slate-500 text-xs font-bold hover:border-cyan-500 hover:text-cyan-600 transition-colors flex items-center justify-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Add Manual Step
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-4 mt-6 border-t border-slate-100 pt-6">
                <div className="flex flex-col items-end gap-1.5 text-right px-1">
                  {!newTaskTitle && <p className="text-[10px] font-bold text-rose-600 uppercase flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded shadow-sm border border-rose-100"><AlertCircle className="w-3 h-3" /> Project Title Required</p>}
                  {!newTaskWorker && <p className="text-[10px] font-bold text-rose-600 uppercase flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded shadow-sm border border-rose-100"><AlertCircle className="w-3 h-3" /> Select a Worker or Team</p>}
                  {!newTaskDesc.trim() && <p className="text-[10px] font-bold text-rose-600 uppercase flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded shadow-sm border border-rose-100"><AlertCircle className="w-3 h-3" /> Description Required</p>}
                  {taskSteps.length === 0 && <p className="text-[10px] font-bold text-rose-600 uppercase flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded shadow-sm border border-rose-100"><AlertCircle className="w-3 h-3" /> Add at least 1 Sequential Step</p>}
                  {taskSteps.some(s => !s.name.trim() || !s.description.trim()) && <p className="text-[10px] font-bold text-rose-600 uppercase flex items-center gap-1.5 bg-rose-50 px-2 py-1 rounded shadow-sm border border-rose-100"><AlertCircle className="w-3 h-3" /> Complete all step names & details</p>}
                </div>
                <div className="flex justify-end gap-3">
                  <button 
                    type="button" 
                    onClick={() => {
                      setIsModalOpen(false);
                      setEditingTaskId(null);
                    }}
                    className="px-4 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-lg transition-colors border border-slate-200"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={!newTaskTitle || !newTaskWorker || !newTaskDesc.trim() || taskSteps.length === 0 || taskSteps.some(s => !s.name.trim() || !s.description.trim())}
                    className={`px-6 py-2.5 text-sm font-black text-white rounded-lg transition-all transform active:scale-95 shadow-md ${
                      newTaskTitle && newTaskWorker && newTaskDesc.trim() && taskSteps.length > 0 && !taskSteps.some(s => !s.name.trim() || !s.description.trim())
                      ? 'bg-amber-500 hover:bg-amber-600 shadow-amber-200' 
                      : 'bg-slate-300 cursor-not-allowed opacity-60'
                    }`}
                  >
                    {editingTaskId ? 'Save Changes' : 'Create Area Assignment'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Solo Task Modal */}
      {isSoloModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[95vh] overflow-hidden flex flex-col">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-cyan-500 text-white">
              <div>
                <h2 className="text-xl font-black tracking-tight">{editingTaskId ? 'EDIT PROJECT ASSIGNMENT (THIRD PARTY)' : 'NEW PROJECT ASSIGNMENT (THIRD PARTY)'}</h2>
                <p className="text-cyan-100 text-xs font-medium">Safety verification and project task creation</p>
              </div>
              <button onClick={() => {
                setIsSoloModalOpen(false);
                setExcelSummary('');
                setSbsTransportConfirmed(false);
                setExcelChecklist([]);
                setCheckedEquipment([]);
                setEditingTaskId(null);
              }} className="p-2 hover:bg-white/10 rounded-full transition-colors">
                <Plus className="w-6 h-6 rotate-45" />
              </button>
            </div>
            
            <form onSubmit={handleCreateSoloTask} className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest">Task Details</h3>
                    {!editingTaskId && (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black text-slate-400 border-r border-slate-200 pr-2 uppercase tracking-tighter">Use Pre-filled:</span>
                        <select 
                          onChange={(e) => {
                            const template = ACTIVITY_TEMPLATES.find(t => t.id === e.target.value);
                            if (template) {
                              setNewTaskTitle(template.title);
                              setNewTaskDesc(template.description);
                              setTaskSteps(template.steps.map(s => ({ ...s, status: 'pending' as const })));
                            }
                          }}
                          className="text-[10px] font-black text-cyan-700 bg-white border-2 border-cyan-500/30 px-3 py-1.5 rounded-xl uppercase tracking-wider cursor-pointer hover:bg-cyan-50 transition-all outline-none shadow-sm"
                        >
                          <option value="">-- Quick Templates --</option>
                          {ACTIVITY_TEMPLATES.map(t => (
                            <option key={t.id} value={t.id}>{t.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Project Title</label>
                    <input 
                      type="text" 
                      required
                      value={newTaskTitle}
                      onChange={e => setNewTaskTitle(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-medium"
                      placeholder="e.g., Third Party Maintenance Project"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Task Description</label>
                    <textarea 
                      required
                      value={newTaskDesc}
                      onChange={e => setNewTaskDesc(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-medium h-24 resize-none"
                      placeholder="Detailed description of the project and specific safety requirements..."
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Assign To Worker</label>
                    <select 
                      required
                      value={newTaskWorker}
                      onChange={e => setNewTaskWorker(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-medium"
                    >
                      <option value="">Select a worker or company...</option>
                      <optgroup label="Companies">
                        {(appUser?.role === 'admin' ? COMPANIES : (appUser?.company ? [appUser.company] : [])).map(c => (
                          <option key={`COMPANY_${c}`} value={`COMPANY_${c}`}>All {c} Employees</option>
                        ))}
                      </optgroup>
                      <optgroup label="Workers">
                        {workers.map(w => (
                          <option key={w.uid} value={w.uid}>{w.name}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">End Date</label>
                    <input 
                      type="date" 
                      required
                      value={newTaskEndDate}
                      onChange={e => setNewTaskEndDate(e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-medium"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Priority</label>
                    <div className="flex gap-2">
                      {(['Low', 'Medium', 'High'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setNewTaskPriority(p)}
                          className={`flex-1 py-2.5 text-xs font-black rounded-xl border transition-all ${
                            newTaskPriority === p
                              ? p === 'High' ? 'bg-red-500 border-red-500 text-white shadow-lg shadow-red-100' :
                                p === 'Medium' ? 'bg-amber-500 border-amber-500 text-white shadow-lg shadow-amber-100' :
                                'bg-slate-700 border-slate-700 text-white shadow-lg shadow-slate-200'
                              : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                        Assign Inventory & Equipment (Barcode/Customs Verified)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setIsSoloModalOpen(false);
                          setActiveTab('Inventory & Customs Registry');
                        }}
                        className="text-[10px] font-bold text-cyan-600 hover:text-cyan-700 flex items-center gap-1 hover:underline"
                      >
                        <Package className="w-3 h-3" /> Manage Inventory Registry
                      </button>
                    </div>
                    <div className="border border-slate-200 rounded-xl p-2.5 space-y-2.5 bg-slate-50/50">
                      {/* Search & Import Customs Clearance Selector (No raw inventory list shown) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={taskAssetSearch}
                            onChange={e => setTaskAssetSearch(e.target.value)}
                            placeholder="Search Import Customs Clearance No. or Owner..."
                            className="w-full pl-8 pr-8 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                          />
                          {taskAssetSearch && (
                            <button
                              type="button"
                              onClick={() => setTaskAssetSearch('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                              title="Clear search"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <select
                          value={taskCustomsFilter}
                          onChange={e => {
                            const val = e.target.value;
                            setTaskCustomsFilter(val);
                            if (val === 'ALL') {
                              return;
                            }
                            const matchedEntry = importCustomsEntries.find(entry => entry.number === val);
                            if (matchedEntry) {
                              setNewTaskAssetIds(prev => Array.from(new Set([...prev, ...matchedEntry.assetIds])));
                            }
                          }}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                        >
                          <option value="ALL">Select Import Customs Clearance No...</option>
                          {importCustomsEntries.map(entry => (
                            <option key={entry.number} value={entry.number}>
                              {entry.number} ({entry.count} items · {entry.totalQty} units){entry.owner ? ` — ${entry.owner}` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Matching Customs Clearance Numbers (only displayed while searching by Customs No. / Owner) */}
                      {taskAssetSearch.trim() !== '' && (
                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                          {filteredCustomsEntries.length === 0 ? (
                            <p className="text-xs text-slate-400 italic px-1 py-1">
                              No Import Customs Clearance numbers match "{taskAssetSearch}".
                            </p>
                          ) : (
                            filteredCustomsEntries.map(entry => {
                              const allEntrySelected = entry.assetIds.length > 0 && entry.assetIds.every(id => newTaskAssetIds.includes(id));
                              return (
                                <button
                                  key={entry.number}
                                  type="button"
                                  onClick={() => {
                                    if (allEntrySelected) {
                                      setNewTaskAssetIds(prev => prev.filter(id => !entry.assetIds.includes(id)));
                                    } else {
                                      setTaskCustomsFilter(entry.number);
                                      setNewTaskAssetIds(prev => Array.from(new Set([...prev, ...entry.assetIds])));
                                    }
                                  }}
                                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-all ${
                                    allEntrySelected
                                      ? 'bg-cyan-50 border-cyan-400 text-cyan-900'
                                      : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-mono font-bold truncate">{entry.number}</div>
                                    <div className="text-[10px] text-slate-500 truncate">
                                      {entry.count} items · {entry.totalQty} units{entry.owner ? ` · Owner: ${entry.owner}` : ''}
                                    </div>
                                  </div>
                                  <span className={`text-[10px] font-bold px-2 py-1 rounded-md shrink-0 ${
                                    allEntrySelected ? 'bg-cyan-600 text-white' : 'bg-slate-100 text-slate-700'
                                  }`}>
                                    {allEntrySelected ? 'Selected ✓' : 'Choose Entry'}
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                      )}

                      {/* Compact Summary of Selected Customs Clearances / Cargo Count */}
                      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                        <span className="text-[10px] font-bold text-slate-500">
                          {newTaskAssetIds.length > 0
                            ? `${newTaskAssetIds.length} cargo item(s) selected from Import Customs Clearance for Physical Check & Count`
                            : `${importCustomsEntries.length} Import Customs Clearance entries available (select or search above)`}
                        </span>
                        {newTaskAssetIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setNewTaskAssetIds([]);
                              setTaskCustomsFilter('ALL');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 text-[10px] font-bold transition-colors"
                          >
                            Clear Selected ({newTaskAssetIds.length})
                          </button>
                        )}
                      </div>

                      {newTaskWorker && !newTaskWorker.startsWith('COMPANY_') && newTaskAssetIds.length > 0 && (
                        <p className="text-[10px] font-semibold text-cyan-700 bg-cyan-50 border border-cyan-200 rounded-lg px-2.5 py-1.5">
                          Saving will also assign all {newTaskAssetIds.length} selected cargo item(s) to the chosen worker for Warehouse Physical Check &amp; Cargo Counting.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="block text-xs font-bold text-slate-500 uppercase">
                        Hazard Analysis Risk Control (Excel / PDF)
                      </label>
                      {uploadedHarcFileName && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                          <Sparkles className="w-3 h-3" /> {uploadedHarcFileName} ({taskSteps.length} ขั้นตอน • {requiredEquipmentDevices.length} อุปกรณ์)
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input 
                        ref={harcFileInputRef}
                        type="file" 
                        accept=".xlsx, .xls, .csv, .pdf"
                        onChange={handleExcelUpload}
                        disabled={isProcessingExcel}
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500 transition-all font-medium text-sm file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-cyan-50 file:text-cyan-700 hover:file:bg-cyan-100"
                      />
                      {isProcessingExcel && (
                        <div className="absolute inset-y-0 right-4 flex items-center gap-2">
                          <span className="text-[10px] font-bold text-cyan-700 bg-white/90 px-2 py-0.5 rounded">AI Analyzing...</span>
                          <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin"></div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                      <div className="text-[11px] font-medium text-slate-600">
                        {isHarcAssignedToWorker
                          ? 'เปิดแสดงผลวิเคราะห์ AI (ขั้นตอน อุปกรณ์ และความเสี่ยงเบื้องต้น) พร้อมส่งให้ Responsible Worker'
                          : hasHarcAnalysisDraft
                            ? 'AI วิเคราะห์ไฟล์เรียบร้อย — กด "Assign & Send to Responsible Worker" เพื่อแสดงรายละเอียดและส่งงาน'
                            : 'รองรับไฟล์ PDF และ Excel (.xlsx, .xls, .csv) — ยังไม่แสดงรายละเอียดจนกว่าจะกด Assign & Send to Responsible Worker'}
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleClearHarcData}
                          disabled={!hasHarcAnalysisDraft && !uploadedHarcFileName && !isHarcAssignedToWorker && taskSteps.length === 0 && requiredEquipmentDevices.length === 0 && !excelSummary && !harcPreliminaryRiskSummary}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition-all ${
                            hasHarcAnalysisDraft || uploadedHarcFileName || isHarcAssignedToWorker || taskSteps.length > 0 || requiredEquipmentDevices.length > 0 || excelSummary || harcPreliminaryRiskSummary
                              ? 'bg-white border-rose-200 text-rose-600 hover:bg-rose-50 active:scale-95'
                              : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                          }`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> ล้างข้อมูล (Clear Data)
                        </button>
                        <button
                          type="button"
                          onClick={handleAssignHarcToWorker}
                          className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-tight flex items-center gap-1.5 shadow-sm transition-all active:scale-95 ${
                            isHarcAssignedToWorker
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-200'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5" />
                          {isHarcAssignedToWorker
                            ? 'Assigned to Responsible Worker (Hide)'
                            : 'Assign & Send to Responsible Worker'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* HARC Safety Analysis & Checklist Expert Hub — visible ONLY when Assign & Send to Responsible Worker is clicked */}
                  {isHarcAssignedToWorker && (
                  <div className="bg-gradient-to-br from-indigo-50 via-slate-50 to-cyan-50 border-2 border-indigo-200/80 p-5 rounded-2xl shadow-sm space-y-4">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200">
                          <ShieldAlert className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-xs font-black text-indigo-950 uppercase tracking-tight">
                              HARC Safety Analysis & Checklist Inspector
                            </h4>
                            <span className="text-[9px] font-black uppercase tracking-wider bg-indigo-600 text-white px-2 py-0.5 rounded-full">
                              Expert Mode
                            </span>
                            {uploadedHarcFileName && (
                              <span className="text-[9px] font-bold bg-white border border-indigo-200 text-indigo-700 px-2 py-0.5 rounded-full">
                                {uploadedHarcFileName}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-indigo-800/80 font-medium mt-0.5">
                            {taskSteps.length} ขั้นตอนการทำงาน • {checkedEquipment.length} อุปกรณ์และ PPE ที่ต้องใช้ • {excelChecklist.length} Checkpoints
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={handleClearHarcData}
                          className="px-3 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> ล้างข้อมูล
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsHarcExamModalOpen(true)}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 flex items-center gap-2 transition-all active:scale-95"
                        >
                          <FileCheck className="w-4 h-4" /> Review & Check in Exam Modal
                        </button>
                      </div>
                    </div>

                    {/* 1. Preliminary Work Risk Summary (สรุปความเสี่ยงในการทำงานเบื้องต้น) */}
                    {(harcPreliminaryRiskSummary || excelSummary) && (
                      <div className="bg-amber-50/90 border border-amber-200 p-4 rounded-xl space-y-2">
                        <span className="text-[10px] font-black uppercase text-amber-900 tracking-wider flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          สรุปความเสี่ยงในการทำงานเบื้องต้น (AI Preliminary Work Risk Summary)
                        </span>
                        {harcPreliminaryRiskSummary && (
                          <p className="text-xs text-slate-800 font-semibold leading-relaxed whitespace-pre-wrap">
                            {harcPreliminaryRiskSummary}
                          </p>
                        )}
                        {excelSummary && excelSummary !== harcPreliminaryRiskSummary && (
                          <p className="text-[11px] text-slate-600 font-medium leading-relaxed border-t border-amber-200/70 pt-2">
                            {excelSummary}
                          </p>
                        )}
                      </div>
                    )}

                    {/* 2. AI Workflow Steps Breakdown (ขั้นตอนการทำงาน) */}
                    {taskSteps.length > 0 && (
                      <div className="bg-white/90 border border-indigo-100 p-4 rounded-xl space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-indigo-600" />
                            สรุปขั้นตอนการทำงานจากการวิเคราะห์เอกสาร (AI Workflow Steps)
                          </h5>
                          <span className="text-[10px] font-bold text-indigo-600">
                            {taskSteps.length} Steps
                          </span>
                        </div>
                        <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                          {taskSteps.map((st, sIdx) => (
                            <div key={sIdx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                              <div className="font-bold text-slate-800">{st.name}</div>
                              {st.hazard && (
                                <div className="text-[11px] text-rose-700">
                                  <span className="font-bold">ความเสี่ยง/อันตราย:</span> {st.hazard}
                                </div>
                              )}
                              {st.prevention && (
                                <div className="text-[11px] text-emerald-700">
                                  <span className="font-bold">การป้องกัน/ควบคุม:</span> {st.prevention}
                                </div>
                              )}
                              {st.requiredEquipment && (
                                <div className="text-[11px] text-amber-700">
                                  <span className="font-bold">อุปกรณ์ที่ใช้ในขั้นตอนนี้:</span> {st.requiredEquipment}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 3. Required Equipment & Safety Devices (อุปกรณ์ที่ต้องใช้ & PPE) */}
                    <div className="bg-white/90 border border-indigo-100 p-4 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                          <HardHat className="w-3.5 h-3.5 text-indigo-600" />
                          อุปกรณ์ที่ต้องใช้ / Safety Devices & PPE
                        </h5>
                        <button
                          type="button"
                          onClick={() => {
                            setHarcExamActiveTab('equipment');
                            setIsHarcExamModalOpen(true);
                          }}
                          className="text-[10px] font-black uppercase tracking-tight text-indigo-600 hover:text-indigo-800"
                        >
                          + Configure in Exam Modal
                        </button>
                      </div>

                      <p className="text-[10px] text-slate-500 font-medium">
                        Select all mandatory PPE and physical safety devices required by workers to initiate this task:
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {requiredEquipmentDevices.map((item, idx) => {
                          const isChecked = checkedEquipment.includes(item);
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                if (isChecked) {
                                  setCheckedEquipment(checkedEquipment.filter(i => i !== item));
                                } else {
                                  setCheckedEquipment([...checkedEquipment, item]);
                                }
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 border select-none ${
                                isChecked
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm shadow-indigo-100'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <div className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[9px] ${
                                isChecked ? 'bg-white text-indigo-600' : 'border border-slate-300 bg-white'
                              }`}>
                                {isChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </div>
                              <span>{item}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Verification Checklist */}
                    {excelChecklist.length > 0 && (
                      <div className="bg-white/90 border border-indigo-100 p-4 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                            <ClipboardList className="w-3.5 h-3.5 text-cyan-600" />
                            Pre-Job Safety Verification Checklist
                          </h5>
                          <span className="text-[10px] font-bold text-slate-400">
                            {excelChecklist.length} Checkpoints
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {excelChecklist.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-2 text-xs text-slate-700 bg-slate-50 p-2 rounded-lg border border-slate-100">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className="truncate">{item}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  )}

                  <div className="pt-4 border-t border-slate-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <div>
                        <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">
                          Exact HARC Activity Process Steps &amp; Worker Follow-up
                        </label>
                        <p className="text-[11px] text-slate-500 font-medium">
                          Exact procedure per HARC step with AI step-by-step worker summary, hazard controls, and PPE.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => handleSummarizeHarcSteps()}
                          disabled={isSummarizingSteps || taskSteps.length === 0}
                          className={`text-[11px] font-black uppercase px-3 py-1.5 rounded-xl border flex items-center gap-1.5 transition-all ${
                            isSummarizingSteps || taskSteps.length === 0
                              ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600 shadow-sm shadow-indigo-100 active:scale-95'
                          }`}
                        >
                          {isSummarizingSteps ? (
                            <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {isSummarizingSteps ? 'Summarizing...' : 'AI Summarize Step-by-Step for Worker'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHarcExamActiveTab('matrix');
                            setIsHarcExamModalOpen(true);
                          }}
                          className="text-xs font-black uppercase text-indigo-600 hover:text-indigo-800 flex items-center gap-1 px-2 py-1"
                        >
                          <Layers className="w-3.5 h-3.5" /> Full Matrix Editor
                        </button>
                      </div>
                    </div>

                    <div className="space-y-4">
                      {taskSteps.map((step, idx) => (
                        <div key={idx} className="p-4 bg-white border-2 border-slate-200/80 rounded-2xl relative group shadow-sm hover:border-indigo-300 transition-all">
                          <button 
                            type="button"
                            onClick={() => setTaskSteps(taskSteps.filter((_, i) => i !== idx))}
                            className="absolute -top-2 -right-2 bg-red-500 text-white p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          
                          <div className="space-y-3">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 text-xs font-black flex items-center justify-center shrink-0">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                placeholder="Exact HARC Activity / Process Step (e.g., 1. De-energization & Zero Energy State)"
                                value={step.name}
                                onChange={(e) => {
                                  const newSteps = [...taskSteps];
                                  newSteps[idx].name = e.target.value;
                                  newSteps[idx].activity = e.target.value;
                                  setTaskSteps(newSteps);
                                }}
                                className="w-full text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none transition-all text-slate-800"
                              />
                              <button
                                type="button"
                                onClick={() => handleSummarizeHarcSteps(idx)}
                                disabled={summarizingStepIdx === idx || isSummarizingSteps}
                                title="AI summarize this step for easy worker follow-up"
                                className="shrink-0 px-2.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-black uppercase tracking-tight flex items-center gap-1 transition-all disabled:opacity-50"
                              >
                                {summarizingStepIdx === idx ? (
                                  <div className="w-3 h-3 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                                ) : (
                                  <Sparkles className="w-3 h-3" />
                                )}
                                <span className="hidden sm:inline">AI Summary</span>
                              </button>
                            </div>

                            {step.activity && step.activity !== step.name && (
                              <p className="text-[10px] font-semibold text-indigo-700 bg-indigo-50/70 border border-indigo-100 rounded-lg px-2.5 py-1">
                                HARC Activity Process: {step.activity}
                              </p>
                            )}

                            <textarea
                              rows={3}
                              placeholder="Exact HARC procedure / work step details aligned with Hazard, Prevention & Mitigation..."
                              value={step.description}
                              onChange={(e) => {
                                const newSteps = [...taskSteps];
                                newSteps[idx].description = e.target.value;
                                setTaskSteps(newSteps);
                              }}
                              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 focus:ring-2 focus:ring-indigo-500 outline-none resize-y font-medium text-slate-700 leading-relaxed"
                            />

                            {/* Hazard & Consequence Cards */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                              {/* Hazard */}
                              <div className="p-3 bg-red-50/80 border border-red-200 rounded-xl shadow-xs">
                                <label className="text-[9px] font-black uppercase text-red-700 tracking-wider flex items-center gap-1.5 mb-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" /> Operational Hazard (จุดเสี่ยง/อันตราย)
                                </label>
                                <textarea
                                  rows={2}
                                  placeholder="Document exact operational hazard from HARC..."
                                  value={step.hazard || ''}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].hazard = e.target.value;
                                    setTaskSteps(newSteps);
                                  }}
                                  className="w-full text-xs bg-white border border-red-200 rounded-lg p-2.5 outline-none text-red-950 font-medium resize-y focus:ring-2 focus:ring-red-400"
                                />
                              </div>

                              {/* Hazardous Consequence */}
                              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl shadow-xs">
                                <label className="text-[9px] font-black uppercase text-rose-700 tracking-wider flex items-center justify-between mb-1.5">
                                  <span className="flex items-center gap-1.5">
                                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" /> Hazardous Consequence (ผลกระทบ)
                                  </span>
                                  <span className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 border border-rose-200">
                                    Risk Impact
                                  </span>
                                </label>
                                <textarea
                                  rows={2}
                                  placeholder="Document specific hazardous consequence, harm, or injury severity..."
                                  value={step.consequence || ''}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].consequence = e.target.value;
                                    setTaskSteps(newSteps);
                                  }}
                                  className="w-full text-xs bg-white border border-rose-200 rounded-lg p-2.5 outline-none text-rose-950 font-semibold resize-y focus:ring-2 focus:ring-rose-400 placeholder:text-rose-300"
                                />
                              </div>
                            </div>

                            {/* HARC Prevention & Mitigation Controls (Aligned Pair) */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                              {/* HARC Prevention */}
                              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl shadow-xs">
                                <label className="text-[9px] font-black uppercase text-emerald-800 tracking-wider flex items-center gap-1.5 mb-1.5">
                                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> HARC Prevention Controls (มาตรการป้องกัน)
                                </label>
                                <textarea
                                  rows={2}
                                  placeholder="Exact HARC prevention controls before/during work (LOTO, barricade, permit)..."
                                  value={step.prevention || ''}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].prevention = e.target.value;
                                    setTaskSteps(newSteps);
                                  }}
                                  className="w-full text-xs bg-white border border-emerald-200 rounded-lg p-2 outline-none text-emerald-950 font-medium resize-y focus:ring-2 focus:ring-emerald-400"
                                />
                              </div>

                              {/* HARC Mitigation */}
                              <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl shadow-xs">
                                <label className="text-[9px] font-black uppercase text-sky-800 tracking-wider flex items-center gap-1.5 mb-1.5">
                                  <Shield className="w-3.5 h-3.5 text-sky-600 shrink-0" /> HARC Mitigation Controls (มาตรการบรรเทา/แก้ไขเมื่อเกิดเหตุ)
                                </label>
                                <textarea
                                  rows={2}
                                  placeholder="Exact HARC mitigation / recovery & emergency response if hazard occurs..."
                                  value={step.mitigation || ''}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].mitigation = e.target.value;
                                    setTaskSteps(newSteps);
                                  }}
                                  className="w-full text-xs bg-white border border-sky-200 rounded-lg p-2 outline-none text-sky-950 font-medium resize-y focus:ring-2 focus:ring-sky-400"
                                />
                              </div>
                            </div>

                            {/* Required PPE & AI Step-by-Step Processed Worker Summary */}
                            <div className="p-3 bg-gradient-to-br from-indigo-50/90 to-cyan-50/70 border border-indigo-200 rounded-xl space-y-2.5">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                                <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-lg">
                                  <label className="text-[9px] font-black uppercase text-amber-800 tracking-wider flex items-center gap-1.5 mb-1">
                                    <HardHat className="w-3.5 h-3.5 text-amber-600 shrink-0" /> Required PPE for this Step
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="Exact required PPE & tools (Helmet, Cut-5 Gloves, Goggles)..."
                                    value={step.requiredEquipment || ''}
                                    onChange={(e) => {
                                      const newSteps = [...taskSteps];
                                      newSteps[idx].requiredEquipment = e.target.value;
                                      setTaskSteps(newSteps);
                                    }}
                                    className="w-full text-xs bg-white border border-amber-200 rounded-lg px-2.5 py-1.5 outline-none text-amber-950 font-medium focus:ring-2 focus:ring-amber-400"
                                  />
                                </div>
                                <div className="p-2.5 bg-white/90 border border-indigo-100 rounded-lg">
                                  <label className="text-[9px] font-black uppercase text-indigo-800 tracking-wider flex items-center gap-1.5 mb-1">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" /> Safety Verification Checkpoint
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="Verification checkpoint before proceeding..."
                                    value={step.safetyVerification || ''}
                                    onChange={(e) => {
                                      const newSteps = [...taskSteps];
                                      newSteps[idx].safetyVerification = e.target.value;
                                      setTaskSteps(newSteps);
                                    }}
                                    className="w-full text-xs bg-white border border-indigo-100 rounded-lg px-2.5 py-1.5 outline-none text-slate-700 font-medium focus:ring-1 focus:ring-indigo-400"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                                <label className="text-[9px] font-black uppercase text-indigo-800 tracking-wider flex items-center gap-1.5">
                                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                  AI Processed Prevention &amp; Mitigation Guide (สำหรับ Worker เข้าใจง่าย)
                                </label>
                                <button
                                  type="button"
                                  onClick={() => handleSummarizeHarcSteps(idx)}
                                  disabled={summarizingStepIdx === idx || isSummarizingSteps}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-black uppercase tracking-wider flex items-center gap-1 transition-all disabled:opacity-50"
                                >
                                  {summarizingStepIdx === idx ? (
                                    <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  {summarizingStepIdx === idx ? 'Processing...' : 'AI Process Prevention & Mitigation'}
                                </button>
                              </div>
                              <textarea
                                rows={4}
                                placeholder="Click 'AI Process Prevention & Mitigation' to process Procedure + Hazard + Prevention + Mitigation into an easy-to-understand guide for the Worker..."
                                value={step.workerSummary || ''}
                                onChange={(e) => {
                                  const newSteps = [...taskSteps];
                                  newSteps[idx].workerSummary = e.target.value;
                                  setTaskSteps(newSteps);
                                }}
                                className="w-full text-xs bg-white/95 border border-indigo-200 rounded-lg p-2.5 outline-none text-indigo-950 font-medium leading-relaxed resize-y focus:ring-2 focus:ring-indigo-400"
                              />
                            </div>

                            <div className="flex flex-col gap-3">
                              <div className="flex items-center gap-3">
                                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                  <Camera className="w-3 h-3" /> Ref Photo:
                                </label>
                                <div className="flex items-center gap-2">
                                  <div className="relative">
                                    <input
                                      type="file"
                                      accept="image/*"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) {
                                          const reader = new FileReader();
                                          reader.onloadend = () => {
                                            const newSteps = [...taskSteps];
                                            newSteps[idx].referenceImage = reader.result as string;
                                            setTaskSteps(newSteps);
                                          };
                                          reader.readAsDataURL(file);
                                        }
                                      }}
                                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
                                    />
                                    <button type="button" className="text-[10px] font-bold bg-white border border-slate-200 rounded-lg px-3 py-1.5 hover:bg-slate-50 text-slate-600 transition-colors">
                                      {step.referenceImage ? 'Change Photo' : 'Upload Guide'}
                                    </button>
                                  </div>
                                  {step.referenceImage && (
                                    <div className="flex items-center gap-2">
                                      <button 
                                        type="button"
                                        onClick={() => setPreviewImage(step.referenceImage!)}
                                        className="h-8 w-8 rounded-lg border border-slate-200 overflow-hidden hover:ring-2 hover:ring-cyan-500 transition-all"
                                      >
                                        <img src={step.referenceImage} alt="Ref" className="w-full h-full object-cover" />
                                      </button>
                                      <button 
                                        type="button"
                                        onClick={() => {
                                          const newSteps = [...taskSteps];
                                          delete newSteps[idx].referenceImage;
                                          setTaskSteps(newSteps);
                                        }}
                                        className="text-red-500 hover:text-red-600"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                    <Calendar className="w-3 h-3" /> Date:
                                  </label>
                                  <input
                                    type="date"
                                    value={step.forecastDate || ''}
                                    onChange={(e) => {
                                      const newSteps = [...taskSteps];
                                      newSteps[idx].forecastDate = e.target.value;
                                      setTaskSteps(newSteps);
                                    }}
                                    className="text-[10px] font-bold bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-cyan-500 outline-none shadow-inner"
                                  />
                                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                    <Clock className="w-3 h-3" /> Time:
                                  </label>
                                  <input
                                    type="time"
                                    value={step.forecastEndTime}
                                    onChange={(e) => {
                                      const newSteps = [...taskSteps];
                                      newSteps[idx].forecastEndTime = e.target.value;
                                      setTaskSteps(newSteps);
                                    }}
                                    className="text-[10px] font-bold bg-white border border-slate-200 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-cyan-500 outline-none shadow-inner"
                                  />
                                </div>
                                <select
                                  value={step.situationStatus || 'Normal'}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].situationStatus = e.target.value as any;
                                    setTaskSteps(newSteps);
                                  }}
                                  className={`text-[9px] font-black uppercase tracking-tighter border rounded-lg px-2 py-1.5 outline-none transition-all ${
                                    step.situationStatus === 'HSE Issue' ? 'bg-red-50 text-red-600 border-red-100' :
                                    step.situationStatus === 'Quality Issue' ? 'bg-amber-50 text-amber-600 border-amber-100' :
                                    step.situationStatus === 'Delayed' ? 'bg-indigo-50 text-indigo-600 border-indigo-100' :
                                    'bg-slate-50 text-slate-600 border-slate-100'
                                  }`}
                                >
                                  <option value="Normal">Normal</option>
                                  <option value="HSE Issue">⚠️ HSE Issue</option>
                                  <option value="Quality Issue">🛡️ SQ Issue</option>
                                  <option value="Delayed">⏰ Delayed</option>
                                </select>
                              </div>
                              {(step.situationStatus && step.situationStatus !== 'Normal') && (
                                <input
                                  type="text"
                                  placeholder="Situation details (HSE/SQ/Delay reason)..."
                                  value={step.situationNote || ''}
                                  onChange={(e) => {
                                    const newSteps = [...taskSteps];
                                    newSteps[idx].situationNote = e.target.value;
                                    setTaskSteps(newSteps);
                                  }}
                                  className="w-full text-[10px] bg-white border border-red-100 rounded-lg px-2 py-1.5 focus:ring-1 focus:ring-red-400 outline-none"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setTaskSteps([...taskSteps, { 
                          name: `${taskSteps.length + 1}. Operational Activity`, 
                          activity: `${taskSteps.length + 1}. Operational Activity`, 
                          description: '', 
                          status: 'pending', 
                          forecastEndTime: '',
                          hazard: 'Pinch points and unexpected movement',
                          consequence: 'Crush injury or physical trauma to limbs',
                          prevention: 'Maintain line-of-fire safety and barrier isolation',
                          requiredEquipment: 'Helmet, Safety Glasses, Cut-5 Gloves, Steel-Toe Boots'
                        }])}
                        className="w-full py-4 border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 text-xs font-black uppercase tracking-widest hover:border-cyan-500 hover:text-cyan-600 hover:bg-cyan-50 transition-all flex items-center justify-center gap-2"
                      >
                        <Plus className="w-5 h-5" /> Add Project Step
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-slate-400 uppercase tracking-widest">Safety Verification</h3>
                  <div className="bg-amber-50 border border-amber-100 p-4 rounded-xl">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Shield className="w-4 h-4 text-amber-600" />
                        <span className="text-xs font-bold text-amber-800 uppercase">9 Lifesaving Rules Check</span>
                      </div>
                      <button 
                        type="button"
                        onClick={() => {
                          if (soloCheckedRules.length === 9) setSoloCheckedRules([]);
                          else setSoloCheckedRules(LIFESAVING_RULES.map(r => r.id));
                        }}
                        className="text-[9px] font-black text-amber-600 hover:text-amber-700 uppercase tracking-tighter bg-amber-100/50 px-2 py-1 rounded"
                      >
                        {soloCheckedRules.length === 9 ? 'Deselect All' : 'Select All'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3">
                      {LIFESAVING_RULES.map(rule => (
                        <div key={rule.id} className="flex flex-col gap-1">
                          <label className="flex items-center gap-3 p-2 hover:bg-white/50 rounded-lg cursor-pointer transition-colors">
                            <input 
                              type="checkbox"
                              checked={soloCheckedRules.includes(rule.id)}
                              onChange={e => {
                                if (e.target.checked) setSoloCheckedRules([...soloCheckedRules, rule.id]);
                                else setSoloCheckedRules(soloCheckedRules.filter(r => r !== rule.id));
                              }}
                              className="w-4 h-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                            />
                            <span className="text-[10px] font-bold text-slate-700">{rule.label}</span>
                          </label>
                              {soloCheckedRules.includes(rule.id) && (
                                <motion.div 
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  className="ml-9 px-3 py-2 bg-white/60 border-l-2 border-amber-400 rounded-r-lg"
                                >
                                  <div className="space-y-1.5">
                                    <span className="font-bold uppercase text-[8px] block text-amber-900">Safety Implementation Plan:</span>
                                    <textarea
                                      placeholder="Describe what you did before giving this assignment..."
                                      value={soloRuleComments[rule.id] || ''}
                                      onChange={e => setSoloRuleComments({ ...soloRuleComments, [rule.id]: e.target.value })}
                                      className="w-full p-2 text-[9px] bg-white border border-amber-200 rounded focus:outline-none focus:ring-1 focus:ring-amber-500 font-medium italic text-amber-900"
                                      rows={2}
                                    />
                                  </div>
                                </motion.div>
                              )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className={`p-4 rounded-xl border transition-all ${soloMethodVerified ? 'bg-emerald-50 border-emerald-100' : 'bg-slate-50 border-slate-200'}`}>
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input 
                        type="checkbox"
                        required
                        checked={soloMethodVerified}
                        onChange={e => setSoloMethodVerified(e.target.checked)}
                        className="w-5 h-5 rounded-lg border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-800 uppercase block">Method Verification</span>
                        <span className="text-[10px] text-slate-500 font-medium">I confirm the worker is using the correct method for this task.</span>
                      </div>
                    </label>
                  </div>
                </div>
              </div>

              <div className="pt-6 border-t border-slate-100 flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    {!newTaskTitle && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Title Required</p>}
                    {!newTaskWorker && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Worker Missing</p>}
                    {!newTaskDesc.trim() && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Desc Missing</p>}
                  </div>
                  <div className="space-y-1 text-right flex flex-col items-end">
                    {taskSteps.length === 0 && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Need Steps</p>}
                    {taskSteps.some(s => !s.name.trim() || !s.description.trim()) && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Steps Incomplete</p>}
                    {!editingTaskId && (soloCheckedRules.length === 0 || !soloMethodVerified) && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Safety Verification Required</p>}
                    {isHarcAssignedToWorker && requiredEquipmentDevices.length > 0 && checkedEquipment.length === 0 && <p className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-1"><AlertCircle className="w-2.5 h-2.5" /> Required PPE / Safety Devices Mandatory</p>}
                  </div>
                </div>

                <div className="flex justify-end gap-3 pb-2">
                  <button 
                    type="button" 
                    onClick={() => {
                      setIsSoloModalOpen(false);
                      setUploadedHarcFileName('');
                      setExcelSummary('');
                      setHarcPreliminaryRiskSummary('');
                      setHasHarcAnalysisDraft(false);
                      setIsHarcAssignedToWorker(false);
                      setSbsTransportConfirmed(false);
                      setExcelChecklist([]);
                      setCheckedEquipment([]);
                      setRequiredEquipmentDevices([]);
                      setEditingTaskId(null);
                      if (harcFileInputRef.current) harcFileInputRef.current.value = '';
                    }}
                    className="px-6 py-3 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    disabled={
                      !newTaskTitle || 
                      !newTaskWorker || 
                      !newTaskDesc.trim() || 
                      taskSteps.length === 0 || 
                      taskSteps.some(s => !s.name.trim() || !s.description.trim()) ||
                      (editingTaskId ? false : (soloCheckedRules.length === 0 || !soloMethodVerified)) ||
                      (isHarcAssignedToWorker && requiredEquipmentDevices.length > 0 && checkedEquipment.length === 0)
                    }
                    className={`px-8 py-3 text-sm font-black text-white rounded-xl shadow-lg transition-all transform active:scale-95 ${
                      newTaskTitle && 
                      newTaskWorker && 
                      newTaskDesc.trim() && 
                      taskSteps.length > 0 && 
                      !taskSteps.some(s => !s.name.trim() || !s.description.trim()) &&
                      (editingTaskId ? true : (soloCheckedRules.length > 0 && soloMethodVerified)) &&
                      (!isHarcAssignedToWorker || requiredEquipmentDevices.length === 0 || checkedEquipment.length > 0)
                      ? 'bg-cyan-500 hover:bg-cyan-600 shadow-cyan-200' 
                      : 'bg-slate-300 cursor-not-allowed opacity-60'
                    }`}
                  >
                    {editingTaskId ? 'Save Changes' : 'Confirm & Assign Third Party Task'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Harc Checklist & Exam Expert Review Modal */}
      <HarcChecklistExamModal
        isOpen={isHarcExamModalOpen}
        onClose={() => setIsHarcExamModalOpen(false)}
        steps={taskSteps}
        onUpdateSteps={(updated) => setTaskSteps(updated)}
        requiredEquipmentDevices={requiredEquipmentDevices}
        onUpdateRequiredEquipmentDevices={(devices) => setRequiredEquipmentDevices(devices)}
        checkedEquipment={checkedEquipment}
        onUpdateCheckedEquipment={(checked) => setCheckedEquipment(checked)}
        checklist={excelChecklist}
        onUpdateChecklist={(chk) => setExcelChecklist(chk)}
        summary={excelSummary}
        onUpdateSummary={(s) => setExcelSummary(s)}
        activeTab={harcExamActiveTab}
        workOrderTitle={newTaskTitle}
        workOrderWorker={
          newTaskWorker.startsWith('COMPANY_')
            ? `All ${newTaskWorker.replace('COMPANY_', '')} Employees`
            : (workers.find(w => w.uid === newTaskWorker)?.name || newTaskWorker || '')
        }
        workOrderPriority={newTaskPriority}
        workOrderEndDate={newTaskEndDate}
        onWordExported={(fileName) => {
          showToast(`Downloaded HARC steps to MS Word: ${fileName}`, 'success');
        }}
        onApplyAndSave={() => {
          setIsHarcExamModalOpen(false);
          showToast('HARC checklist and step matrix applied to project task', 'success');
        }}
      />

      {/* Notifications Overlay */}
      <div className="fixed top-6 right-6 z-[5000] flex flex-col gap-3 pointer-events-none">
        <AnimatePresence>
          {notifications.map((n) => (
            <motion.div
              key={n.id}
              initial={{ opacity: 0, x: 50, scale: 0.9 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2 } }}
              className={`pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl border backdrop-blur-md ${
                n.type === 'error' ? 'bg-red-500/90 border-red-400 text-white' :
                n.type === 'warning' ? 'bg-amber-500/90 border-amber-400 text-white' :
                'bg-slate-900/90 border-slate-700 text-white'
              }`}
            >
              <div className={`p-2 rounded-xl ${
                n.type === 'error' ? 'bg-red-400/30' :
                n.type === 'warning' ? 'bg-amber-400/30' :
                'bg-slate-700/50'
              }`}>
                {n.type === 'error' ? <AlertCircle className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
              </div>
              <p className="text-sm font-bold pr-4">{n.message}</p>
              <button 
                onClick={() => setNotifications(prev => prev.filter(notif => notif.id !== n.id))}
                className="p-1 hover:bg-white/10 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Global Zone Alerts */}
      <div className="fixed bottom-6 right-6 z-[9999] w-80 flex flex-col gap-3 pointer-events-none">
        <AnimatePresence>
          {zoneAlerts.map(alert => (
            <motion.div 
              key={alert.id}
              initial={{ opacity: 0, y: 20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
              className={`p-4 rounded-xl shadow-2xl border pointer-events-auto flex items-start gap-3 backdrop-blur-sm ${
                alert.type === 'enter' 
                  ? 'bg-emerald-50/95 border-emerald-200 shadow-emerald-500/10' 
                  : 'bg-red-50/95 border-red-200 shadow-red-500/10'
              }`}
            >
              {alert.type === 'enter' ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-6 h-6 text-red-500 shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <p className={`text-sm font-bold ${alert.type === 'enter' ? 'text-emerald-900' : 'text-red-900'}`}>
                  {alert.workerName} {alert.type === 'enter' ? 'entered' : 'exited'} {alert.zoneName}
                </p>
                {alert.zoneDescription && (
                  <p className={`text-[10px] mt-0.5 font-medium leading-tight ${alert.type === 'enter' ? 'text-emerald-700' : 'text-red-700'}`}>
                    {alert.zoneDescription}
                  </p>
                )}
                <p className={`text-[9px] mt-1 font-bold uppercase tracking-wider ${alert.type === 'enter' ? 'text-emerald-600' : 'text-red-600'}`}>
                  {format(alert.time, 'HH:mm:ss')}
                </p>
              </div>
              <button 
                onClick={() => setZoneAlerts(prev => prev.filter(a => a.id !== alert.id))}
                className={`p-1.5 rounded-lg transition-colors ${
                  alert.type === 'enter' 
                    ? 'text-emerald-600 hover:bg-emerald-100' 
                    : 'text-red-600 hover:bg-red-100'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Complete Task Confirmation Modal */}
      {taskToComplete && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="p-6">
              <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mb-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h3 className="text-xl font-black text-slate-800 mb-2">Complete Task?</h3>
              <p className="text-slate-500 text-sm">
                Are you sure you want to mark this task as completed? This action cannot be undone.
              </p>
            </div>
            <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              <button 
                onClick={() => setTaskToComplete(null)}
                className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={handleCompleteTask}
                className="px-4 py-2 text-sm font-bold text-white bg-emerald-500 hover:bg-emerald-600 rounded-lg shadow-lg shadow-emerald-500/20 transition-all transform active:scale-95"
              >
                Confirm Completion
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Task View Modal */}
      {isTaskViewModalOpen && selectedTaskForView && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
          <motion.div 
            id={`task-modal-content-${selectedTaskForView.id}`}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  selectedTaskForView.priority === 'High' ? 'bg-red-100 text-red-600' :
                  selectedTaskForView.priority === 'Medium' ? 'bg-amber-100 text-amber-600' :
                  'bg-slate-100 text-slate-600'
                }`}>
                  <ClipboardList className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Assignment Details</h3>
                  <p className="text-slate-500 text-xs font-bold uppercase tracking-wider">
                    {selectedTaskForView.isSoloTask ? 'Project Operation' : 'Area Assignment'} • {selectedTaskForView.status}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setIsTaskViewModalOpen(false)}
                className="p-2 hover:bg-slate-200 rounded-xl transition-colors text-slate-400"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="p-8 overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
                <div className="space-y-6">
                  <div>
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Task Title</label>
                    <p className="text-lg font-bold text-slate-900 leading-tight">{selectedTaskForView.title}</p>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Description</label>
                    <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">{selectedTaskForView.description || 'No description provided.'}</p>
                  </div>
                </div>
                <div className="space-y-6">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-3">Assignment Info</label>
                    <div className="space-y-4">
                      <div className="flex flex-col gap-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Created By:</label>
                        <div className="font-bold text-slate-700 text-sm">
                          {allUsers.find(u => u.uid === selectedTaskForView.assignedBy)?.name || 'Unknown'}
                        </div>
                      </div>
                      <div className="flex flex-col gap-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Assigned To:</label>
                        {canManageTasks ? (
                          <select 
                            value={selectedTaskForView.assignedTo}
                            onChange={async (e) => {
                              const newWorker = e.target.value;
                              const workerObj = workers.find(w => w.uid === newWorker);
                              await updateDoc(doc(db, 'tasks', selectedTaskForView.id), {
                                assignedTo: newWorker,
                                ...(workerObj?.company ? { company: workerObj.company } : {})
                              });
                              if (Array.isArray(selectedTaskForView.assetIds) && selectedTaskForView.assetIds.length > 0) {
                                const nowIso = new Date().toISOString();
                                await Promise.all(
                                  selectedTaskForView.assetIds.map((assetId) =>
                                    updateDoc(doc(db, 'assets', assetId), {
                                      physicalCheckTaskId: selectedTaskForView.id,
                                      physicalCheckAssignedTo: String(newWorker || ''),
                                      physicalCheckAssignedName: String(workerObj?.name || workerObj?.email || ''),
                                      physicalCheckAssignedAt: nowIso,
                                      physicalCheckAssignedBy: String(appUser?.name || appUser?.email || 'Supervisor')
                                    })
                                  )
                                );
                              }
                              setSelectedTaskForView({ ...selectedTaskForView, assignedTo: newWorker });
                              showToast('Assignee & Inventory physical check authorization updated', 'success');
                            }}
                            className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-cyan-500"
                          >
                            {workers.map(w => (
                              <option key={w.uid} value={w.uid}>{w.name}</option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs font-bold text-slate-800">{workers.find(w => w.uid === selectedTaskForView.assignedTo)?.name || 'Unknown'}</span>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Task Timeline:</label>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Start Date</span>
                            {canManageTasks ? (
                              <input 
                                type="date"
                                value={selectedTaskForView.date}
                                onChange={async (e) => {
                                  const newDate = e.target.value;
                                  await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { date: newDate });
                                  setSelectedTaskForView({ ...selectedTaskForView, date: newDate });
                                  showToast('Start date updated', 'success');
                                }}
                                className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-2 py-1.5"
                              />
                            ) : (
                              <span className="text-xs font-bold text-slate-800">{selectedTaskForView.date}</span>
                            )}
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">End Date</span>
                            {canManageTasks ? (
                              <input 
                                type="date"
                                value={selectedTaskForView.endDate || selectedTaskForView.date}
                                onChange={async (e) => {
                                  const newEndDate = e.target.value;
                                  await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { endDate: newEndDate });
                                  setSelectedTaskForView({ ...selectedTaskForView, endDate: newEndDate });
                                  showToast('End date updated', 'success');
                                }}
                                className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-2 py-1.5"
                              />
                            ) : (
                              <span className="text-xs font-bold text-slate-800">{selectedTaskForView.endDate || 'N/A'}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Timing:</label>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">Start Time</span>
                            {canManageTasks ? (
                              <select 
                                value={selectedTaskForView.startTime || '09:00'}
                                onChange={async (e) => {
                                  const newStartTime = e.target.value;
                                  await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { startTime: newStartTime });
                                  setSelectedTaskForView({ ...selectedTaskForView, startTime: newStartTime });
                                  showToast('Start time updated', 'success');
                                }}
                                className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-2 py-1.5"
                              >
                                {timeSlots.map(t => <option key={t} value={t}>{t}</option>)}
                              </select>
                            ) : (
                              <span className="text-xs font-bold text-slate-800">{selectedTaskForView.startTime || 'N/A'}</span>
                            )}
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-500 uppercase font-bold block mb-1">End Time</span>
                            {canManageTasks ? (
                              <select 
                                value={selectedTaskForView.endTime || '18:00'}
                                onChange={async (e) => {
                                  const newEndTime = e.target.value;
                                  await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { endTime: newEndTime });
                                  setSelectedTaskForView({ ...selectedTaskForView, endTime: newEndTime });
                                  showToast('End time updated', 'success');
                                }}
                                className="w-full text-[10px] font-bold bg-white border border-slate-200 rounded px-2 py-1.5"
                              >
                                {timeSlots.map(t => <option key={t} value={t}>{t}</option>)}
                              </select>
                            ) : (
                              <span className="text-xs font-bold text-slate-800">{selectedTaskForView.endTime || 'N/A'}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Update Priority:</label>
                        <select 
                          value={selectedTaskForView.priority}
                          onChange={async (e) => {
                            const newPriority = e.target.value as any;
                            await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { priority: newPriority });
                            setSelectedTaskForView({ ...selectedTaskForView, priority: newPriority });
                            showToast('Priority updated', 'success');
                          }}
                          className="w-full text-[10px] font-bold uppercase bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-cyan-500 shadow-sm"
                        >
                          <option value="Low">Low</option>
                          <option value="Medium">Medium</option>
                          <option value="High">High</option>
                        </select>
                      </div>

                      {canManageTasks && (
                        <div className="flex flex-col gap-2 pt-2 border-t border-slate-100">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Update Status:</label>
                          <select 
                            value={selectedTaskForView.status}
                            onChange={async (e) => {
                              const newStatus = e.target.value as any;
                              await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { status: newStatus });
                              setSelectedTaskForView({ ...selectedTaskForView, status: newStatus });
                              showToast('Status modified', 'success');
                            }}
                            className="w-full text-[10px] font-bold uppercase bg-white border border-slate-200 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                          >
                            <option value="pending">Pending</option>
                            <option value="in-progress">In Progress</option>
                            <option value="completed">Completed</option>
                            <option value="verified">Verified</option>
                            <option value="rejected">Rejected</option>
                          </select>
                        </div>
                      )}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500 font-medium">Priority:</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-black uppercase ${
                          selectedTaskForView.priority === 'High' ? 'bg-red-100 text-red-700' :
                          selectedTaskForView.priority === 'Medium' ? 'bg-amber-100 text-amber-700' :
                          'bg-slate-100 text-slate-700'
                        }`}>
                          {selectedTaskForView.priority}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500 font-medium">End Date:</span>
                        <span className="text-xs font-bold text-slate-800">{selectedTaskForView.endDate ? format(parseTaskTime(selectedTaskForView.endTime || '23:59', selectedTaskForView.endDate), 'PPp') : 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                  
                  {selectedTaskForView.startTime && (
                    <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-100">
                      <label className="text-[10px] font-black text-emerald-600 uppercase tracking-widest block mb-3">Operation Timing</label>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-emerald-700 font-medium">Started At:</span>
                          <span className="text-xs font-bold text-emerald-900">{format(parseTaskTime(selectedTaskForView.startTime, selectedTaskForView.date), 'HH:mm:ss')}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-emerald-700 font-medium">Duration:</span>
                          <span className="text-xs font-bold text-emerald-900">{differenceInMinutes(now, parseTaskTime(selectedTaskForView.startTime, selectedTaskForView.date))}m active</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {selectedTaskForView.isSoloTask && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <Shield className="w-5 h-5 text-cyan-500" /> 
                    Solo Safety Verification Checklist
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {LIFESAVING_RULES.filter(rule => selectedTaskForView.checkedRules?.includes(rule.id)).map(rule => (
                      <div key={rule.id} className="p-4 bg-slate-50 rounded-xl border border-slate-100 hover:border-cyan-200 transition-colors">
                        <div className="flex items-start gap-3">
                          <div className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center shrink-0 mt-0.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-900 mb-1">{rule.label}</p>
                            <p className="text-[10px] text-slate-500 leading-tight mb-2">{rule.detail}</p>
                            {selectedTaskForView.ruleComments?.[rule.id] && (
                              <div className="bg-white p-2 rounded border border-slate-200">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Worker Comment:</p>
                                <p className="text-[10px] text-slate-700 italic">"{selectedTaskForView.ruleComments[rule.id]}"</p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-6 p-4 bg-cyan-50 rounded-xl border border-cyan-100 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-cyan-600 shadow-sm">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-cyan-900">Method Statement Verified</p>
                      <p className="text-[10px] text-cyan-700">Worker has confirmed they understand and will follow the approved method for this solo task.</p>
                    </div>
                  </div>
                </div>
              )}

              {(selectedTaskForView.excelSummary || (selectedTaskForView.excelChecklist && selectedTaskForView.excelChecklist.length > 0)) && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-emerald-600" />
                      HARC Hazard Analysis & Safety Verification Checklist
                    </h4>
                    {selectedTaskForView.workerSafetyVerification?.isFullyVerified ? (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full flex items-center gap-1.5 shadow-sm">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Fully Verified by Worker
                      </span>
                    ) : (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 px-3 py-1 rounded-full flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" /> Safety Verification In-Progress
                      </span>
                    )}
                  </div>

                  {selectedTaskForView.excelSummary && (
                    <div className="p-4 bg-cyan-50/70 border border-cyan-200/80 rounded-2xl mb-4">
                      <p className="text-[10px] font-black text-cyan-800 uppercase tracking-widest mb-1.5 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-cyan-600" /> HARC Scope & Operational Controls
                      </p>
                      <p className="text-xs text-cyan-950 font-medium leading-relaxed whitespace-pre-wrap">{selectedTaskForView.excelSummary}</p>
                    </div>
                  )}

                  {selectedTaskForView.excelChecklist && selectedTaskForView.excelChecklist.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2 px-1">
                        <span>Required Safety Controls & Equipment</span>
                        <span>
                          Worker Verified: {selectedTaskForView.workerSafetyVerification?.verifiedItems?.length || 0} / {selectedTaskForView.excelChecklist.length}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {selectedTaskForView.excelChecklist.map((item, idx) => {
                          const isWorkerVerified = selectedTaskForView.workerSafetyVerification?.verifiedItems?.includes(item);
                          const isSupervisorChecked = selectedTaskForView.checkedEquipment?.includes(item);
                          return (
                            <div 
                              key={idx} 
                              className={`p-3 rounded-xl border flex items-start gap-3 transition-all ${
                                isWorkerVerified 
                                  ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950' 
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              <div className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                isWorkerVerified ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-400'
                              }`}>
                                {isWorkerVerified ? <Check className="w-3 h-3 stroke-[3]" /> : <Shield className="w-3 h-3" />}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-semibold leading-tight">{item}</p>
                                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                  {isWorkerVerified && (
                                    <span className="text-[9px] font-bold uppercase text-emerald-700 bg-emerald-100/80 px-1.5 py-0.5 rounded">
                                      Worker Verified
                                    </span>
                                  )}
                                  {isSupervisorChecked && (
                                    <span className="text-[9px] font-bold uppercase text-cyan-700 bg-cyan-100/80 px-1.5 py-0.5 rounded">
                                      Supervisor Mandated
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {selectedTaskForView.workerSafetyVerification && (
                    <div className="mt-3 p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs text-slate-600">
                      <span className="font-medium">
                        Verification Signed by: <strong className="text-slate-800">{selectedTaskForView.workerSafetyVerification.verifiedBy}</strong>
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {format(new Date(selectedTaskForView.workerSafetyVerification.verifiedAt), 'PP p')}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {selectedTaskForView.steps && selectedTaskForView.steps.length > 0 && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                    <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                      <ClipboardList className="w-5 h-5 text-indigo-500" /> 
                      Task Timeline &amp; Step-by-Step Risk Prevention
                    </h4>
                    {canManageTasks && (
                      <button
                        type="button"
                        disabled={isClarifyingViewSteps}
                        onClick={async () => {
                          if (!selectedTaskForView?.steps?.length) return;
                          setIsClarifyingViewSteps(true);
                          try {
                            const res = await fetch('/api/summarize-harc-steps', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                taskTitle: selectedTaskForView.title,
                                taskDescription: selectedTaskForView.description,
                                steps: selectedTaskForView.steps
                              })
                            });
                            const data = await res.json().catch(() => ({}));
                            if (!res.ok) {
                              throw new Error(data?.error || 'Failed to clarify HARC steps');
                            }
                            const summaries: Array<{ stepIndex: number; workerSummary: string }> = Array.isArray(data?.summaries) ? data.summaries : [];
                            const updatedSteps = selectedTaskForView.steps.map((st, sIdx) => {
                              const matched = summaries.find(item => item.stepIndex === sIdx);
                              return matched?.workerSummary ? { ...st, workerSummary: matched.workerSummary } : st;
                            });
                            await updateDoc(doc(db, 'tasks', selectedTaskForView.id), { steps: updatedSteps });
                            setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
                            showToast('AI clarified all steps (Risk, Prevention, Mitigation & PPE) for worker', 'success');
                          } catch (err) {
                            showToast(formatErrorMessage(err), 'error');
                          } finally {
                            setIsClarifyingViewSteps(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-60"
                      >
                        {isClarifyingViewSteps ? (
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {isClarifyingViewSteps ? 'Clarifying Steps...' : 'AI Clarify Risk, Prevention & PPE for Worker'}
                      </button>
                    )}
                  </div>
                  <div className="space-y-4">
                    {selectedTaskForView.steps.map((step, idx) => (
                      <div key={idx} className={`p-5 border rounded-2xl flex flex-col gap-3 transition-all ${
                        step.status === 'completed' ? 'bg-emerald-50/50 border-emerald-200 shadow-sm' :
                        step.status === 'in-progress' ? 'bg-indigo-50/50 border-indigo-200 shadow-sm' :
                        'bg-slate-50 border-slate-200'
                      }`}>
                         <div>
                           <div className="flex items-center justify-between mb-2">
                             <h5 className="font-black text-slate-900 text-sm flex items-center gap-2">
                               <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 text-xs flex items-center justify-center font-mono">
                                 {idx + 1}
                                </span>
                               {step.name}
                             </h5>
                             <div className="flex items-center gap-2">
                               {step.isVerified ? (
                                 <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                   <Check className="w-3 h-3" /> Safety Confirmed
                                 </span>
                               ) : (
                                 <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                                   Pending Safety Check
                                 </span>
                               )}
                               <span className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full ${
                                 step.status === 'completed' ? 'bg-emerald-200 text-emerald-900' :
                                 step.status === 'in-progress' ? 'bg-indigo-200 text-indigo-900' :
                                 'bg-slate-200 text-slate-700'
                               }`}>
                                 {step.status}
                               </span>
                             </div>
                           </div>
                           
                           {/* Step Procedure Description (CSS selector 1) */}
                           <p className="text-xs text-slate-800 bg-white border border-slate-200/90 rounded-xl p-3 ml-8 mb-3 leading-relaxed whitespace-pre-wrap font-medium">
                             <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                               Work Procedure / Exact Step to Follow (ขั้นตอนการปฏิบัติงาน)
                             </span>
                             {step.description}
                           </p>
                           
                           {/* Risk Awareness, Prevention, and Mitigation & Mandatory PPE Cards (CSS selectors 2, 3, 4) */}
                           <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pl-8 my-3">
                             {(step.hazard || step.consequence) && (
                               <div className="p-3 bg-red-50/80 border border-red-200 rounded-xl space-y-1.5">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-red-700 uppercase tracking-wider">
                                   <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                   Risk &amp; Hazard Awareness (ระวังขณะทำงาน)
                                 </div>
                                 <p className="text-[10px] font-semibold text-red-700/80">
                                   Be alert to this hazard while working:
                                 </p>
                                 {step.hazard && (
                                   <p className="text-xs text-red-950 font-semibold leading-snug">{step.hazard}</p>
                                 )}
                                 {step.consequence && (
                                   <p className="text-[11px] text-rose-900 bg-rose-100/70 border border-rose-200 rounded-lg px-2 py-1 leading-snug">
                                     <span className="font-black uppercase text-[9px] text-rose-700 block">Potential Harm (ผลกระทบที่อาจเกิด):</span>
                                     {step.consequence}
                                   </p>
                                 )}
                               </div>
                             )}

                             {step.prevention && (
                               <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-1.5">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-emerald-800 uppercase tracking-wider">
                                   <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                   How to Prevent (ป้องกันไม่ให้เกิดเหตุ)
                                 </div>
                                 <p className="text-[10px] font-semibold text-emerald-700/80">
                                   Follow these controls before &amp; during work:
                                 </p>
                                 <p className="text-xs text-emerald-950 font-medium leading-snug">{step.prevention}</p>
                               </div>
                             )}

                             {(step.mitigation || step.requiredEquipment) && (
                               <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-1.5">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-amber-800 uppercase tracking-wider">
                                   <HardHat className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                   Mitigation &amp; Mandatory PPE (ลดอันตราย &amp; PPE ต้องใส่)
                                 </div>
                                 {step.mitigation && (
                                   <div className="text-xs text-sky-950 bg-sky-50/90 border border-sky-200 rounded-lg px-2 py-1.5 leading-snug">
                                     <span className="font-black uppercase text-[9px] text-sky-800 block">Reduce Harm / Mitigation (วิธีบรรเทา/แก้ไข):</span>
                                     {step.mitigation}
                                   </div>
                                 )}
                                 {step.requiredEquipment && (
                                   <div className="text-xs text-amber-950 bg-white/90 border border-amber-300 rounded-lg px-2 py-1.5 leading-snug font-semibold">
                                     <span className="font-black uppercase text-[9px] text-amber-800 block">Must Wear PPE While Working (ต้องสวมใส่):</span>
                                     {step.requiredEquipment}
                                   </div>
                                 )}
                               </div>
                             )}
                           </div>

                           {step.workerSummary && (
                             <div className="ml-8 mb-3 p-3.5 bg-gradient-to-br from-indigo-50/90 to-cyan-50/70 border border-indigo-200 rounded-xl">
                               <p className="text-[10px] font-black uppercase tracking-wider text-indigo-800 mb-1 flex items-center gap-1.5">
                                 <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                 Easy Worker Follow-Up Guide (สรุปเข้าใจง่ายสำหรับผู้ปฏิบัติงาน)
                               </p>
                               <p className="text-xs text-indigo-950 font-medium leading-relaxed whitespace-pre-wrap">{step.workerSummary}</p>
                             </div>
                           )}

                           {step.safetyVerification && (
                             <div className="ml-8 p-2.5 bg-indigo-50/80 border border-indigo-200 rounded-xl flex items-center justify-between gap-3 text-xs text-indigo-950 mb-3">
                               <div className="flex items-center gap-2">
                                 <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0" />
                                 <span><strong className="font-bold">Verification Checkpoint:</strong> {step.safetyVerification}</span>
                               </div>
                               {step.verifiedAt && (
                                 <span className="text-[10px] font-mono text-indigo-700 shrink-0">
                                   Verified: {format(new Date(step.verifiedAt), 'HH:mm')}
                                 </span>
                               )}
                             </div>
                           )}

                           <div className="flex flex-wrap items-center gap-4 pl-8">
                             {step.forecastEndTime && (
                               <div className="flex items-center gap-1.5 text-[10px] font-black uppercase text-indigo-600 bg-indigo-50 px-2 py-1 rounded">
                                 <Clock className="w-3.5 h-3.5" />
                                 Forecast: {step.forecastEndTime}
                               </div>
                             )}
                             {(step.situationStatus && step.situationStatus !== 'Normal') && (
                               <div className={`flex items-center gap-1.5 text-[10px] font-black uppercase px-2 py-1 rounded ${
                                 step.situationStatus === 'HSE Issue' ? 'bg-red-100 text-red-700' :
                                 step.situationStatus === 'Quality Issue' ? 'bg-amber-100 text-amber-700' :
                                 'bg-blue-100 text-blue-700'
                               }`}>
                                 <AlertTriangle className="w-3.5 h-3.5" />
                                 {step.situationStatus}
                               </div>
                             )}
                           </div>
                           
                           {/* Step Situations Log */}
                           {step.situations && step.situations.length > 0 && (
                             <div className="mt-4 space-y-2">
                               <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Reported Issues</p>
                               {step.situations.map((sit, sitIdx) => (
                                 <div key={sitIdx} className="p-3 bg-red-50/50 border border-red-100 rounded-xl relative overflow-hidden group">
                                   <div className="flex items-center justify-between mb-1">
                                     <span className={`text-[9px] font-black uppercase tracking-tighter ${
                                       sit.status === 'HSE Issue' ? 'text-red-600' :
                                       sit.status === 'Quality Issue' ? 'text-amber-600' : 'text-blue-600'
                                     }`}>
                                       {sit.status}
                                     </span>
                                     <span className="text-[8px] font-bold text-slate-400">{format(new Date(sit.createdAt), 'PP p')}</span>
                                   </div>
                                   <p className="text-xs text-slate-700 leading-relaxed font-medium break-words whitespace-pre-wrap">{sit.note}</p>
                                   <div className="absolute top-0 right-0 w-1 h-full bg-red-500 opacity-20" />
                                 </div>
                               ))}
                             </div>
                           )}

                           {step.situationNote && (
                             <div className="mt-3 p-3 bg-red-50 border border-red-100 rounded-xl">
                               <p className="text-[10px] font-black text-red-400 uppercase tracking-widest mb-1">Legacy Situation Note:</p>
                               <p className="text-xs text-red-900 leading-relaxed italic break-words">"{step.situationNote}"</p>
                             </div>
                           )}
                         </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedTaskForView.completionNote && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Worker's Completion Note:</label>
                    <p className="text-sm text-slate-700 italic">"{selectedTaskForView.completionNote}"</p>
                  </div>
                </div>
              )}

              {feedback.filter(f => f.taskId === selectedTaskForView.id).length > 0 && (
                <div className="mt-8 pt-8 border-t border-slate-100">
                  <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-blue-500" /> 
                    Linked QHSE Reports & Feedback
                  </h4>
                  <div className="space-y-4">
                    {feedback.filter(f => f.taskId === selectedTaskForView.id).map(f => (
                      <div key={f.id} className="p-5 border border-blue-100 bg-blue-50/30 rounded-2xl relative overflow-hidden group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${
                              f.type === 'safety' ? 'bg-red-100 text-red-700' :
                              f.type === 'equipment' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
                            }`}>
                              {f.type}
                            </span>
                            <span className="text-[10px] font-black text-slate-800 uppercase">{f.userName}</span>
                          </div>
                          <span className="text-[9px] font-bold text-slate-400">{format(new Date(f.createdAt), 'PP p')}</span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed font-medium break-words">{f.description}</p>
                        {f.targetUserName && (
                          <p className="text-[10px] font-bold text-indigo-700 mt-1">
                            Directed to Assigner: {f.targetUserName}{f.assetName ? ` • Item: ${f.assetName}` : ''}
                          </p>
                        )}
                        {f.supervisorReply && (
                          <div className="mt-2 p-2.5 bg-white border border-indigo-200 rounded-xl text-xs text-indigo-950">
                            <span className="text-[9px] font-black uppercase text-indigo-700 block">
                              Reply from {f.repliedByName || 'Assigner'}:
                            </span>
                            <span>{f.supervisorReply}</span>
                          </div>
                        )}
                        <div className="mt-3 pt-3 border-t border-blue-100 flex items-center justify-between gap-2 flex-wrap">
                          <span className={`text-[9px] font-black uppercase tracking-tighter ${
                            f.status === 'resolved' ? 'text-emerald-600' : 'text-slate-400'
                          }`}>
                            Status: {f.status}
                          </span>
                          <div className="flex items-center gap-1.5 flex-1 max-w-sm">
                            <input
                              type="text"
                              placeholder="Reply to worker..."
                              value={supervisorReplyDrafts[f.id] || ''}
                              onChange={(e) => setSupervisorReplyDrafts(prev => ({ ...prev, [f.id]: e.target.value }))}
                              className="flex-1 px-2.5 py-1 bg-white border border-blue-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <button
                              type="button"
                              disabled={sendingFeedbackReplyId === f.id || !(supervisorReplyDrafts[f.id] || '').trim()}
                              onClick={() => handleReplyToFeedback(f.id)}
                              className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black uppercase rounded-lg disabled:opacity-50 cursor-pointer"
                            >
                              Reply
                            </button>
                          </div>
                        </div>
                        <div className="absolute top-0 right-0 w-1 h-full bg-blue-500 opacity-20" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
              {canManageTasks && (
                <>
                  <button
                    onClick={() => {
                      setProjectSubTab('gantt');
                      setIsTaskViewModalOpen(false);
                    }}
                    className="px-6 py-3 bg-slate-200 text-slate-700 rounded-xl font-bold hover:bg-slate-300 transition-all active:scale-95 flex items-center gap-2"
                  >
                    <BarChart2 className="w-4 h-4 text-cyan-600" /> Timeline
                  </button>
                  <button
                    onClick={() => {
                      handleEditTask(selectedTaskForView);
                      setIsTaskViewModalOpen(false);
                    }}
                    className="px-6 py-3 bg-indigo-100 text-indigo-700 rounded-xl font-bold hover:bg-indigo-200 transition-all active:scale-95"
                  >
                    Edit Task
                  </button>
                  {isAdmin && (
                    <button
                      onClick={() => {
                        if (confirm('Delete this task permanently? This action cannot be undone.')) {
                          handleDeleteTask(selectedTaskForView.id);
                          setIsTaskViewModalOpen(false);
                        }
                      }}
                      className="px-6 py-3 bg-red-50 text-red-600 rounded-xl font-bold hover:bg-red-100 transition-all active:scale-95 mr-auto flex items-center gap-2"
                    >
                      <Trash2 className="w-4 h-4" /> Delete Task
                    </button>
                  )}
                </>
              )}
              {selectedTaskForView.status === 'completed' && (
                <>
                  <button 
                    onClick={() => {
                      handleVerifyTask(selectedTaskForView.id, false);
                      setIsTaskViewModalOpen(false);
                    }}
                    className="px-6 py-3 bg-red-100 text-red-700 rounded-xl font-bold hover:bg-red-200 transition-all active:scale-95"
                  >
                    Reject Task
                  </button>
                  <button 
                    onClick={() => {
                      handleVerifyTask(selectedTaskForView.id, true);
                      setIsTaskViewModalOpen(false);
                    }}
                    className="px-6 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all active:scale-95 shadow-lg shadow-emerald-200"
                  >
                    Verify & Validate
                  </button>
                </>
              )}
              <button 
                onClick={() => exportTaskToPDF(selectedTaskForView)}
                className="px-6 py-3 bg-cyan-50 text-cyan-700 border border-cyan-200 rounded-xl font-bold hover:bg-cyan-100 transition-all active:scale-95 flex items-center gap-2 pdf-hide"
              >
                <Download className="w-5 h-5" /> Download PDF
              </button>
              <button 
                onClick={() => setIsTaskViewModalOpen(false)}
                className="px-8 py-3 bg-slate-800 text-white rounded-xl font-bold hover:bg-slate-900 transition-all active:scale-95 shadow-lg shadow-slate-200 pdf-hide"
              >
                Close Details
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* AI Analysis Modal */}
      <AnimatePresence>
        {analysisResult && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-8 bg-indigo-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center backdrop-blur-md">
                    <TrendingUp className="w-6 h-6 text-white" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black uppercase tracking-tight">AI Task Analysis</h3>
                    <p className="text-indigo-100 text-xs font-medium uppercase tracking-widest mt-0.5">Automated Intelligence Summary</p>
                  </div>
                </div>
                <button 
                  onClick={() => setAnalysisResult(null)}
                  className="p-2 hover:bg-white/10 rounded-xl transition-all"
                >
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <div className="p-8 overflow-y-auto custom-scrollbar bg-slate-50/50 touch-pan">
                <div className="article-content">
                  <Markdown>{analysisResult}</Markdown>
                </div>
              </div>
              
              <div className="p-6 border-t border-slate-100 bg-white flex justify-end">
                <button 
                  onClick={() => setAnalysisResult(null)}
                  className="px-8 py-3 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-all active:scale-95 shadow-xl shadow-slate-200"
                >
                  Confirm & Dismiss
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {projectAnalysis && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-[2rem] shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-10 bg-gradient-to-br from-indigo-700 via-indigo-600 to-cyan-500 text-white flex items-center justify-between relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl -mr-32 -mt-32" />
                <div className="flex items-center gap-6 relative z-10">
                  <div className="w-16 h-16 rounded-3xl bg-white/20 flex items-center justify-center backdrop-blur-xl border border-white/30 shadow-2xl">
                    <TrendingUp className="w-8 h-8 text-white" />
                  </div>
                  <div>
                    <h3 className="text-3xl font-black uppercase tracking-tight">AI Strategic Summary</h3>
                    <p className="text-indigo-100 text-sm font-bold uppercase tracking-[0.2em] mt-1 opacity-80">Project Overview & Action Plan</p>
                  </div>
                </div>
                <button 
                  onClick={() => setProjectAnalysis(null)}
                  className="p-3 hover:bg-white/20 rounded-2xl transition-all relative z-10"
                >
                  <X className="w-8 h-8" />
                </button>
              </div>
              
              <div className="p-10 overflow-y-auto custom-scrollbar bg-white">
                <div className="prose prose-slate max-w-none prose-lg prose-headings:font-black prose-headings:uppercase prose-headings:tracking-tight prose-headings:text-indigo-600 prose-p:leading-relaxed prose-li:leading-relaxed">
                  <Markdown>{projectAnalysis}</Markdown>
                </div>
              </div>
              
              <div className="p-8 border-t border-slate-100 bg-slate-50 flex justify-between items-center px-10">
                <p className="text-[11px] font-black text-slate-400 uppercase tracking-widest">
                  Auto-Generated from QHSE Reports & Project Data
                </p>
                <div className="flex gap-4">
                  <button 
                    onClick={() => {
                      const blob = new Blob([projectAnalysis], { type: 'text/plain' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `Project-AI-Summary-${selectedCompanyDashboard}.txt`;
                      a.click();
                    }}
                    className="px-6 py-3 bg-white text-slate-700 border border-slate-200 rounded-xl font-bold hover:bg-slate-50 transition-all active:scale-95"
                  >
                    Export Text
                  </button>
                  <button 
                    onClick={() => setProjectAnalysis(null)}
                    className="px-10 py-3 bg-slate-900 text-white rounded-xl font-bold hover:bg-slate-800 transition-all active:scale-95 shadow-2xl shadow-slate-200"
                  >
                    Close Report
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
