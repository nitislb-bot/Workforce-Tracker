import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth, AppUser } from './AuthContext';
import { useToast } from './ToastContext';
import { db, handleFirestoreError, OperationType, formatErrorMessage, saveLocalCache, loadLocalCache } from './firebase';
import { doc, updateDoc, collection, addDoc, query, where, onSnapshot, or } from 'firebase/firestore';
import { MapContainer, TileLayer, Marker, Popup, useMap, Polyline, Polygon } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Play, Pause, Square, AlertTriangle, AlertCircle, Calendar as CalendarIcon, CheckCircle, ExternalLink, Clock, Menu, X as CloseIcon, ClipboardList, Wrench, Search, Filter, Minimize2, Maximize2, X, Footprints, Check, MessageSquare, Users, Download, Plus, Camera, User, Shield, ShieldCheck, ShieldAlert, CheckSquare, HardHat, Scan, QrCode, Box, Scale, MapPin, Package, Lock, UserCheck, ZoomIn, Send, Sparkles } from 'lucide-react';
import { format, differenceInMinutes } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import { toPng } from 'html-to-image';
import CertificateDashboard from './components/CertificateDashboard';
import { InventoryScannerModal } from './components/InventoryScannerModal';
import { InventoryManager } from './components/InventoryManager';
import { PhotoZoomModal, MobileZoomPanWrapper } from './components/PhotoZoomModal';
import { InventoryAsset } from './types/inventory';
import { getAssetPhotos, compressImageToDataUrl, MAX_INVENTORY_PHOTOS } from './utils/imageHelpers';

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

interface Task {
  id: string;
  title: string;
  description: string;
  assignedTo: string;
  assignedBy: string;
  assignedByName?: string;
  assignedByRole?: string;
  date: string;
  maxDuration?: number;
  status: 'pending' | 'in-progress' | 'completed' | 'verified' | 'rejected';
  createdAt: string;
  priority?: 'Low' | 'Medium' | 'High';
  startTime?: string;
  endTime?: string;
  startLocation?: { lat: number; lng: number };
  isSoloTask?: boolean;
  checkedRules?: string[];
  ruleComments?: Record<string, string>;
  excelSummary?: string;
  excelChecklist?: string[];
  checkedEquipment?: string[];
  requiredEquipmentDevices?: string[];
  workerSafetyVerification?: {
    verifiedItems: string[];
    verifiedAt: string;
    verifiedBy: string;
    isFullyVerified: boolean;
    notes?: string;
    acknowledgedEquipment?: string[];
  };
  isOutsourced?: boolean;
  assetIds?: string[];
  company?: string;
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
}

interface Asset extends Partial<InventoryAsset> {
  id: string;
  name: string;
  type: string;
  status: InventoryAsset['status'];
}

interface FeedbackItem {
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

// Helper component to update map center when location changes
function MapUpdater({ center, isSidebarOpen }: { center: { lat: number; lng: number } | null, isSidebarOpen: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.flyTo([center.lat, center.lng], map.getZoom());
    }
  }, [center, map]);

  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 400); // Wait for sidebar transition
    return () => clearTimeout(timer);
  }, [isSidebarOpen, map]);

  return null;
}

const parseTaskTime = (timeStr?: string, dateStr?: string) => {
  if (!timeStr) return new Date();
  if (timeStr.includes('T')) return new Date(timeStr);
  const fallBackDate = dateStr || new Date().toISOString().split('T')[0];
  const tStr = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${fallBackDate}T${tStr}`);
};

export default function WorkerDashboard() {
  const { appUser, logout } = useAuth();
  const { showToast } = useToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [workZones, setWorkZones] = useState<WorkZone[]>([]);
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lng: number; heading?: number | null } | null>(null);
  const [locationHistory, setLocationHistory] = useState<[number, number][]>([]);
  const [steps, setSteps] = useState(0);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [elapsedMinutes, setElapsedMinutes] = useState(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth >= 768);
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [activeTab, setActiveTab] = useState('My Assignments');
  const [isMapMinimized, setIsMapMinimized] = useState(true);
  const [isMapClosed, setIsMapClosed] = useState(false);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [filterAssignedToMe, setFilterAssignedToMe] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [selectedTaskForView, setSelectedTaskForView] = useState<Task | null>(null);
  const [isInventoryScannerOpen, setIsInventoryScannerOpen] = useState(false);
  const [selectedAssetForScan, setSelectedAssetForScan] = useState<InventoryAsset | null>(null);
  const [workerInventorySearch, setWorkerInventorySearch] = useState('');

  const isAssetAssignedToMe = (asset?: Partial<InventoryAsset> | null) => {
    if (!asset || !appUser) return false;
    const assignedUid = (asset.physicalCheckAssignedTo || '').trim();
    const assignedName = (asset.physicalCheckAssignedName || '').trim().toLowerCase();
    const myName = (appUser.name || '').trim().toLowerCase();
    if (assignedUid && appUser.uid && assignedUid === appUser.uid) return true;
    if (!assignedUid && assignedName && myName && assignedName === myName) return true;
    return false;
  };

  const hasExplicitOtherAssetAssignee = (asset?: Partial<InventoryAsset> | null) => {
    if (!asset || !appUser) return false;
    const assignedUid = (asset.physicalCheckAssignedTo || '').trim();
    const assignedName = (asset.physicalCheckAssignedName || '').trim().toLowerCase();
    if (!assignedUid && !assignedName) return false;
    return !isAssetAssignedToMe(asset);
  };

  const isTaskAssetAuthorizedForMe = (
    assetId: string,
    asset?: Partial<InventoryAsset> | null,
    taskContext?: Task | null
  ) => {
    if (!appUser) return false;
    // If supervisor explicitly assigned this item to a specific worker, ONLY that worker sees/edits it
    if (hasExplicitOtherAssetAssignee(asset)) return false;
    if (isAssetAssignedToMe(asset)) return true;
    if (
      taskContext &&
      taskContext.status !== 'rejected' &&
      Array.isArray(taskContext.assetIds) &&
      taskContext.assetIds.includes(assetId) &&
      ((appUser.uid && taskContext.assignedTo === appUser.uid) ||
        (!taskContext.assignedTo && appUser.company && taskContext.company === appUser.company))
    ) {
      return true;
    }
    return tasks.some(
      (t) =>
        t.status !== 'rejected' &&
        Array.isArray(t.assetIds) &&
        t.assetIds.includes(assetId) &&
        ((appUser.uid && t.assignedTo === appUser.uid) ||
          (!t.assignedTo && appUser.company && t.company === appUser.company))
    );
  };

  const assignedPhysicalCheckAssets = assets.filter((a) => isTaskAssetAuthorizedForMe(a.id, a));
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [taskToComplete, setTaskToComplete] = useState<Task | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [inventoryPhotoViewer, setInventoryPhotoViewer] = useState<{
    photos: string[];
    index: number;
    title: string;
  } | null>(null);
  const [uploadingWorkerPhotoId, setUploadingWorkerPhotoId] = useState<string | null>(null);
  const [isSoloCheckModalOpen, setIsSoloCheckModalOpen] = useState(false);
  const [soloTaskToStart, setSoloTaskToStart] = useState<Task | null>(null);
  const [checkedRules, setCheckedRules] = useState<string[]>([]);
  const [ruleComments, setRuleComments] = useState<Record<string, string>>({});
  const [completionNote, setCompletionNote] = useState('');
  const [isStartingTask, setIsStartingTask] = useState<string | null>(null);
  const [isSafetyConfirmModalOpen, setIsSafetyConfirmModalOpen] = useState(false);
  const [taskForSafetyConfirm, setTaskForSafetyConfirm] = useState<Task | null>(null);
  const [isSafetyFocusModalOpen, setIsSafetyFocusModalOpen] = useState(false);
  const [taskForSafetyFocus, setTaskForSafetyFocus] = useState<Task | null>(null);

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
  
  // Feedback & Assigner Reply states
  const [feedbackType, setFeedbackType] = useState('safety');
  const [feedbackDescription, setFeedbackDescription] = useState('');
  const [selectedFeedbackTaskId, setSelectedFeedbackTaskId] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [workerFeedbacks, setWorkerFeedbacks] = useState<FeedbackItem[]>([]);
  const [replyTaskTarget, setReplyTaskTarget] = useState<Task | null>(null);
  const [taskReplyMessage, setTaskReplyMessage] = useState('');
  const [isSendingTaskReply, setIsSendingTaskReply] = useState(false);

  const getTaskAssignerInfo = (task?: Task | null) => {
    if (!task) {
      return { uid: '', name: 'Admin / Supervisor', roleLabel: 'Admin / Supervisor' };
    }
    const assignerUser = allUsers.find((u) => u.uid === task.assignedBy);
    const name = assignerUser?.name || task.assignedByName || 'Admin / Supervisor';
    const rawRole = (assignerUser?.role || task.assignedByRole || '').toLowerCase();
    const roleLabel =
      rawRole === 'admin'
        ? 'Admin'
        : rawRole === 'supervisor'
        ? 'Supervisor'
        : rawRole === 'hse-officer'
        ? 'HSE Officer'
        : rawRole === 'supplier-admin'
        ? 'Supplier Admin'
        : 'Admin / Supervisor';
    return {
      uid: task.assignedBy || '',
      name,
      roleLabel
    };
  };
  
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setIsSidebarOpen(true);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    let interval: number | null = null;
    if (appUser && (appUser.status === 'working' || appUser.status === 'break' || appUser.status === 'emergency')) {
      interval = window.setInterval(() => {
        updateStatus(appUser.status, currentLocation || undefined, steps);
      }, 10000); // 10 seconds heartbeat
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [appUser?.status, currentLocation, steps]);

  useEffect(() => {
    let interval: number | null = null;
    if (appUser?.status === 'working' && sessionId) {
      interval = window.setInterval(() => {
        setElapsedMinutes(prev => prev + 1);
      }, 60000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [appUser?.status, sessionId]);

  useEffect(() => {
    if (!appUser?.uid) return;

    const cachedTasks = loadLocalCache<Task[]>('sdx_cache_tasks');
    if (cachedTasks) setTasks(cachedTasks);
    const cachedZones = loadLocalCache<WorkZone[]>('sdx_cache_workZones');
    if (cachedZones) setWorkZones(cachedZones);
    const cachedAssets = loadLocalCache<Asset[]>('sdx_cache_assets');
    if (cachedAssets) setAssets(cachedAssets);
    const cachedUsers = loadLocalCache<AppUser[]>('sdx_cache_users');
    if (cachedUsers) setAllUsers(cachedUsers);

    const taskRef = collection(db, 'tasks');
    let q;
    
    // For admins and supervisors, show all tasks (optionally filtered by company if set)
    // This facilitates testing and oversight in the worker dashboard view
    if (appUser.role === 'admin' || appUser.role === 'supervisor' || appUser.role === 'hse-officer') {
      if (appUser.company && appUser.role !== 'admin') {
        q = query(taskRef, where('company', '==', appUser.company));
      } else {
        q = query(taskRef);
      }
    } else {
      // For regular workers, show tasks assigned to them OR tasks assigned to their company (unassigned/open tasks)
      if (appUser.company) {
        q = query(taskRef, or(where('assignedTo', '==', appUser.uid), where('company', '==', appUser.company)));
      } else {
        q = query(taskRef, where('assignedTo', '==', appUser.uid));
      }
    }

    const unsub = onSnapshot(q, (snapshot) => {
      const fetchedTasks = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Task));
      setTasks(fetchedTasks);
      saveLocalCache('sdx_cache_tasks', fetchedTasks);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'tasks');
    });

    const qZones = query(collection(db, 'workZones'));
    const unsubZones = onSnapshot(qZones, (snapshot) => {
      const zones = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WorkZone));
      setWorkZones(zones);
      saveLocalCache('sdx_cache_workZones', zones);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'workZones'));

    const qAssets = query(collection(db, 'assets'));
    const unsubAssets = onSnapshot(qAssets, (snapshot) => {
      const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Asset));
      setAssets(list);
      saveLocalCache('sdx_cache_assets', list.map(({ photoUrl, photoUrls, ...rest }) => rest));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'assets'));

    const qUsers = query(collection(db, 'users'));
    const unsubUsers = onSnapshot(qUsers, (snapshot) => {
      const users = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() } as AppUser));
      setAllUsers(users);
      saveLocalCache('sdx_cache_users', users);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'users'));

    const isSupervisorRole =
      appUser.role === 'admin' ||
      appUser.role === 'supervisor' ||
      appUser.role === 'hse-officer' ||
      appUser.role === 'supplier-admin';

    let unsubFeedback = () => {};
    if (isSupervisorRole) {
      const qFeedback = query(collection(db, 'feedback'));
      unsubFeedback = onSnapshot(qFeedback, (snapshot) => {
        const list = snapshot.docs
          .map(d => ({ id: d.id, ...d.data() } as FeedbackItem))
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setWorkerFeedbacks(list);
      }, (error) => {
        console.warn('Feedback listener warning:', formatErrorMessage(error));
      });
    } else {
      const byId = new Map<string, FeedbackItem>();
      const syncMerged = () => {
        const list = Array.from(byId.values())
          .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        setWorkerFeedbacks(list);
      };
      const unsubSent = onSnapshot(
        query(collection(db, 'feedback'), where('userId', '==', appUser.uid)),
        (snapshot) => {
          snapshot.docs.forEach(d => byId.set(d.id, { id: d.id, ...d.data() } as FeedbackItem));
          snapshot.docChanges().forEach(change => {
            if (change.type === 'removed') byId.delete(change.doc.id);
          });
          syncMerged();
        },
        (error) => console.warn('Feedback listener warning:', formatErrorMessage(error))
      );
      const unsubReceived = onSnapshot(
        query(collection(db, 'feedback'), where('targetUserId', '==', appUser.uid)),
        (snapshot) => {
          snapshot.docs.forEach(d => byId.set(d.id, { id: d.id, ...d.data() } as FeedbackItem));
          snapshot.docChanges().forEach(change => {
            if (change.type === 'removed') byId.delete(change.doc.id);
          });
          syncMerged();
        },
        (error) => console.warn('Feedback recipient listener warning:', formatErrorMessage(error))
      );
      unsubFeedback = () => {
        unsubSent();
        unsubReceived();
      };
    }

    return () => {
      unsub();
      unsubZones();
      unsubAssets();
      unsubUsers();
      unsubFeedback();
    };
  }, [appUser?.uid, appUser?.role, appUser?.company]);

  const updateStatus = async (status: AppUser['status'], location?: { lat: number; lng: number; heading?: number | null }, currentSteps?: number) => {
    if (!appUser) return;
    try {
      const updateData: any = {
        status,
        lastHeartbeat: new Date().toISOString()
      };
      if (location) {
        updateData.location = {
          lat: location.lat,
          lng: location.lng
        };
        if (location.heading !== undefined && location.heading !== null) {
          updateData.location.heading = location.heading;
        }
      }
      if (currentSteps !== undefined) {
        updateData.steps = currentSteps;
      }
      await updateDoc(doc(db, 'users', appUser.uid), updateData);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${appUser.uid}`);
    }
  };

  const startShift = async () => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    if (!appUser) return;
    
    // Create work session
    try {
      const sessionRef = await addDoc(collection(db, 'workSessions'), {
        userId: appUser.uid,
        userName: appUser.name,
        date: format(new Date(), 'yyyy-MM-dd'),
        startTime: new Date().toISOString(),
        totalDistance: 0,
        status: 'active'
      });
      setSessionId(sessionRef.id);
      setElapsedMinutes(0);
      setSteps(0);
      logActivity('Started work shift', 'success');
      showToast('Shift started successfully', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'workSessions');
      return;
    }

    if (navigator.geolocation) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          const loc = { 
            lat: position.coords.latitude, 
            lng: position.coords.longitude,
            heading: position.coords.heading 
          };
          setCurrentLocation(loc);
          let newSteps = steps;
          setLocationHistory(prev => {
            const last = prev[prev.length - 1];
            if (last) {
              const dist = L.latLng(last[0], last[1]).distanceTo(L.latLng(loc.lat, loc.lng));
              if (dist > 1) { // Only count if moved more than 1 meter
                const addedSteps = Math.round(dist / 0.7);
                newSteps += addedSteps;
                setSteps(s => s + addedSteps);
              }
            }
            return [...prev, [loc.lat, loc.lng]];
          });
          updateStatus('working', loc, newSteps);

          // Save to location history
          addDoc(collection(db, 'users', appUser.uid, 'locationHistory'), {
            lat: loc.lat,
            lng: loc.lng,
            heading: loc.heading,
            timestamp: new Date().toISOString()
          }).catch(e => console.error("Failed to save location history:", formatErrorMessage(e)));
        },
        (geoError) => {
          console.warn('Geolocation watch error:', formatErrorMessage(geoError));
        },
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
      );
    }
  };

  const takeBreak = async () => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    try {
      await updateStatus('break');
      logActivity('Started break', 'info');
      showToast('Break started', 'info');
    } catch (error) {
      // Error handled by updateStatus
    }
  };

  const endShift = async () => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    await updateStatus('offline');
    
    if (sessionId) {
      try {
        await updateDoc(doc(db, 'workSessions', sessionId), {
          endTime: new Date().toISOString(),
          status: 'completed'
        });
        setSessionId(null);
        logActivity('Ended work shift', 'info');
        showToast('Shift ended successfully', 'info');
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `workSessions/${sessionId}`);
      }
    }
  };

  const triggerEmergency = async () => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    try {
      await updateStatus('emergency', currentLocation || undefined);
      logActivity('TRIGGERED EMERGENCY ALERT', 'error');
      showToast('Emergency alert sent to supervisor!', 'error');
    } catch (error) {
      // Error handled by updateStatus
    }
  };

  const updateTaskStatus = async (taskId: string, status: Task['status'], isSoloTask?: boolean) => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    
    const task = tasks.find(t => t.id === taskId);

    // Enforce safety checklist verification and step execution before completion
    if (status === 'completed' && task) {
      if (task.excelChecklist && task.excelChecklist.length > 0) {
        const verifiedCount = task.workerSafetyVerification?.verifiedItems?.length || 0;
        if (verifiedCount < task.excelChecklist.length) {
          showToast(`Safety Checklist Pending: Please verify all ${task.excelChecklist.length} pre-job safety controls (${verifiedCount}/${task.excelChecklist.length} verified)`, 'error');
          setSelectedTaskForView(task);
          setTaskToComplete(null);
          return;
        }
      }

      if (task.steps && task.steps.length > 0) {
        const pendingSteps = task.steps.filter(s => s.status !== 'completed');
        if (pendingSteps.length > 0) {
          showToast(`Step Compliance: Please execute and complete all ${task.steps.length} sequential steps (${pendingSteps.length} step(s) pending)`, 'error');
          setSelectedTaskForView(task);
          setTaskToComplete(null);
          return;
        }

        const unverifiedSteps = task.steps.filter(s => s.safetyVerification && !s.isVerified);
        if (unverifiedSteps.length > 0) {
          showToast(`Safety Checkpoints: Please confirm safety verification for all ${unverifiedSteps.length} pending operational step(s)`, 'error');
          setSelectedTaskForView(task);
          setTaskToComplete(null);
          return;
        }
      }
    }

    if (status === 'in-progress') setIsStartingTask(taskId);
    
    // Auto-start shift if not already started when marking task as in-progress
    if (status === 'in-progress' && appUser?.status === 'offline') {
      await startShift();
    }

    try {
      const updateData: any = { status };
      if (status === 'in-progress' && appUser) {
        updateData.assignedTo = appUser.uid; // Take ownership when starting
        updateData.startTime = new Date().toISOString();
        if (currentLocation) {
          updateData.startLocation = {
            lat: currentLocation.lat,
            lng: currentLocation.lng
          };
        }
        if (isSoloTask) {
          updateData.checkedRules = checkedRules;
          updateData.ruleComments = ruleComments;
        }
      } else if (status === 'completed') {
        updateData.endTime = new Date().toISOString();
        updateData.completionNote = completionNote;
        updateData.completedAt = new Date().toISOString();
      }
      await updateDoc(doc(db, 'tasks', taskId), updateData);
      
      if (status === 'completed') {
        setTaskToComplete(null);
        setCompletionNote('');
        logActivity(`Completed task: ${task?.title || taskId}`, 'success', taskId);
        showToast('Task completed with full safety compliance verified', 'success');
      }
      if (status === 'in-progress') {
        setSoloTaskToStart(null);
        setIsSoloCheckModalOpen(false);
        logActivity(`Started task: ${task?.title || taskId}`, 'info', taskId);
        showToast('Task started', 'info');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    } finally {
      setIsStartingTask(null);
    }
  };

  const handleToggleChecklistItem = async (taskId: string, item: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const currentVerified = task.workerSafetyVerification?.verifiedItems || [];
    const isChecked = currentVerified.includes(item);
    const updated = isChecked ? currentVerified.filter(i => i !== item) : [...currentVerified, item];
    const totalChecklist = task.excelChecklist || [];
    const isFullyVerified = totalChecklist.length > 0 && updated.length >= totalChecklist.length;

    const workerSafetyVerification = {
      verifiedItems: updated,
      verifiedAt: new Date().toISOString(),
      verifiedBy: appUser?.name || 'Worker',
      isFullyVerified,
      notes: task.workerSafetyVerification?.notes || ''
    };

    try {
      await updateDoc(doc(db, 'tasks', taskId), { workerSafetyVerification });
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, workerSafetyVerification });
      }
      if (isFullyVerified) {
        showToast('All safety controls verified! Ready for safe operation.', 'success');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleVerifyAllChecklist = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.excelChecklist) return;

    const workerSafetyVerification = {
      verifiedItems: [...task.excelChecklist],
      verifiedAt: new Date().toISOString(),
      verifiedBy: appUser?.name || 'Worker',
      isFullyVerified: true,
      notes: task.workerSafetyVerification?.notes || ''
    };

    try {
      await updateDoc(doc(db, 'tasks', taskId), { workerSafetyVerification });
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, workerSafetyVerification });
      }
      showToast('All safety controls verified!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleToggleEquipmentAck = async (taskId: string, item: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const currentAck = task.workerSafetyVerification?.acknowledgedEquipment || [];
    const isAck = currentAck.includes(item);
    const updated = isAck ? currentAck.filter(i => i !== item) : [...currentAck, item];

    const workerSafetyVerification = {
      verifiedItems: task.workerSafetyVerification?.verifiedItems || [],
      verifiedAt: task.workerSafetyVerification?.verifiedAt || new Date().toISOString(),
      verifiedBy: task.workerSafetyVerification?.verifiedBy || (appUser?.name || 'Worker'),
      isFullyVerified: task.workerSafetyVerification?.isFullyVerified || false,
      notes: task.workerSafetyVerification?.notes || '',
      acknowledgedEquipment: updated
    };

    try {
      await updateDoc(doc(db, 'tasks', taskId), { workerSafetyVerification });
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, workerSafetyVerification });
      }
      showToast(isAck ? `Removed ${item}` : `Donned & confirmed: ${item}`, 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleAcknowledgeAllEquipment = async (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    const allEquipment = task.checkedEquipment && task.checkedEquipment.length > 0
      ? task.checkedEquipment
      : (task.requiredEquipmentDevices || []);

    const workerSafetyVerification = {
      verifiedItems: task.workerSafetyVerification?.verifiedItems || [],
      verifiedAt: task.workerSafetyVerification?.verifiedAt || new Date().toISOString(),
      verifiedBy: task.workerSafetyVerification?.verifiedBy || (appUser?.name || 'Worker'),
      isFullyVerified: task.workerSafetyVerification?.isFullyVerified || false,
      notes: task.workerSafetyVerification?.notes || '',
      acknowledgedEquipment: [...allEquipment]
    };

    try {
      await updateDoc(doc(db, 'tasks', taskId), { workerSafetyVerification });
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, workerSafetyVerification });
      }
      showToast('All required PPE & Safety Devices confirmed equipped!', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleVerifyStepSafety = async (taskId: string, stepIndex: number) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.steps) return;

    const updatedSteps = [...task.steps];
    const currentStep = updatedSteps[stepIndex];
    const newVerifiedState = !currentStep.isVerified;

    updatedSteps[stepIndex] = {
      ...currentStep,
      isVerified: newVerifiedState,
      verifiedAt: newVerifiedState ? new Date().toISOString() : undefined,
      verifiedBy: newVerifiedState ? (appUser?.name || 'Worker') : undefined
    };

    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast(newVerifiedState ? `Step ${stepIndex + 1} safety confirmed` : `Step ${stepIndex + 1} safety unverified`, 'info');
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleStartTask = (task: Task) => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    if (task.priority === 'High') {
      setTaskForSafetyFocus(task);
      setIsSafetyFocusModalOpen(true);
    } else {
      proceedWithTaskStart(task);
    }
  };

  const proceedWithTaskStart = (task: Task) => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    if (task.isSoloTask) {
      setSoloTaskToStart(task);
      setCheckedRules([]);
      setRuleComments({});
      setIsSoloCheckModalOpen(true);
    } else {
      setTaskForSafetyConfirm(task);
      setIsSafetyConfirmModalOpen(true);
    }
  };

  const [currentSituationNotes, setCurrentSituationNotes] = useState<Record<string, string>>({});

  const handleUpdateStepStatus = async (taskId: string, stepIndex: number, newStatus: 'pending' | 'in-progress' | 'completed') => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.steps) return;
    
    const updatedSteps = [...task.steps];
    updatedSteps[stepIndex] = {
      ...updatedSteps[stepIndex],
      status: newStatus,
      // If marking as completed, auto-confirm step safety verification if not already confirmed
      ...(newStatus === 'completed' && !updatedSteps[stepIndex].isVerified ? {
        isVerified: true,
        verifiedAt: new Date().toISOString(),
        verifiedBy: appUser?.name || 'Worker'
      } : {})
    };
    
    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast(`Step ${stepIndex + 1}: ${newStatus.toUpperCase()}`, 'success');
      
      // Update the selected task view to reflect changes immediately
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleUpdateStepForecast = async (taskId: string, stepIndex: number, forecastTime: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.steps) return;
    
    const updatedSteps = [...task.steps];
    updatedSteps[stepIndex].forecastEndTime = forecastTime;
    
    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast('Forecast time updated', 'success');
      
      // Update the selected task view to reflect changes immediately
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleUpdateStepSituation = async (taskId: string, stepIndex: number, situation: any) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.steps) return;
    
    const updatedSteps = [...task.steps];
    updatedSteps[stepIndex] = { ...updatedSteps[stepIndex], ...situation };
    
    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast('Situation report updated', 'success');
      
      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const handleAddStepSituation = async (taskId: string, stepIndex: number) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !task.steps) return;
    
    const note = currentSituationNotes[`${taskId}-${stepIndex}`];
    if (!note || note.trim() === '') return;

    const situationStatus = task.steps[stepIndex].situationStatus || 'Normal';
    if (situationStatus === 'Normal') {
      showToast('Please select an issue type first', 'warning');
      return;
    }

    const newSituation = {
      status: situationStatus as any,
      note: note.trim(),
      createdAt: new Date().toISOString()
    };

    const updatedSteps = [...task.steps];
    const step = updatedSteps[stepIndex];
    step.situations = [...(step.situations || []), newSituation];
    // Also update legacy note for backwards compatibility if needed
    step.situationNote = note.trim();

    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast('Issue added to log', 'success');
      
      // Clear note
      setCurrentSituationNotes(prev => {
        const next = { ...prev };
        delete next[`${taskId}-${stepIndex}`];
        return next;
      });

      if (selectedTaskForView?.id === taskId) {
        setSelectedTaskForView({ ...selectedTaskForView, steps: updatedSteps });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const exportTaskToPDF = async (task: Task) => {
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

  const handleSubmitFeedback = async () => {
    if (!appUser) return;
    if (!feedbackDescription.trim()) {
      showToast('Please provide a description for your report.', 'error');
      return;
    }

    try {
      setIsSubmittingFeedback(true);
      const linkedTask = tasks.find(t => t.id === selectedFeedbackTaskId);
      const assigner = linkedTask ? getTaskAssignerInfo(linkedTask) : null;
      
      await addDoc(collection(db, 'feedback'), {
        userId: appUser.uid,
        userName: appUser.name,
        type: feedbackType,
        description: feedbackDescription,
        status: 'pending',
        taskId: selectedFeedbackTaskId || '',
        taskTitle: linkedTask?.title || '',
        ...(assigner ? {
          targetUserId: assigner.uid || '',
          targetUserName: `${assigner.name} (${assigner.roleLabel})`
        } : {}),
        createdAt: new Date().toISOString(),
        company: appUser.company || ''
      });
      
      logActivity(`Submitted ${feedbackType} report`, 'warning', selectedFeedbackTaskId);
      showToast('Feedback submitted successfully. Your supervisor will be notified.', 'success');
      setFeedbackDescription('');
      setSelectedFeedbackTaskId('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'feedback');
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handleSendTaskAssignerReply = async (task: Task, messageText: string) => {
    if (!appUser) return;
    const trimmed = messageText.trim();
    if (!trimmed) {
      showToast('Please enter a message to reply to the assigner.', 'warning');
      return;
    }

    const assigner = getTaskAssignerInfo(task);
    setIsSendingTaskReply(true);
    try {
      await addDoc(collection(db, 'feedback'), {
        userId: appUser.uid,
        userName: appUser.name || 'Worker',
        type: 'other',
        description: trimmed,
        status: 'pending',
        taskId: task.id,
        taskTitle: task.title || '',
        targetUserId: assigner.uid || '',
        targetUserName: `${assigner.name} (${assigner.roleLabel})`,
        createdAt: new Date().toISOString(),
        company: appUser.company || task.company || ''
      });
      logActivity(`Replied to assigner (${assigner.name}) on task: ${task.title}`, 'info', task.id);
      showToast(`Reply sent to ${assigner.name} (${assigner.roleLabel})`, 'success');
      setTaskReplyMessage('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'feedback');
      showToast('Failed to send reply to assigner.', 'error');
    } finally {
      setIsSendingTaskReply(false);
    }
  };

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden relative">
      {/* Zoomable Image & Inventory Photo Modal (Zoom In / Zoom Out / Drag Move) */}
      {previewImage && (
        <PhotoZoomModal
          photos={[previewImage]}
          initialIndex={0}
          title="Task Reference Guide Photo"
          onClose={() => setPreviewImage(null)}
        />
      )}
      {inventoryPhotoViewer && (
        <PhotoZoomModal
          photos={inventoryPhotoViewer.photos}
          initialIndex={inventoryPhotoViewer.index}
          title={inventoryPhotoViewer.title}
          onClose={() => setInventoryPhotoViewer(null)}
        />
      )}

      {/* Mobile Menu Toggle */}
      <button 
        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        className="md:hidden fixed top-3.5 left-3 z-[1600] bg-white p-2.5 rounded-xl shadow-md border border-slate-200 text-slate-600 cursor-pointer"
        aria-label="Toggle Menu"
      >
        {isSidebarOpen ? <CloseIcon className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
      </button>

      {/* Mobile Sidebar Backdrop */}
      {isSidebarOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-[1400]"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={`
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
        md:translate-x-0 transition-transform duration-300 ease-in-out
        fixed md:relative inset-y-0 left-0 w-72 sm:w-80 bg-white border-r border-slate-200 flex flex-col z-[1500] md:z-10
      `}>
        <div className="p-6 border-b border-slate-200">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-100">
              <ClipboardList className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">{appUser?.name}</h2>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">{appUser?.position || 'Worker'}</p>
            </div>
          </div>
          
            {appUser?.status === 'offline' ? (
              <button onClick={startShift} className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-4 rounded-xl font-bold transition-all active:scale-95 shadow-lg shadow-emerald-100">
                <Play className="w-5 h-5" /> Start Shift
              </button>
            ) : (
              <button onClick={endShift} className="w-full flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white py-4 rounded-xl font-bold transition-all active:scale-95 shadow-lg shadow-rose-100">
                <Square className="w-5 h-5" /> Stop Shift
              </button>
            )}
            
            {appUser?.status !== 'offline' && (
              <div className="space-y-3 mt-3">
                <div className="flex gap-2">
                  {appUser?.status === 'working' ? (
                    <button onClick={takeBreak} className="flex-1 flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white py-3 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-lg shadow-amber-100">
                      <Pause className="w-4 h-4" /> Break
                    </button>
                  ) : (
                    <button onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                      updateStatus('working');
                    }} className="flex-1 flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-lg shadow-emerald-100">
                      <Play className="w-4 h-4" /> Resume
                    </button>
                  )}
                  <button onClick={triggerEmergency} className="flex-1 flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-lg shadow-red-100">
                    <AlertTriangle className="w-4 h-4" /> SOS
                  </button>
                </div>
              </div>
            )}
        </div>

        <div className="flex-1 overflow-y-auto py-4">
          <div className="px-4 mb-2">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Navigation</p>
          </div>
          <nav className="space-y-1 px-2">
            {[
              { id: 'My Assignments', icon: ClipboardList, label: 'My Assignments' },
              { id: 'Assigned Inventory', icon: Package, label: `Assigned Inventory (${assignedPhysicalCheckAssets.length})` },
              { id: 'Inventory Scanner', icon: Scan, label: 'Inventory Scanner' },
              { id: 'Feedback', icon: MessageSquare, label: 'Feedback' },
              { id: 'Certificates', icon: ExternalLink, label: 'My Certificates' }
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setSelectedAssetForScan(null);
                  if (item.id === 'Inventory Scanner' && assignedPhysicalCheckAssets.length > 0) {
                    setIsInventoryScannerOpen(true);
                  }
                  if (window.innerWidth < 768) setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${
                  activeTab === item.id 
                    ? 'bg-indigo-50 text-indigo-700 shadow-sm' 
                    : 'text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                }`}
              >
                <item.icon className={`w-5 h-5 ${activeTab === item.id ? 'text-indigo-600' : 'text-slate-400'}`} />
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="p-4 border-t border-slate-200 flex flex-col gap-2">
          {(appUser?.role === 'admin' || appUser?.role === 'supervisor' || appUser?.role === 'supplier-admin') && (
            <button onClick={() => window.location.href = '/supervisor'} className="w-full text-sm font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 py-2 rounded-xl">Switch to Manager View</button>
          )}
          <button onClick={logout} className="w-full text-sm font-bold text-slate-500 hover:text-red-600 bg-slate-50 hover:bg-red-50 py-2 rounded-xl transition-colors">Sign Out</button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col h-full overflow-hidden relative z-0">
        {/* Header */}
        <div className="min-h-16 sm:h-20 bg-white border-b border-slate-200 flex items-center justify-between gap-2 px-3 sm:px-8 py-2 sm:py-0 shrink-0">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <div className="md:hidden w-11 shrink-0" /> {/* Spacer for mobile menu button */}
            <div className="min-w-0">
              <h1 className="text-base sm:text-2xl font-black text-slate-900 uppercase tracking-tight truncate">{activeTab}</h1>
              <p className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
                {appUser?.name || 'Worker'} • {format(new Date(), 'MMM d, yyyy')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 sm:gap-4 shrink-0">
             {/* Quick Click to Scan Button */}
             <button
               onClick={() => {
                 if (window.innerWidth < 768) setIsSidebarOpen(false);
                 setSelectedAssetForScan(null);
                 setIsInventoryScannerOpen(true);
               }}
               className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 sm:py-2.5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wider shadow-md shadow-indigo-200 transition-all active:scale-95 cursor-pointer"
             >
               <Scan className="w-4 h-4 animate-pulse text-cyan-300" />
               <span>Scan</span>
               <span className="hidden sm:inline">Inventory</span>
             </button>

             <div className="hidden sm:flex items-center gap-6 bg-slate-50 px-6 py-2 rounded-xl border border-slate-200">
               <div className="flex flex-col items-center">
                 <div className="flex items-center gap-1">
                   <Footprints className="w-3 h-3 text-slate-400" />
                   <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Steps</span>
                 </div>
                 <span className="text-sm font-black text-indigo-600">{steps.toLocaleString()}</span>
               </div>
               <div className="w-px h-8 bg-slate-200" />
               <div className="flex items-center gap-3">
                 <div className={`w-2.5 h-2.5 rounded-full ${
                   appUser?.status === 'offline' ? 'bg-slate-400' :
                   appUser?.status === 'working' ? 'bg-emerald-500' :
                   appUser?.status === 'break' ? 'bg-amber-500' :
                   'bg-red-500 animate-pulse'
                 }`} />
                 <span className="text-sm font-bold text-slate-700 uppercase tracking-tight">
                   {appUser?.status || 'Offline'}
                 </span>
               </div>
             </div>
          </div>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 md:p-8 bg-slate-50">
          {activeTab === 'My Assignments' && (
            <div className="max-w-5xl mx-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 sm:mb-8">
                <div>
                  <h2 className="text-lg sm:text-xl font-black text-slate-800 uppercase tracking-tight">Active Assignments</h2>
                  <p className="text-xs sm:text-sm font-medium text-slate-500">Manage your daily tasks and work orders</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button 
                    onClick={() => setFilterAssignedToMe(!filterAssignedToMe)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all border shadow-sm cursor-pointer ${
                      filterAssignedToMe 
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-indigo-200' 
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <User className="w-4 h-4 shrink-0" />
                    <span>{filterAssignedToMe ? 'My Tasks Only' : 'All Tasks'}</span>
                  </button>
                  <button className="p-2 bg-white border border-slate-200 rounded-lg text-slate-400 hover:text-slate-600 shadow-sm">
                    <Filter className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>
                  <input
                    type="date"
                    value={selectedDate ? format(selectedDate, 'yyyy-MM-dd') : ''}
                    onChange={(e) => setSelectedDate(e.target.value ? new Date(e.target.value) : null)}
                    className="p-1.5 sm:p-2 bg-white border border-slate-200 rounded-lg text-slate-500 shadow-sm text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none max-w-[140px]"
                  />
                  <button 
                    onClick={() => {
                      if (showSearch) setSearchQuery('');
                      setShowSearch(!showSearch);
                    }}
                    className={`p-2 border rounded-lg shadow-sm transition-all cursor-pointer ${
                      showSearch ? 'bg-indigo-50 border-indigo-200 text-indigo-600' : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <Search className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>
                </div>
              </div>

              {showSearch && (
                <div className="mb-6 animate-in slide-in-from-top-2 duration-200">
                  <input
                    type="text"
                    placeholder="Search by task title or description..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                  />
                </div>
              )}

              {tasks.filter(t => (!filterAssignedToMe || t.assignedTo === appUser?.uid) && (t.title.toLowerCase().includes(searchQuery.toLowerCase()) || (t.description?.toLowerCase() || '').includes(searchQuery.toLowerCase())) && (!selectedDate || t.date === format(selectedDate, 'yyyy-MM-dd'))).length === 0 ? (
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-3xl p-16 text-center">
                  <ClipboardList className="w-16 h-16 text-slate-200 mx-auto mb-4" />
                  <h3 className="text-lg font-bold text-slate-800">No tasks found</h3>
                  <p className="text-slate-500 mt-1">{filterAssignedToMe ? "You don't have any specific tasks assigned currently." : "There are no tasks assigned at the moment."}</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                  {tasks
                    .filter(t => (!filterAssignedToMe || t.assignedTo === appUser?.uid) && (t.title.toLowerCase().includes(searchQuery.toLowerCase()) || (t.description?.toLowerCase() || '').includes(searchQuery.toLowerCase())) && (!selectedDate || t.date === format(selectedDate, 'yyyy-MM-dd')))
                    .map(task => (
                    <div key={task.id} className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 shadow-sm hover:shadow-xl hover:shadow-indigo-100/50 transition-all group min-w-0">
                      <div className="flex items-start justify-between mb-4">
                        <div className="p-3 bg-indigo-50 rounded-2xl text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                          <ClipboardList className="w-6 h-6" />
                        </div>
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
                      
                      <h4 className="text-lg font-bold text-slate-900 mb-2">{task.title}</h4>
                      {(() => {
                        const assigner = getTaskAssignerInfo(task);
                        const taskReplies = workerFeedbacks.filter(f => f.taskId === task.id);
                        return (
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-2.5 py-2 rounded-xl bg-slate-50 border border-slate-200">
                            <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-bold text-slate-700">
                              <UserCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <span className="truncate">
                                Assigned by: <span className="text-slate-900">{assigner.name}</span>{' '}
                                <span className="text-indigo-700 font-black">({assigner.roleLabel})</span>
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.innerWidth < 768) setIsSidebarOpen(false);
                                setTaskReplyMessage('');
                                setReplyTaskTarget(task);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black uppercase tracking-wider shadow-xs cursor-pointer shrink-0 transition-all active:scale-95"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>Reply{taskReplies.length > 0 ? ` (${taskReplies.length})` : ''}</span>
                            </button>
                          </div>
                        );
                      })()}
                      {task.assignedTo === '' ? (
                        <div className="flex items-center gap-2 mb-3 px-2 py-1 bg-indigo-50 border border-indigo-100 rounded-lg inline-flex">
                          <Users className="w-3 h-3 text-indigo-500" />
                          <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-tight">Company task open for claim</span>
                        </div>
                      ) : task.assignedTo !== appUser?.uid ? (
                        <div className="flex items-center gap-2 mb-3 px-2 py-1 bg-slate-50 border border-slate-100 rounded-lg inline-flex">
                          <Users className="w-3 h-3 text-slate-400" />
                          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight">Assigned to colleague</span>
                        </div>
                      ) : null}
                      {task.description && (
                        <p className="text-sm text-slate-500 mb-3 line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      {/* Safety and Step Compliance Indicators */}
                      <div className="flex flex-wrap items-center gap-2 mb-4">
                        {task.excelChecklist && task.excelChecklist.length > 0 && (
                          task.workerSafetyVerification?.isFullyVerified ? (
                            <span className="text-[10px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Safety: Verified
                            </span>
                          ) : (
                            <span className="text-[10px] font-black uppercase text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                              <Shield className="w-3.5 h-3.5 text-amber-600" /> Safety: {task.workerSafetyVerification?.verifiedItems?.length || 0}/{task.excelChecklist.length}
                            </span>
                          )
                        )}

                        {task.steps && task.steps.length > 0 && (
                          <span className="text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                            <ClipboardList className="w-3.5 h-3.5 text-indigo-600" /> Steps: {task.steps.filter(s => s.status === 'completed').length}/{task.steps.length}
                          </span>
                        )}

                        {((task.checkedEquipment && task.checkedEquipment.length > 0) || (task.requiredEquipmentDevices && task.requiredEquipmentDevices.length > 0)) && (
                          <span className="text-[10px] font-black uppercase text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5 shadow-xs">
                            <HardHat className="w-3.5 h-3.5 text-amber-600" /> PPE: {(task.checkedEquipment || task.requiredEquipmentDevices || []).length} Required
                          </span>
                        )}
                      </div>
                      
                      <button 
                        onClick={() => {
                          if (window.innerWidth < 768) setIsSidebarOpen(false);
                          setSelectedTaskForView(task);
                        }}
                        className="w-full sm:w-auto px-3 py-2 bg-indigo-50 hover:bg-indigo-100 rounded-xl text-xs font-bold text-indigo-700 mb-4 sm:mb-6 flex items-center justify-center sm:justify-start gap-1.5 transition-colors cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 shrink-0" />
                        <span>Read Full Detail &amp; Safety Checklist</span>
                      </button>
                      
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 sm:pt-6 border-t border-slate-100">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Time Tracking</span>
                          {task.status === 'in-progress' ? (
                            <div className="flex items-center gap-2">
                              <Clock className={`w-4 h-4 ${
                                task.maxDuration && differenceInMinutes(new Date(), parseTaskTime(task.startTime, task.date)) > task.maxDuration
                                  ? 'text-red-500'
                                  : 'text-indigo-600'
                              }`} />
                              <span className={`text-sm font-bold ${
                                task.maxDuration && differenceInMinutes(new Date(), parseTaskTime(task.startTime, task.date)) > task.maxDuration
                                  ? 'text-red-500'
                                  : 'text-slate-700'
                              }`}>
                                {differenceInMinutes(new Date(), parseTaskTime(task.startTime, task.date))}m 
                                {task.maxDuration ? ` / ${task.maxDuration}m` : ''}
                              </span>
                            </div>
                          ) : (
                            <span className="text-sm font-bold text-slate-400">Not started</span>
                          )}
                        </div>
                        
                        <div className="flex gap-2">
                          {(task.status === 'pending' || task.status === 'rejected') && (task.assignedTo === '' || task.assignedTo === appUser?.uid) && (
                             <button 
                               onClick={() => handleStartTask(task)}
                               disabled={isStartingTask === task.id}
                               className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-all active:scale-95 shadow-lg shadow-indigo-100 disabled:opacity-50"
                             >
                               {isStartingTask === task.id ? (
                                 <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                               ) : (
                                 <Play className="w-4 h-4" />
                               )} 
                               {task.status === 'rejected' ? 'Restart Job' : 'Start Job'}
                             </button>
                          )}
                          {task.status === 'in-progress' && task.assignedTo === appUser?.uid && (
                            <button 
                              onClick={() => {
                                // Safety Checklist validation
                                if (task.excelChecklist && task.excelChecklist.length > 0) {
                                  const verifiedCount = task.workerSafetyVerification?.verifiedItems?.length || 0;
                                  if (verifiedCount < task.excelChecklist.length) {
                                    showToast(`Safety Checklist Pending: Verify all ${task.excelChecklist.length} controls in task details before finishing (${verifiedCount}/${task.excelChecklist.length} verified)`, 'warning');
                                    setSelectedTaskForView(task);
                                    return;
                                  }
                                }

                                // Step Completion & Safety Checkpoints validation
                                if (task.steps && task.steps.length > 0) {
                                  const allStepsDone = task.steps.every(s => s.status === 'completed');
                                  if (!allStepsDone) {
                                    showToast('Please execute and complete all project steps before finishing the job', 'warning');
                                    setSelectedTaskForView(task);
                                    return;
                                  }

                                  const unverifiedSteps = task.steps.filter(s => s.safetyVerification && !s.isVerified);
                                  if (unverifiedSteps.length > 0) {
                                    showToast(`Confirm safety verification checkpoints on all steps before finishing (${unverifiedSteps.length} pending)`, 'warning');
                                    setSelectedTaskForView(task);
                                    return;
                                  }
                                }

                                if (window.innerWidth < 768) setIsSidebarOpen(false);
                                setTaskToComplete(task);
                              }}
                              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-bold transition-all active:scale-95 shadow-lg shadow-emerald-100"
                            >
                              <CheckCircle className="w-4 h-4" /> Complete Job
                            </button>
                          )}
                          {task.status === 'completed' && (
                            <span className="flex items-center gap-2 px-4 py-2 bg-slate-50 text-slate-500 rounded-xl text-sm font-bold border border-slate-200">
                              <Clock className="w-4 h-4" /> Awaiting Verification
                            </span>
                          )}
                          {task.status === 'verified' && (
                            <span className="flex items-center gap-2 px-4 py-2 bg-emerald-50 border border-emerald-200 text-emerald-600 rounded-xl text-sm font-bold">
                              <CheckCircle className="w-4 h-4" /> Verified
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {/* Extra space for floating map */}
              <div className="h-40" />
            </div>
          )}



          {activeTab === 'Inventory Scanner' && (
            <div className="max-w-5xl mx-auto space-y-4 sm:space-y-6">
              <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-8 shadow-xs">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
                    <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-100 shrink-0">
                      <Scan className="w-6 h-6 sm:w-7 sm:h-7" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base sm:text-xl font-black text-slate-900 uppercase tracking-tight leading-tight">
                        Field Inventory &amp; Customs Scanner
                      </h2>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        Scan physical Barcode / QR tags, verify dimensions, weight, HS Code, and log GPS location
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                          <span>
                            Assigned to: {appUser?.name || 'Worker'} ({assignedPhysicalCheckAssets.length})
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          <span>
                            Pending Check: {assignedPhysicalCheckAssets.filter(a => !(a.physicalCheckedAt || a.cargoCondition)).length}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-[11px] font-bold">
                          <CheckCircle className="w-3.5 h-3.5 text-teal-600" />
                          <span>
                            Completed Done: {assignedPhysicalCheckAssets.filter(a => Boolean(a.physicalCheckedAt || a.cargoCondition)).length}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (window.innerWidth < 768) setIsSidebarOpen(false);
                      setSelectedAssetForScan(null);
                      setIsInventoryScannerOpen(true);
                    }}
                    disabled={assignedPhysicalCheckAssets.length === 0}
                    className="w-full sm:w-auto px-5 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg shadow-indigo-200 flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer shrink-0"
                  >
                    <Scan className="w-4 h-4" /> Open Scanner Viewfinder
                  </button>
                </div>
              </div>

              {/* Grid of physical-check items assigned strictly to this worker (with mobile Zoom/Move + 4 photos) */}
              {assignedPhysicalCheckAssets.length === 0 ? (
                <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center space-y-2">
                  <Lock className="w-10 h-10 text-slate-400 mx-auto" />
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wide">
                    No Physical Check Items Assigned to Your Name
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Only inventory items confirmed and assigned to <strong>{appUser?.name || 'your account'}</strong> by a supervisor appear here for Physical Check view and edit.
                  </p>
                </div>
              ) : (
                <MobileZoomPanWrapper title="Mobile Zoom & Move">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                  {assignedPhysicalCheckAssets.map((item) => {
                    const isCheckCompleted = Boolean(item.physicalCheckedAt || item.cargoCondition);
                    const isQrScannedOnly = !isCheckCompleted && Boolean(item.lastScannedAt);
                    const checkedByName = item.physicalCheckedByName || item.scannedByName || item.physicalCheckAssignedName || appUser?.name;
                    const checkedTimestamp = item.physicalCheckedAt || item.lastScannedAt;
                    const itemPhotos = getAssetPhotos(item);
                    let checkedDateLabel = '';
                    if (checkedTimestamp) {
                      try {
                        checkedDateLabel = format(new Date(checkedTimestamp), 'dd MMM yyyy, HH:mm');
                      } catch {
                        checkedDateLabel = checkedTimestamp;
                      }
                    }

                    const handleQuickSnapForAsset = async (e: React.ChangeEvent<HTMLInputElement>) => {
                      const files = Array.from(e.target.files || []);
                      e.target.value = '';
                      if (files.length === 0) return;
                      const remaining = MAX_INVENTORY_PHOTOS - itemPhotos.length;
                      if (remaining <= 0) {
                        showToast(`Max ${MAX_INVENTORY_PHOTOS} photos allowed per item`, 'error');
                        return;
                      }
                      setUploadingWorkerPhotoId(item.id);
                      try {
                        const compressed = await Promise.all(
                          files.slice(0, remaining).map((f) => compressImageToDataUrl(f))
                        );
                        const nextPhotos = [...itemPhotos, ...compressed.filter(Boolean)].slice(
                          0,
                          MAX_INVENTORY_PHOTOS
                        );
                        const matchingTask = tasks.find(
                          (t) =>
                            t.status !== 'rejected' &&
                            Array.isArray(t.assetIds) &&
                            t.assetIds.includes(item.id) &&
                            ((appUser?.uid && t.assignedTo === appUser.uid) ||
                              (!t.assignedTo && appUser?.company && t.company === appUser.company))
                        );
                        await updateDoc(doc(db, 'assets', item.id), {
                          photoUrls: nextPhotos,
                          photoUrl: nextPhotos[0] || '',
                          ...(!item.physicalCheckTaskId && matchingTask?.id
                            ? { physicalCheckTaskId: matchingTask.id }
                            : {})
                        });
                        showToast(
                          `Photo saved (${nextPhotos.length}/${MAX_INVENTORY_PHOTOS})`,
                          'success'
                        );
                      } catch (err) {
                        handleFirestoreError(err, OperationType.UPDATE, `assets/${item.id}`);
                        showToast('Failed to upload item photo', 'error');
                      } finally {
                        setUploadingWorkerPhotoId(null);
                      }
                    };

                    return (
                    <div
                      key={item.id}
                      className={`bg-white rounded-2xl border p-3.5 sm:p-4 space-y-3 shadow-xs hover:shadow-md transition-all ${
                        isCheckCompleted ? 'border-emerald-300' : 'border-amber-200'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          onClick={() =>
                            itemPhotos.length > 0 &&
                            setInventoryPhotoViewer({
                              photos: itemPhotos,
                              index: 0,
                              title: `${item.itemNumber || item.id} — ${item.name}`
                            })
                          }
                          className={`relative w-16 h-16 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center ${
                            itemPhotos.length > 0 ? 'cursor-pointer' : ''
                          }`}
                        >
                          {itemPhotos.length > 0 ? (
                            <>
                              <img src={itemPhotos[0]} alt="" className="w-full h-full object-cover" />
                              <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 bg-slate-900/80 text-white rounded text-[8px] font-black flex items-center gap-0.5">
                                <ZoomIn className="w-2.5 h-2.5 text-cyan-300" />
                                <span>{itemPhotos.length}/4</span>
                              </span>
                            </>
                          ) : (
                            <Package className="w-7 h-7 text-indigo-500" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1.5 flex-wrap">
                            <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                              {item.itemNumber || item.id.slice(0, 8)}
                            </span>
                            {isCheckCompleted ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-black uppercase tracking-wider shadow-2xs">
                                <CheckCircle className="w-3 h-3" />
                                <span>Completed Done</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[9px] font-black uppercase tracking-wider">
                                <Clock className="w-3 h-3" />
                                <span>Pending Check</span>
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs font-black text-slate-900 break-words mt-1">{item.name}</h4>
                          <span className="text-[9px] font-bold text-slate-400 uppercase">{item.type}</span>
                        </div>
                      </div>

                      {/* Mobile 4-Photo Quick Gallery + Snap Button */}
                      <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                        {itemPhotos.map((src, pIdx) => (
                          <button
                            key={pIdx}
                            type="button"
                            onClick={() =>
                              setInventoryPhotoViewer({
                                photos: itemPhotos,
                                index: pIdx,
                                title: `${item.itemNumber || item.id} — ${item.name}`
                              })
                            }
                            className="w-11 h-11 rounded-lg overflow-hidden border border-slate-300 shrink-0 cursor-pointer"
                            title="Tap to Zoom In / Out & Move"
                          >
                            <img src={src} alt={`Photo ${pIdx + 1}`} className="w-full h-full object-cover" />
                          </button>
                        ))}
                        {itemPhotos.length < MAX_INVENTORY_PHOTOS && (
                          <label className="px-2.5 h-11 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-dashed border-indigo-300 text-indigo-700 flex items-center gap-1.5 text-[10px] font-black shrink-0 cursor-pointer">
                            <Camera className="w-3.5 h-3.5" />
                            <span>
                              {uploadingWorkerPhotoId === item.id
                                ? 'Saving...'
                                : `Snap (${itemPhotos.length}/${MAX_INVENTORY_PHOTOS})`}
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={handleQuickSnapForAsset}
                              disabled={uploadingWorkerPhotoId === item.id}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-black">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">Assigned: {appUser?.name || item.physicalCheckAssignedName}</span>
                      </div>

                      {/* Physical Check Completion Status Banner */}
                      {isCheckCompleted ? (
                        <div className="px-2.5 py-2 rounded-xl bg-emerald-50/90 border border-emerald-200 text-emerald-900 text-[10px] space-y-0.5">
                          <div className="flex items-center justify-between gap-1 font-black uppercase">
                            <span className="flex items-center gap-1 text-emerald-700">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              Physical Check Done
                            </span>
                            {item.cargoCondition && (
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                item.cargoCondition === 'no-damage'
                                  ? 'bg-emerald-200/80 text-emerald-900'
                                  : item.cargoCondition === 'minor-scratches'
                                  ? 'bg-amber-200/80 text-amber-900'
                                  : 'bg-rose-200/80 text-rose-900'
                              }`}>
                                {item.cargoCondition === 'no-damage'
                                  ? 'No Damage'
                                  : item.cargoCondition === 'minor-scratches'
                                  ? 'Minor Scratches'
                                  : 'Damaged'}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-bold text-emerald-800 truncate">
                            Checked by: {checkedByName}
                          </div>
                          {checkedDateLabel && (
                            <div className="text-[9px] font-mono text-emerald-700">
                              Done at: {checkedDateLabel}
                            </div>
                          )}
                        </div>
                      ) : isQrScannedOnly ? (
                        <div className="px-2.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[10px] space-y-0.5">
                          <div className="flex items-center gap-1 font-black uppercase text-amber-800">
                            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Pending Check (QR Scanned)</span>
                          </div>
                          <div className="text-[9px] font-bold text-amber-800 truncate">
                            QR scanned by {item.scannedByName || appUser?.name} — complete Physical Check checklist
                          </div>
                        </div>
                      ) : (
                        <div className="px-2.5 py-2 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 text-[10px] flex items-center gap-1.5 font-bold">
                          <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Pending Check — Not checked by worker yet</span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 p-2 rounded-xl">
                        <div>
                          <span className="text-[8px] font-bold text-slate-400 uppercase block">Dim</span>
                          <span className="font-bold text-slate-800 truncate block">{item.dimensions || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="text-[8px] font-bold text-indigo-400 uppercase block">Weight</span>
                          <span className="font-black text-indigo-900 truncate block">{item.weight || 'N/A'}</span>
                        </div>
                      </div>

                      <div className="text-[10px] space-y-1">
                        {item.hsCode && (
                          <div className="font-mono text-slate-700">HS: <strong>{item.hsCode}</strong></div>
                        )}
                        {item.areaRemark && (
                          <div className="text-amber-800 truncate">📍 {item.areaRemark}</div>
                        )}
                      </div>

                      <button
                        onClick={() => {
                          setSelectedAssetForScan(item as any);
                          setIsInventoryScannerOpen(true);
                        }}
                        className={`w-full py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                          isCheckCompleted
                            ? 'bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border border-emerald-200'
                            : 'bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700'
                        }`}
                      >
                        {isCheckCompleted ? (
                          <>
                            <CheckCircle className="w-3.5 h-3.5" />
                            <span>Checked Done • View / Re-check</span>
                          </>
                        ) : (
                          <>
                            <Scan className="w-3.5 h-3.5" />
                            <span>Scan / Physical Check</span>
                          </>
                        )}
                      </button>
                    </div>
                    );
                  })}
                </div>
                </MobileZoomPanWrapper>
              )}
            </div>
          )}

          {activeTab === 'Assigned Inventory' && (
            <div className="max-w-7xl mx-auto">
              <InventoryManager
                items={assignedPhysicalCheckAssets as any}
                workers={allUsers as any}
                tasks={tasks as any}
                currentUser={{
                  uid: appUser?.uid || '',
                  name: appUser?.name || '',
                  email: appUser?.email || '',
                  role: appUser?.role || 'worker',
                  company: appUser?.company || ''
                }}
                initialSearchTerm={workerInventorySearch}
                showToast={showToast}
              />
            </div>
          )}

          {activeTab === 'Certificates' && (
            <div className="max-w-5xl mx-auto space-y-8">
              <CertificateDashboard user={appUser} />
              {/* Extra space for floating map */}
              <div className="h-40" />
            </div>
          )}

          {activeTab === 'Feedback' && (
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-10 text-center">
                <MessageSquare className="w-12 h-12 sm:w-16 sm:h-16 text-blue-100 mx-auto mb-4 sm:mb-6" />
                <h2 className="text-xl sm:text-2xl font-black text-slate-800 uppercase tracking-tight mb-2">QHSE Feedback &amp; Reports</h2>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">Submit feedback, report hazards, or message the Admin / Supervisor who assigned your task.</p>
                <div className="mt-6 sm:mt-8 max-w-lg mx-auto text-left">
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Report Type</label>
                    <select 
                      value={feedbackType}
                      onChange={(e) => setFeedbackType(e.target.value)}
                      className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white font-medium text-slate-800"
                    >
                      <option value="safety">Safety Hazard</option>
                      <option value="equipment">Equipment Issue</option>
                      <option value="process">Process Improvement</option>
                      <option value="other">Other Need / Reply to Assigner</option>
                    </select>
                  </div>
                  <div className="mb-4">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Link to Project (Optional)</label>
                    <select 
                      value={selectedFeedbackTaskId}
                      onChange={(e) => setSelectedFeedbackTaskId(e.target.value)}
                      className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none transition-all bg-white font-medium text-slate-800"
                    >
                      <option value="">No specific project</option>
                      {tasks.map(t => {
                        const assigner = getTaskAssignerInfo(t);
                        return (
                          <option key={t.id} value={t.id}>
                            {t.title} — Assigned by {assigner.name} ({assigner.roleLabel})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="mb-6">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Description &amp; Need</label>
                    <textarea 
                      value={feedbackDescription}
                      onChange={(e) => setFeedbackDescription(e.target.value)}
                      className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none font-medium text-slate-800" 
                      rows={4} 
                      placeholder="Please describe the issue or message for your Admin / Supervisor..."
                    />
                  </div>
                  <button 
                    onClick={handleSubmitFeedback}
                    disabled={isSubmittingFeedback}
                    className="w-full py-3.5 sm:py-4 bg-blue-600 text-white rounded-xl font-bold shadow-lg shadow-blue-100 hover:bg-blue-700 transition-all active:scale-95 text-base sm:text-lg disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isSubmittingFeedback ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      'Submit Report'
                    )}
                  </button>
                </div>
              </div>

              {workerFeedbacks.length > 0 && (
                <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm sm:text-base font-black text-slate-800 uppercase tracking-tight">
                      My Sent Messages &amp; Supervisor Replies
                    </h3>
                    <span className="text-[11px] font-black text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                      {workerFeedbacks.length}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {workerFeedbacks.slice(0, 20).map((fb) => (
                      <div key={fb.id} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-100 text-indigo-800">
                              {fb.type}
                            </span>
                            {fb.targetUserName && (
                              <span className="text-[10px] font-bold text-slate-600">
                                To: <strong className="text-slate-900">{fb.targetUserName}</strong>
                              </span>
                            )}
                            {fb.taskTitle && (
                              <span className="text-[10px] font-bold text-indigo-700 truncate max-w-[220px]">
                                • {fb.taskTitle}
                              </span>
                            )}
                            {fb.assetName && (
                              <span className="text-[10px] font-bold text-emerald-700 truncate max-w-[220px]">
                                • Item: {fb.assetName}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] font-mono text-slate-400">
                            {fb.createdAt ? format(new Date(fb.createdAt), 'dd MMM HH:mm') : ''}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-800 font-medium whitespace-pre-wrap">{fb.description}</p>
                        {fb.supervisorReply && (
                          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-black uppercase text-emerald-700">
                              <span>Reply from {fb.repliedByName || 'Supervisor / Admin'}</span>
                              {fb.repliedAt && (
                                <span className="font-mono font-normal">{format(new Date(fb.repliedAt), 'dd MMM HH:mm')}</span>
                              )}
                            </div>
                            <p className="font-semibold whitespace-pre-wrap">{fb.supervisorReply}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="h-24" />
            </div>
          )}
        </div>
      </div>

      {/* Floating Map (Always visible but can be minimized) */}
      <div className={`
        fixed z-[1000] transition-all duration-500 ease-in-out
        ${isMapFullscreen
          ? 'inset-3 sm:inset-4 w-auto h-auto rounded-3xl'
          : isMapMinimized
          ? 'bottom-3 left-3 w-[180px] h-12 sm:left-auto sm:bottom-8 sm:right-8 sm:w-72 sm:h-16 rounded-2xl sm:rounded-[2.5rem]'
          : 'bottom-3 inset-x-3 h-[260px] sm:inset-x-auto sm:bottom-8 sm:right-8 sm:w-[420px] md:w-[500px] sm:h-[320px] md:h-[350px] rounded-3xl sm:rounded-[2.5rem]'}
        ${isMapClosed ? 'hidden' : 'block'}
        bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col
      `}>
        <div className="h-12 sm:h-14 bg-white border-b border-slate-100 flex items-center justify-between px-3.5 sm:px-6 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <span className="text-[11px] sm:text-xs font-black text-slate-800 uppercase tracking-wider sm:tracking-widest truncate">Live Location</span>
          </div>
          <div className="flex items-center gap-2">
            {/* Close Button - Red */}
            <button 
              onClick={() => setIsMapClosed(true)} 
              className="w-3 h-3 rounded-full bg-red-500 hover:bg-red-600 transition-colors"
              title="Close"
            />
            {/* Minimize/Half Button - Yellow */}
            <button 
              onClick={() => {
                setIsMapMinimized(!isMapMinimized);
                setIsMapFullscreen(false);
              }} 
              className="w-3 h-3 rounded-full bg-amber-400 hover:bg-amber-500 transition-colors"
              title="Minimize"
            />
            {/* Fullscreen Button - Green */}
            <button 
              onClick={() => {
                setIsMapFullscreen(!isMapFullscreen);
                setIsMapMinimized(false);
              }} 
              className="w-3 h-3 rounded-full bg-emerald-500 hover:bg-emerald-600 transition-colors"
              title="Fullscreen"
            />
          </div>
        </div>
        
        {!isMapMinimized && (
          <div className="flex-1 relative">
            <MapContainer 
              center={[37.42, -122.08]} 
              zoom={14} 
              style={{ height: '100%', width: '100%' }}
              zoomControl={false}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MapUpdater center={currentLocation} isSidebarOpen={isSidebarOpen} />
              
              {/* Geofences */}
              {workZones.map(zone => (
                <Polygon 
                  key={zone.id} 
                  positions={zone.points} 
                  pathOptions={{ color: 'indigo', fillColor: 'indigo', fillOpacity: 0.1, weight: 2, dashArray: '5, 10' }}
                >
                  <Popup>
                    <div className="p-1">
                      <p className="font-bold text-indigo-700">{zone.name}</p>
                      {zone.description && <p className="text-[10px] text-slate-500 mt-1">{zone.description}</p>}
                    </div>
                  </Popup>
                </Polygon>
              ))}

              {/* Walking Path */}
              {locationHistory.length > 1 && (
                <Polyline 
                  positions={locationHistory}
                  pathOptions={{ color: '#4f46e5', weight: 4, opacity: 0.6, lineCap: 'round' }}
                />
              )}

              {currentLocation && (
                <Marker position={[currentLocation.lat, currentLocation.lng]}>
                  <Popup>
                    <div className="p-1">
                      <p className="font-bold mb-1">You are here</p>
                      <a 
                        href={`https://www.google.com/maps/search/?api=1&query=${currentLocation.lat},${currentLocation.lng}`}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" /> View on Google Maps
                      </a>
                    </div>
                  </Popup>
                </Marker>
              )}
            </MapContainer>
          </div>
        )}
      </div>
      {/* Task Detail Modal */}
      {selectedTaskForView && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[4000] p-0 sm:p-4">
          <div id={`task-modal-content-${selectedTaskForView.id}`} className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-4 py-3.5 sm:p-6 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-base sm:text-xl font-black text-slate-800 uppercase tracking-tight">Task Details &amp; Work Order</h3>
              <button onClick={() => setSelectedTaskForView(null)} className="p-2 bg-slate-100 sm:bg-transparent hover:bg-slate-200 rounded-xl transition-colors pdf-hide cursor-pointer">
                <CloseIcon className="w-5 h-5 sm:w-6 sm:h-6 text-slate-500" />
              </button>
            </div>
            <div className="p-4 sm:p-8 overflow-y-auto overflow-x-hidden flex-1">
              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Title</label>
                <p className="text-lg font-bold text-slate-900">{selectedTaskForView.title}</p>
              </div>
              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Description</label>
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">{selectedTaskForView.description}</p>
              </div>

              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">
                  Assigned By (Task Creator)
                </label>
                {(() => {
                  const assigner = getTaskAssignerInfo(selectedTaskForView);
                  const taskThread = workerFeedbacks.filter(f => f.taskId === selectedTaskForView.id);
                  return (
                    <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                            <UserCheck className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-black text-slate-900 truncate">
                              {assigner.name}
                            </p>
                            <p className="text-[10px] font-black text-indigo-700 uppercase tracking-wider">
                              {assigner.roleLabel} • Task Creator
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-bold text-indigo-700 bg-white border border-indigo-200 px-2.5 py-1 rounded-lg">
                          Reply Directly
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pdf-hide">
                        {[
                          'Acknowledged — Starting work now',
                          'Need clarification on task scope',
                          'Need equipment / PPE support',
                          'Work completed & ready for inspection'
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setTaskReplyMessage(preset)}
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-[10px] font-bold text-indigo-800 cursor-pointer transition-colors"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 pdf-hide">
                        <input
                          type="text"
                          value={taskReplyMessage}
                          onChange={(e) => setTaskReplyMessage(e.target.value)}
                          placeholder={`Reply to ${assigner.name} (${assigner.roleLabel})...`}
                          className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-indigo-200 bg-white text-xs sm:text-sm text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-none"
                        />
                        <button
                          type="button"
                          disabled={isSendingTaskReply || !taskReplyMessage.trim()}
                          onClick={() => handleSendTaskAssignerReply(selectedTaskForView, taskReplyMessage)}
                          className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-all active:scale-95"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isSendingTaskReply ? 'Sending...' : 'Send Reply'}</span>
                        </button>
                      </div>

                      {taskThread.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-indigo-200/70">
                          <p className="text-[10px] font-black text-indigo-800 uppercase tracking-widest">
                            Messages with Assigner ({taskThread.length})
                          </p>
                          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                            {taskThread.map((msg) => (
                              <div key={msg.id} className="p-2.5 rounded-xl bg-white border border-indigo-100 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                                  <span className="font-bold text-slate-800">You → {msg.targetUserName || assigner.name}</span>
                                  <span className="font-mono">{msg.createdAt ? format(new Date(msg.createdAt), 'dd MMM HH:mm') : ''}</span>
                                </div>
                                <p className="text-slate-700 font-medium whitespace-pre-wrap">{msg.description}</p>
                                {msg.supervisorReply && (
                                  <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
                                    <span className="text-[10px] font-black uppercase text-emerald-700 block">
                                      {msg.repliedByName || assigner.name} replied:
                                    </span>
                                    <p className="text-xs font-semibold whitespace-pre-wrap">{msg.supervisorReply}</p>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {selectedTaskForView.assetIds && selectedTaskForView.assetIds.length > 0 && (
                <div className="mb-6">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                      Assigned Equipment & Inventory Assets
                    </label>
                    <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                      {selectedTaskForView.assetIds.length} item{selectedTaskForView.assetIds.length > 1 ? 's' : ''} assigned
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 mt-2">
                    {selectedTaskForView.assetIds.map(assetId => {
                      const asset = assets.find(a => a.id === assetId);
                      const canEditAssetPhysicalCheck = isTaskAssetAuthorizedForMe(assetId, asset, selectedTaskForView);
                      return (
                        <div key={assetId} className="p-4 bg-white border-2 border-indigo-100 hover:border-indigo-300 rounded-2xl shadow-xs transition-all space-y-3">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200 flex items-center justify-center">
                                {asset?.photoUrl ? (
                                  <img src={asset.photoUrl} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <Package className="w-6 h-6 text-indigo-500" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-mono font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-200">
                                    {asset?.itemNumber || asset?.id.slice(0, 8) || 'N/A'}
                                  </span>
                                  <p className="text-sm font-black text-slate-900">{asset?.name || 'Unknown Asset'}</p>
                                </div>
                                <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest">{asset?.type || 'Equipment'}</p>
                                <p className="text-[10px] font-bold mt-0.5 flex items-center gap-1 text-slate-600">
                                  {canEditAssetPhysicalCheck ? (
                                    <>
                                      <UserCheck className="w-3 h-3 text-emerald-600" />
                                      <span className="text-emerald-700">
                                        Authorized (View &amp; Edit Inventory): {asset?.physicalCheckAssignedName || appUser?.name}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Lock className="w-3 h-3 text-rose-500" />
                                      <span className="text-rose-700">
                                        Physical Check: {asset?.physicalCheckAssignedName ? `Assigned to ${asset.physicalCheckAssignedName}` : 'Unassigned (Supervisor confirm required)'}
                                      </span>
                                    </>
                                  )}
                                </p>
                              </div>
                            </div>

                            {canEditAssetPhysicalCheck ? (
                              <div className="flex items-center gap-2 flex-wrap shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (asset) {
                                      setSelectedAssetForScan(asset as any);
                                      setIsInventoryScannerOpen(true);
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5 transition-all shrink-0 active:scale-95 cursor-pointer"
                                >
                                  <Scan className="w-3.5 h-3.5" />
                                  <span>Click to Scan</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setWorkerInventorySearch(
                                      asset?.itemNumber || asset?.customsDeclarationNumber || asset?.importCustomsNumber || asset?.name || ''
                                    );
                                    setSelectedTaskForView(null);
                                    setActiveTab('Assigned Inventory');
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5 transition-all shrink-0 active:scale-95 cursor-pointer"
                                >
                                  <Package className="w-3.5 h-3.5" />
                                  <span>View &amp; Edit Inventory</span>
                                </button>
                              </div>
                            ) : (
                              <span className="px-3 py-1.5 bg-slate-100 text-slate-500 border border-slate-200 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shrink-0">
                                <Lock className="w-3 h-3" />
                                <span>Restricted</span>
                              </span>
                            )}
                          </div>

                          {/* Dimensions & Weight */}
                          <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                            <div className="flex items-center gap-1.5">
                              <Box className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <div>
                                <span className="text-[8px] font-bold text-slate-400 block uppercase">Dimension</span>
                                <span className="font-bold text-slate-800">{asset?.dimensions || 'Not Recorded'}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Scale className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              <div>
                                <span className="text-[8px] font-bold text-indigo-400 block uppercase">Weight</span>
                                <span className="font-black text-indigo-900">{asset?.weight || 'Not Recorded'}</span>
                              </div>
                            </div>
                          </div>

                          {/* Customs & Area Remark */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] bg-slate-50/60 p-2 rounded-xl">
                            <div className="flex items-center gap-2">
                              {asset?.hsCode && (
                                <span className="font-mono font-bold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                                  HS: {asset.hsCode}
                                </span>
                              )}
                              {asset?.importCustomsNumber && (
                                <span className="font-mono text-emerald-800 font-bold">IMP: {asset.importCustomsNumber}</span>
                              )}
                              {asset?.exportCustomsNumber && (
                                <span className="font-mono text-blue-800 font-bold">EXP: {asset.exportCustomsNumber}</span>
                              )}
                            </div>

                            {asset?.areaRemark && (
                              <div className="flex items-center gap-1 text-amber-900 font-medium">
                                <MapPin className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>{asset.areaRemark}</span>
                              </div>
                            )}
                          </div>

                          {/* Verification Status if scanned */}
                          {asset?.lastScannedAt && (
                            <div className="flex items-center justify-between text-[9px] text-emerald-700 font-medium pt-1 border-t border-slate-100">
                              <span className="flex items-center gap-1">
                                <Check className="w-3 h-3 text-emerald-500 stroke-[3]" /> Verified by scan: {new Date(asset.lastScannedAt).toLocaleDateString()}
                              </span>
                              {asset.scannedByName && <span>({asset.scannedByName})</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedTaskForView.isOutsourced && (
                <div className="mb-6 p-4 bg-amber-50 border border-amber-100 rounded-2xl flex items-center gap-3">
                  <div className="p-2 bg-white rounded-xl text-amber-600">
                    <ExternalLink className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-amber-900">Outsourced Job</p>
                    <p className="text-[10px] font-bold text-amber-700 uppercase tracking-widest">Third-Party Workforce Required</p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Status</label>
                  <p className="text-sm font-bold text-indigo-600 uppercase">{selectedTaskForView.status}</p>
                </div>
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Time Limit</label>
                  <p className="text-sm font-bold text-slate-700">{selectedTaskForView.maxDuration || 'No limit'} min</p>
                </div>
              </div>

              {/* Required Equipment & Safety Devices Section */}
              {((selectedTaskForView.checkedEquipment && selectedTaskForView.checkedEquipment.length > 0) || (selectedTaskForView.requiredEquipmentDevices && selectedTaskForView.requiredEquipmentDevices.length > 0)) && (
                <div className="mt-6 p-6 bg-amber-50/90 rounded-3xl border border-amber-200">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-2 bg-amber-100 rounded-xl text-amber-800">
                        <HardHat className="w-5 h-5" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-amber-950 uppercase tracking-wider">
                          Required Equipment / Safety Devices (PPE & Devices)
                        </h4>
                        <p className="text-[11px] text-amber-800 font-medium">
                          Inspect & don all mandatory safety gear before entering the work area
                        </p>
                      </div>
                    </div>
                    
                    {(() => {
                      const allReq = selectedTaskForView.checkedEquipment && selectedTaskForView.checkedEquipment.length > 0
                        ? selectedTaskForView.checkedEquipment
                        : (selectedTaskForView.requiredEquipmentDevices || []);
                      const ack = selectedTaskForView.workerSafetyVerification?.acknowledgedEquipment || [];
                      const allAcked = allReq.length > 0 && allReq.every(item => ack.includes(item));
                      return (
                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border ${
                            allAcked 
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
                              : 'bg-amber-200 text-amber-900 border-amber-300'
                          }`}>
                            {allAcked ? 'All PPE Equipped' : `Equipped: ${allReq.filter(i => ack.includes(i)).length}/${allReq.length}`}
                          </span>
                          <button
                            onClick={() => handleAcknowledgeAllEquipment(selectedTaskForView.id)}
                            className="text-[10px] font-black text-amber-900 bg-white hover:bg-amber-100 px-3 py-1.5 rounded-xl border border-amber-300 shadow-xs transition-all uppercase tracking-wider"
                          >
                            Equip All
                          </button>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 mt-4">
                    {Array.from(new Set([
                      ...(selectedTaskForView.checkedEquipment || []),
                      ...(selectedTaskForView.requiredEquipmentDevices || [])
                    ])).map((item, idx) => {
                      const isAck = selectedTaskForView.workerSafetyVerification?.acknowledgedEquipment?.includes(item);
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleToggleEquipmentAck(selectedTaskForView.id, item)}
                          className={`p-3 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                            isAck 
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-950 shadow-xs' 
                              : 'bg-white border-amber-200 text-slate-800 hover:border-amber-400'
                          }`}
                        >
                          <div className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 transition-all ${
                            isAck ? 'bg-emerald-600 text-white' : 'bg-slate-100 border border-slate-300 text-transparent'
                          }`}>
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`text-xs font-bold truncate ${isAck ? 'text-emerald-950' : 'text-slate-800'}`}>{item}</p>
                            <span className="text-[9px] font-black text-amber-700 uppercase tracking-tight">Mandatory PPE</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(selectedTaskForView.excelSummary || (selectedTaskForView.excelChecklist && selectedTaskForView.excelChecklist.length > 0)) && (
                <div className="mt-6 p-6 bg-cyan-50/80 rounded-3xl border border-cyan-200">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <h4 className="text-xs font-black text-cyan-900 uppercase tracking-wider flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-cyan-700" />
                      HARC Pre-Job Safety Verification Checklist
                    </h4>
                    {selectedTaskForView.workerSafetyVerification?.isFullyVerified ? (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full flex items-center gap-1.5 border border-emerald-300">
                        <Check className="w-3.5 h-3.5" /> All Safety Controls Verified
                      </span>
                    ) : (
                      <span className="text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 px-3 py-1 rounded-full flex items-center gap-1.5 border border-amber-300">
                        <Clock className="w-3.5 h-3.5" /> Verification Pending ({selectedTaskForView.workerSafetyVerification?.verifiedItems?.length || 0}/{(selectedTaskForView.excelChecklist || []).length})
                      </span>
                    )}
                  </div>
                  
                  {selectedTaskForView.excelSummary && (
                    <div className="p-3.5 bg-white/80 rounded-2xl border border-cyan-100 mb-4">
                      <p className="text-[10px] font-black text-cyan-800 uppercase tracking-widest mb-1 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-cyan-600" /> Hazard Analysis Scope
                      </p>
                      <p className="text-xs text-cyan-950 font-medium leading-relaxed whitespace-pre-wrap">{selectedTaskForView.excelSummary}</p>
                    </div>
                  )}
                  
                  {selectedTaskForView.excelChecklist && selectedTaskForView.excelChecklist.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-black text-cyan-900 uppercase tracking-widest">
                          Worker Verification Checks ({selectedTaskForView.workerSafetyVerification?.verifiedItems?.length || 0} / {selectedTaskForView.excelChecklist.length})
                        </p>
                        <button
                          onClick={() => handleVerifyAllChecklist(selectedTaskForView.id)}
                          className="text-[10px] font-black text-cyan-700 hover:text-cyan-900 bg-white/90 hover:bg-white px-3 py-1 rounded-lg border border-cyan-200 transition-all uppercase tracking-wider shadow-sm"
                        >
                          Verify All Controls
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5">
                        {selectedTaskForView.excelChecklist.map((item, idx) => {
                          const isVerified = selectedTaskForView.workerSafetyVerification?.verifiedItems?.includes(item);
                          const isSupervisorMandated = selectedTaskForView.checkedEquipment?.includes(item);
                          return (
                            <div 
                              key={idx} 
                              onClick={() => handleToggleChecklistItem(selectedTaskForView.id, item)}
                              className={`p-3 rounded-2xl border cursor-pointer select-none transition-all flex items-start gap-3 ${
                                isVerified 
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950' 
                                  : 'bg-white border-cyan-100 hover:border-cyan-300 text-slate-800'
                              }`}
                            >
                              <div className={`w-5 h-5 rounded-lg flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                                isVerified ? 'bg-emerald-600 text-white' : 'bg-slate-100 border border-slate-300 text-transparent hover:border-cyan-500'
                              }`}>
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className={`text-xs font-semibold leading-tight ${isVerified ? 'text-emerald-900 line-through opacity-80' : 'text-slate-800'}`}>
                                  {item}
                                </p>
                                <div className="flex items-center gap-2 mt-1">
                                  {isVerified && (
                                    <span className="text-[9px] font-bold uppercase text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                                      Verified Safe
                                    </span>
                                  )}
                                  {isSupervisorMandated && (
                                    <span className="text-[9px] font-bold uppercase text-cyan-700 bg-cyan-100 px-1.5 py-0.5 rounded">
                                      Supervisor Mandated
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {selectedTaskForView.workerSafetyVerification?.verifiedAt && (
                        <div className="mt-2 text-[10px] text-cyan-800/80 font-medium flex items-center justify-between">
                          <span>Signed by: <strong>{selectedTaskForView.workerSafetyVerification.verifiedBy}</strong></span>
                          <span>{format(new Date(selectedTaskForView.workerSafetyVerification.verifiedAt), 'PP p')}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {selectedTaskForView.steps && selectedTaskForView.steps.length > 0 && (
                <div className="mt-6 border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
                  <div className="bg-slate-50 border-b border-slate-200 p-4 flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-800 uppercase tracking-widest flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-indigo-600" />
                      Task Steps & Risk Prevention Timeline
                    </h4>
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      Completed: {selectedTaskForView.steps.filter(s => s.status === 'completed').length} / {selectedTaskForView.steps.length}
                    </span>
                  </div>
                  <div className="p-4 space-y-4">
                    {selectedTaskForView.steps.map((step, idx) => (
                      <div key={idx} className={`p-4 border rounded-2xl transition-all ${
                        step.status === 'completed' ? 'bg-emerald-50/40 border-emerald-200' :
                        step.status === 'in-progress' ? 'bg-indigo-50/40 border-indigo-200' :
                        'bg-white border-slate-200'
                      }`}>
                         <div className="flex-1">
                           <div className="flex justify-between items-start mb-2 gap-2">
                             <div className="flex items-start gap-2.5">
                               <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 text-xs flex items-center justify-center font-bold shrink-0 mt-0.5">
                                 {idx + 1}
                               </span>
                               <div>
                                 <div className="flex items-center gap-2 flex-wrap">
                                   <h5 className="font-bold text-slate-900 text-sm">{step.activity || step.name}</h5>
                                   {step.activity && step.name && step.activity !== step.name && (
                                     <span className="text-[10px] font-black uppercase text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                                       {step.name}
                                     </span>
                                   )}
                                 </div>
                               </div>
                             </div>
                             <select
                               value={step.status}
                               onChange={(e) => handleUpdateStepStatus(selectedTaskForView.id, idx, e.target.value as 'pending' | 'in-progress' | 'completed')}
                               className={`text-xs font-bold uppercase tracking-wider rounded-xl px-3 py-1.5 border-0 focus:ring-2 focus:ring-indigo-500 shadow-sm ${
                                 step.status === 'completed' ? 'bg-emerald-100 text-emerald-800 font-black' :
                                 step.status === 'in-progress' ? 'bg-indigo-100 text-indigo-800 font-black' :
                                 'bg-slate-100 text-slate-700'
                               }`}
                             >
                               <option value="pending">Pending</option>
                               <option value="in-progress">In Progress</option>
                               <option value="completed">Completed</option>
                             </select>
                           </div>
                           
                           {step.description && (
                             <div className="ml-0 sm:ml-8 mb-3 p-3 bg-slate-50 border border-slate-200/90 rounded-xl">
                               <p className="text-[9px] font-black uppercase tracking-wider text-slate-500 mb-1 flex items-center gap-1.5">
                                 <ClipboardList className="w-3 h-3 text-indigo-600 shrink-0" />
                                 Exact HARC Activity Process / Procedure
                               </p>
                               <p className="text-xs text-slate-700 font-medium leading-relaxed whitespace-pre-wrap">{step.description}</p>
                             </div>
                           )}

                           {step.workerSummary && (
                             <div className="ml-0 sm:ml-8 mb-3 p-3.5 bg-gradient-to-br from-indigo-50/90 to-cyan-50/70 border border-indigo-200 rounded-xl shadow-xs">
                               <p className="text-[10px] font-black uppercase tracking-wider text-indigo-800 mb-1.5 flex items-center gap-1.5">
                                 <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                 AI Step-by-Step Guide (Easy Follow-Up)
                               </p>
                               <p className="text-xs text-indigo-950 font-semibold leading-relaxed whitespace-pre-wrap">{step.workerSummary}</p>
                             </div>
                           )}
                           
                           {/* Step HARC Matrix: Hazard, Consequence, Prevention, Mitigation, and Required PPE/Equipment */}
                           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pl-0 sm:pl-8 mb-3">
                             {step.hazard && (
                               <div className="p-3 bg-red-50/80 border border-red-200 rounded-xl">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-red-700 uppercase tracking-wider mb-1">
                                   <AlertTriangle className="w-3 h-3 text-red-600 shrink-0" />
                                   Be Aware While Working (อันตรายที่ต้องระวัง)
                                 </div>
                                 <p className="text-xs text-red-950 font-medium leading-tight">{step.hazard}</p>
                               </div>
                             )}

                             {step.consequence && (
                               <div className="p-3 bg-rose-50/90 border border-rose-200 rounded-xl">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-rose-800 uppercase tracking-wider mb-1">
                                   <ShieldAlert className="w-3 h-3 text-rose-600 shrink-0" />
                                   Potential Harm (ความรุนแรงหากพลาด)
                                 </div>
                                 <p className="text-xs text-rose-950 font-medium leading-tight">{step.consequence}</p>
                               </div>
                             )}

                             {step.prevention && (
                               <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-emerald-800 uppercase tracking-wider mb-1">
                                   <Shield className="w-3 h-3 text-emerald-600 shrink-0" />
                                   How to Prevent (ป้องกันไม่ให้เกิดเหตุ)
                                 </div>
                                 <p className="text-xs text-emerald-950 font-medium leading-tight">{step.prevention}</p>
                               </div>
                             )}

                             {step.mitigation && (
                               <div className="p-3 bg-sky-50/90 border border-sky-200 rounded-xl">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-sky-800 uppercase tracking-wider mb-1">
                                   <ShieldCheck className="w-3 h-3 text-sky-600 shrink-0" />
                                   Mitigation (ลดความรุนแรง/แก้ไขฉุกเฉิน)
                                 </div>
                                 <p className="text-xs text-sky-950 font-medium leading-tight">{step.mitigation}</p>
                               </div>
                             )}

                             {step.requiredEquipment && (
                               <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl">
                                 <div className="flex items-center gap-1.5 text-[9px] font-black text-amber-800 uppercase tracking-wider mb-1">
                                   <HardHat className="w-3 h-3 text-amber-600 shrink-0" />
                                   Mandatory PPE Must Wear (ต้องสวมใส่ขณะทำงาน)
                                 </div>
                                 <p className="text-xs text-amber-950 font-semibold leading-tight">{step.requiredEquipment}</p>
                               </div>
                             )}
                           </div>

                           {/* Interactive Safety Verification Checkpoint */}
                           {step.safetyVerification && (
                             <div className="ml-0 sm:ml-8 mb-3 p-3 rounded-xl border transition-all flex items-center justify-between gap-3 flex-wrap bg-indigo-50/70 border-indigo-200">
                               <div className="flex items-start gap-2.5">
                                 <CheckSquare className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                                 <div>
                                   <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">Safety Verification Checkpoint</p>
                                   <p className="text-xs text-indigo-950 font-medium">{step.safetyVerification}</p>
                                   {step.isVerified && step.verifiedAt && (
                                     <p className="text-[10px] text-emerald-700 font-bold mt-1 flex items-center gap-1">
                                       <Check className="w-3 h-3" /> Confirmed by {step.verifiedBy || 'Worker'} at {format(new Date(step.verifiedAt), 'HH:mm')}
                                     </p>
                                   )}
                                 </div>
                               </div>
                               <button
                                 onClick={() => handleVerifyStepSafety(selectedTaskForView.id, idx)}
                                 className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 ${
                                   step.isVerified 
                                     ? 'bg-emerald-600 text-white hover:bg-emerald-700' 
                                     : 'bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95'
                                 }`}
                               >
                                 {step.isVerified ? (
                                   <>
                                     <Check className="w-3.5 h-3.5" /> Checkpoint Verified
                                   </>
                                 ) : (
                                   <>
                                     <ShieldCheck className="w-3.5 h-3.5" /> Verify Controls Established
                                   </>
                                 )}
                               </button>
                             </div>
                           )}

                           {step.referenceImage && (
                             <div className="pl-0 sm:pl-8 mb-3">
                               <button 
                                 onClick={() => setPreviewImage(step.referenceImage!)}
                                 className="flex items-center gap-2 bg-indigo-50 border border-indigo-100 px-3 py-2 rounded-xl hover:bg-indigo-100 transition-all text-indigo-700 shadow-sm"
                               >
                                 <Camera className="w-4 h-4" />
                                 <span className="text-[10px] font-black uppercase tracking-widest leading-none">View Reference Photo</span>
                               </button>
                             </div>
                           )}

                           <div className="flex flex-wrap items-center gap-2 sm:gap-4 pl-0 sm:pl-8">
                             <div className="flex items-center gap-2 bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-lg">
                               <CalendarIcon className="w-3.5 h-3.5 text-slate-400" />
                               <input 
                                 type="date"
                                 value={step.forecastDate || ''}
                                 onChange={(e) => handleUpdateStepSituation(selectedTaskForView.id, idx, { forecastDate: e.target.value })}
                                 className="text-[10px] bg-transparent border-0 focus:ring-0 p-0 outline-none font-black text-slate-700 uppercase"
                                 title="Forecast Date"
                               />
                             </div>
                             <div className="flex items-center gap-2 bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-lg">
                               <Clock className="w-4 h-4 text-slate-400" />
                               <input 
                                 type="time"
                                 value={step.forecastEndTime || ''}
                                 onChange={(e) => handleUpdateStepForecast(selectedTaskForView.id, idx, e.target.value)}
                                 placeholder="Forecast finish time"
                                 className="text-[10px] bg-transparent border-0 focus:ring-0 p-0 outline-none font-black text-slate-700 font-mono"
                                 title="Forecast finish time"
                               />
                             </div>
                             <div className="flex items-center gap-2 bg-slate-50 border border-slate-100 px-2.5 py-1.5 rounded-lg">
                               <AlertTriangle className={`w-3.5 h-3.5 ${step.situationStatus && step.situationStatus !== 'Normal' ? 'text-red-500 animate-pulse' : 'text-slate-400'}`} />
                               <select
                                 value={step.situationStatus || 'Normal'}
                                 onChange={(e) => handleUpdateStepSituation(selectedTaskForView.id, idx, { situationStatus: e.target.value })}
                                 className={`text-[10px] font-black uppercase tracking-wider rounded border-0 bg-transparent focus:ring-0 py-0 pr-6 ${
                                   step.situationStatus === 'HSE Issue' ? 'text-red-700' :
                                   step.situationStatus === 'Quality Issue' ? 'text-amber-700' :
                                   step.situationStatus === 'Delayed' ? 'text-indigo-700' :
                                   'text-slate-600'
                                 }`}
                               >
                                 <option value="Normal">Status: NORMAL</option>
                                 <option value="HSE Issue">Status: HSE ISSUE</option>
                                 <option value="Quality Issue">Status: SQ ISSUE</option>
                                 <option value="Delayed">Status: DELAYED</option>
                                </select>
                             </div>
                           </div>
                           
                           {/* Situation Log display */}
                           {step.situations && step.situations.length > 0 && (
                             <div className="mt-4 space-y-3">
                               <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Reported Situation Log</p>
                               {step.situations.map((sit, sitIdx) => (
                                 <div key={sitIdx} className="p-4 bg-red-50/50 border border-red-100 rounded-2xl relative overflow-hidden">
                                    <div className="flex items-center justify-between mb-2">
                                      <span className={`text-[9px] font-black uppercase tracking-tighter ${
                                         sit.status === 'HSE Issue' ? 'text-red-600' :
                                         sit.status === 'Quality Issue' ? 'text-amber-600' : 'text-indigo-600'
                                      }`}>
                                        {sit.status}
                                      </span>
                                      <span className="text-[8px] font-bold text-slate-400">{format(new Date(sit.createdAt), 'PP p')}</span>
                                    </div>
                                    <p className="text-xs text-slate-700 font-medium leading-relaxed break-words whitespace-pre-wrap">{sit.note}</p>
                                 </div>
                               ))}
                             </div>
                           )}

                           {(step.situationStatus && step.situationStatus !== 'Normal') && (
                             <div className="mt-4 p-5 bg-red-50 border-2 border-red-100 rounded-[2rem] shadow-sm">
                               <div className="flex items-center gap-2 mb-3">
                                 <AlertCircle className="w-4 h-4 text-red-500" />
                                 <span className="text-[10px] font-black text-red-600 uppercase tracking-widest">Report New {step.situationStatus}</span>
                               </div>
                               <textarea
                                 placeholder={`Detail exactly what is happening with this ${step.situationStatus}...`}
                                 value={currentSituationNotes[`${selectedTaskForView.id}-${idx}`] || ''}
                                 onChange={(e) => setCurrentSituationNotes(prev => ({ ...prev, [`${selectedTaskForView.id}-${idx}`]: e.target.value }))}
                                 className="w-full text-sm bg-white border border-red-100 rounded-2xl px-4 py-3 focus:ring-2 focus:ring-red-400 outline-none placeholder:text-red-200 text-red-900 resize-none min-h-[100px] transition-all mb-3 block"
                                />
                                <button
                                  onClick={() => handleAddStepSituation(selectedTaskForView.id, idx)}
                                  className="w-full py-3 bg-red-600 text-white rounded-xl font-bold uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 hover:bg-red-700 transition-all active:scale-95"
                                >
                                  <Plus className="w-3 h-3" /> Add this Issue to Log
                                </button>
                             </div>
                           )}
                         </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="p-3.5 sm:p-6 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5 sm:gap-3 shrink-0">
              <button 
                onClick={() => exportTaskToPDF(selectedTaskForView)}
                className="flex-1 py-3 sm:py-4 bg-cyan-50 text-cyan-700 border border-cyan-200 rounded-2xl text-xs sm:text-sm font-bold hover:bg-cyan-100 transition-all active:scale-95 flex items-center justify-center gap-2 pdf-hide cursor-pointer"
              >
                <Download className="w-4 h-4 sm:w-5 sm:h-5" /> Download PDF
              </button>
              <button 
                onClick={() => setSelectedTaskForView(null)}
                className="flex-1 py-3 sm:py-4 bg-slate-800 text-white rounded-2xl text-xs sm:text-sm font-bold hover:bg-slate-900 transition-all active:scale-95 pdf-hide cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Safety Focus Modal for High Priority Tasks */}
      {isSafetyFocusModalOpen && taskForSafetyFocus && createPortal(
        <div className="fixed inset-0 bg-red-900/50 backdrop-blur-md flex items-center justify-center z-[4100] p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-[2rem] shadow-2xl w-full max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in duration-300 flex flex-col">
            <div className="p-5 sm:p-8 flex-1">
              <div className="w-20 h-20 bg-red-100 rounded-3xl flex items-center justify-center mx-auto mb-6">
                <AlertCircle className="w-10 h-10 text-red-600 animate-pulse" />
              </div>
              <h3 className="text-3xl font-black text-slate-800 uppercase tracking-tight mb-2 text-center">Safety Focus</h3>
              <p className="text-red-500 font-bold mb-6 text-sm text-center uppercase tracking-widest">
                High Priority Task Alert
              </p>
              
              <div className="mb-8 space-y-4">
                <p className="text-center text-slate-600 font-medium">Please review these critical <br/>Lifesaving Rules before proceeding:</p>
                {taskForSafetyFocus.checkedRules && taskForSafetyFocus.checkedRules.length > 0 ? (
                  <div className="bg-red-50 p-4 rounded-3xl border border-red-100 space-y-3 max-h-[300px] overflow-y-auto">
                    {taskForSafetyFocus.checkedRules.map(ruleId => {
                      const rule = LIFESAVING_RULES.find(r => r.id === ruleId) || { label: ruleId, detail: 'Follow all standard safety protocols.' };
                      return (
                        <div key={ruleId} className="flex gap-3 bg-white p-4 rounded-xl shadow-sm">
                          <div className="mt-1"><AlertTriangle className="w-5 h-5 text-red-500" /></div>
                          <div>
                            <div className="font-bold text-slate-800">{rule.label}</div>
                            <div className="text-xs text-slate-500 mt-1">{rule.detail}</div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className="bg-slate-50 p-6 rounded-3xl border border-slate-200 text-center text-slate-500 italic text-sm">
                    No specific lifesaving rules selected for this task.<br/>Standard safety protocols still apply.
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button 
                  onClick={() => setIsSafetyFocusModalOpen(false)}
                  className="px-6 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all active:scale-95"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => {
                    setIsSafetyFocusModalOpen(false);
                    proceedWithTaskStart(taskForSafetyFocus);
                  }}
                  className="flex-1 py-4 bg-red-600 text-white rounded-2xl font-bold hover:bg-red-700 transition-all active:scale-95 shadow-lg shadow-red-100"
                >
                  I Understand & Proceed
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Safety Confirmation Modal */}
      {isSafetyConfirmModalOpen && taskForSafetyConfirm && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[4050] p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-lg h-[100dvh] sm:h-auto sm:max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in duration-200">
            <div className="p-5 sm:p-8">
              <div className="w-16 h-16 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
                <AlertTriangle className="w-8 h-8 text-amber-600" />
              </div>
              <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight mb-2 text-center">Safety Confirmation</h3>
              {(taskForSafetyConfirm.company === 'SBS' || (taskForSafetyConfirm.title + (taskForSafetyConfirm.description || '')).includes('SBS')) && (
                <div className="mb-4 p-4 bg-amber-50 border border-amber-100 rounded-2xl flex items-center gap-3">
                  <AlertTriangle className="w-6 h-6 text-amber-600" />
                  <p className="text-xs font-black text-amber-800 uppercase leading-tight">SBS transport must NOT involve Client employees</p>
                </div>
              )}
              <p className="text-slate-500 mb-6 text-sm text-center">
                Review and confirm you understand the safety requirements for:
                <br />
                <span className="font-bold text-slate-800 mt-1 block">{taskForSafetyConfirm.title}</span>
              </p>

              {(taskForSafetyConfirm.excelSummary || (taskForSafetyConfirm.excelChecklist && taskForSafetyConfirm.excelChecklist.length > 0)) && (
                <div className="mb-6 space-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-100">
                  {taskForSafetyConfirm.excelSummary && (
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Hazard Analysis</label>
                      <p className="text-xs text-slate-700 leading-relaxed italic">"{taskForSafetyConfirm.excelSummary}"</p>
                    </div>
                  )}
                  {taskForSafetyConfirm.excelChecklist && taskForSafetyConfirm.excelChecklist.length > 0 && (
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Required Controls</label>
                      <div className="grid grid-cols-1 gap-2">
                        {taskForSafetyConfirm.excelChecklist.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-2 text-xs font-bold text-slate-600">
                            <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                            {item}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {taskForSafetyConfirm.steps && taskForSafetyConfirm.steps.length > 0 && (
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Operational Steps & Controls ({taskForSafetyConfirm.steps.length} Steps)</label>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {taskForSafetyConfirm.steps.map((s, idx) => (
                          <div key={idx} className="p-2 bg-white rounded-xl border border-slate-200 text-xs">
                            <span className="font-bold text-slate-800">{idx + 1}. {s.name}</span>
                            {s.prevention && (
                              <p className="text-[11px] text-emerald-700 mt-0.5"><strong className="font-semibold">Prevention:</strong> {s.prevention}</p>
                            )}
                            {s.mitigation && (
                              <p className="text-[11px] text-amber-700 mt-0.5"><strong className="font-semibold">Mitigation:</strong> {s.mitigation}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setIsSafetyConfirmModalOpen(false)}
                  className="flex-1 py-4 bg-white text-slate-600 border border-slate-200 rounded-2xl font-bold hover:bg-slate-100 transition-all active:scale-95"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => {
                    setIsSafetyConfirmModalOpen(false);
                    updateTaskStatus(taskForSafetyConfirm.id, 'in-progress');
                  }}
                  className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all active:scale-95 shadow-lg shadow-indigo-100"
                >
                  I Confirm & Start
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Solo Task Safety Checklist Modal */}
      {isSoloCheckModalOpen && soloTaskToStart && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[4050] p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-xl h-[100dvh] sm:h-auto sm:max-h-[90vh] overflow-hidden flex flex-col">
            <div className="p-4 sm:p-6 border-b border-slate-100 flex items-center justify-between bg-cyan-50 shrink-0">
              <div className="flex items-center gap-3">
                <AlertTriangle className="w-6 h-6 text-cyan-600" />
                <h3 className="text-lg sm:text-xl font-black text-slate-800 uppercase tracking-tight">Solo Safety Check</h3>
              </div>
              <button onClick={() => setIsSoloCheckModalOpen(false)} className="p-2 hover:bg-cyan-100 rounded-xl transition-colors cursor-pointer">
                <CloseIcon className="w-6 h-6 text-slate-400" />
              </button>
            </div>
            <div className="p-4 sm:p-8 overflow-y-auto flex-1">
              <p className="text-sm text-slate-500 mb-6">
                This is a <span className="font-bold text-slate-800">Solo Task</span>. You must verify the following safety rules and provide comments where necessary before starting.
              </p>
              <div className="space-y-4">
                {LIFESAVING_RULES.map(rule => (
                  <div key={rule.id} className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                    <div className="flex items-start gap-3 mb-3">
                      <input 
                        type="checkbox"
                        id={rule.id}
                        checked={checkedRules.includes(rule.id)}
                        onChange={(e) => {
                          if (e.target.checked) setCheckedRules([...checkedRules, rule.id]);
                          else setCheckedRules(checkedRules.filter(id => id !== rule.id));
                        }}
                        className="w-5 h-5 mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <label htmlFor={rule.id} className="flex-1">
                        <p className="text-sm font-bold text-slate-800">{rule.label}</p>
                        <p className="text-xs text-slate-500">{rule.detail}</p>
                      </label>
                    </div>
                    {checkedRules.includes(rule.id) && (
                      <textarea 
                        placeholder="Add safety comment (optional)..."
                        value={ruleComments[rule.id] || ''}
                        onChange={(e) => setRuleComments({...ruleComments, [rule.id]: e.target.value})}
                        className="w-full p-3 text-xs bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                        rows={2}
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="p-4 sm:p-6 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row gap-2.5 sm:gap-3 shrink-0">
              <button 
                onClick={() => setIsSoloCheckModalOpen(false)}
                className="flex-1 py-3 sm:py-4 bg-white text-slate-600 border border-slate-200 rounded-2xl font-bold hover:bg-slate-100 transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button 
                onClick={() => updateTaskStatus(soloTaskToStart.id, 'in-progress', true)}
                disabled={checkedRules.length < 9}
                className="flex-1 py-3 sm:py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all active:scale-95 disabled:opacity-50 disabled:active:scale-100 shadow-lg shadow-indigo-100 cursor-pointer"
              >
                {checkedRules.length < 9 ? `Check All Rules (${checkedRules.length}/9)` : 'Start Task'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Complete Task Confirmation Modal */}
      {taskToComplete && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[4050] p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden my-auto">
            <div className="p-5 sm:p-8 text-center">
              <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
                <CheckCircle className="w-10 h-10 text-emerald-600" />
              </div>
              <h3 className="text-2xl font-black text-slate-800 uppercase tracking-tight mb-2">Complete Task?</h3>
              <p className="text-slate-500 mb-8">
                You are about to report this task as finished to your supervisor.
              </p>
              
              <div className="bg-slate-50 rounded-2xl p-6 mb-8 text-left space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase">Started At</span>
                  <span className="text-sm font-bold text-slate-700">{format(parseTaskTime(taskToComplete.startTime, taskToComplete.date), 'HH:mm:ss')}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase">Finished At</span>
                  <span className="text-sm font-bold text-slate-700">{format(new Date(), 'HH:mm:ss')}</span>
                </div>
                <div className="w-full h-px bg-slate-200" />
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase">Total Duration</span>
                  <span className="text-lg font-black text-indigo-600">{differenceInMinutes(new Date(), parseTaskTime(taskToComplete.startTime, taskToComplete.date))} min</span>
                </div>
              </div>

              <div className="mb-8 text-left">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-2">Completion Note (Optional)</label>
                <textarea 
                  placeholder="Add any final notes or observations..."
                  value={completionNote}
                  onChange={(e) => setCompletionNote(e.target.value)}
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none text-sm"
                  rows={3}
                />
              </div>

              <div className="flex gap-3">
                <button 
                  onClick={() => setTaskToComplete(null)}
                  className="flex-1 py-4 bg-white text-slate-600 border border-slate-200 rounded-2xl font-bold hover:bg-slate-100 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => updateTaskStatus(taskToComplete.id, 'completed')}
                  className="flex-1 py-4 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-all active:scale-95 shadow-lg shadow-emerald-100"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Quick Reply to Task Assigner Modal */}
      {replyTaskTarget && createPortal(
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[4060] p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl w-full max-w-lg h-[100dvh] sm:h-auto sm:max-h-[90vh] overflow-hidden flex flex-col">
            {(() => {
              const assigner = getTaskAssignerInfo(replyTaskTarget);
              const thread = workerFeedbacks.filter(f => f.taskId === replyTaskTarget.id);
              return (
                <>
                  <div className="px-4 py-3.5 sm:p-5 bg-indigo-900 text-white flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-black uppercase tracking-tight flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-cyan-300 shrink-0" />
                        <span className="truncate">Reply to Task Assigner</span>
                      </h3>
                      <p className="text-[11px] text-indigo-200 truncate">
                        To: <strong className="text-white">{assigner.name}</strong> ({assigner.roleLabel})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTaskTarget(null)}
                      className="p-2 bg-white/10 hover:bg-white/20 rounded-xl text-white cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Work Order / Task</p>
                      <p className="text-sm font-bold text-slate-900">{replyTaskTarget.title}</p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Acknowledged — Starting work now',
                        'Need clarification on task scope',
                        'Need equipment / PPE support',
                        'Work completed & ready for inspection'
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setTaskReplyMessage(preset)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-bold text-indigo-800 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">
                        Your Message to {assigner.name} ({assigner.roleLabel})
                      </label>
                      <textarea
                        rows={3}
                        value={taskReplyMessage}
                        onChange={(e) => setTaskReplyMessage(e.target.value)}
                        placeholder={`Write reply to ${assigner.name}...`}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                      />
                    </div>

                    {thread.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                          Previous Messages ({thread.length})
                        </p>
                        <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                          {thread.map((msg) => (
                            <div key={msg.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                              <div className="flex items-center justify-between text-[10px] text-slate-500">
                                <span className="font-bold text-slate-800">You → {msg.targetUserName || assigner.name}</span>
                                <span className="font-mono">{msg.createdAt ? format(new Date(msg.createdAt), 'dd MMM HH:mm') : ''}</span>
                              </div>
                              <p className="text-slate-700 font-medium whitespace-pre-wrap">{msg.description}</p>
                              {msg.supervisorReply && (
                                <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950">
                                  <span className="text-[10px] font-black uppercase text-emerald-700 block">
                                    {msg.repliedByName || assigner.name} replied:
                                  </span>
                                  <p className="text-xs font-semibold whitespace-pre-wrap">{msg.supervisorReply}</p>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setReplyTaskTarget(null)}
                      className="flex-1 py-2.5 bg-white border border-slate-200 text-slate-600 rounded-xl text-xs font-bold hover:bg-slate-100 cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      disabled={isSendingTaskReply || !taskReplyMessage.trim()}
                      onClick={() => handleSendTaskAssignerReply(replyTaskTarget, taskReplyMessage)}
                      className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isSendingTaskReply ? 'Sending...' : 'Send Reply'}</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>,
        document.body
      )}

      {/* Inventory Scanner Modal */}
      <InventoryScannerModal
        isOpen={isInventoryScannerOpen}
        onClose={() => {
          setIsInventoryScannerOpen(false);
          setSelectedAssetForScan(null);
        }}
        items={assignedPhysicalCheckAssets as any}
        workerName={appUser?.name || 'Worker'}
        workerUid={appUser?.uid || ''}
        workerCompany={appUser?.company || ''}
        currentUserRole={appUser?.role || 'worker'}
        workers={allUsers}
        tasks={tasks as any}
        showToast={showToast}
        initialItem={selectedAssetForScan}
      />
    </div>
  );
}
