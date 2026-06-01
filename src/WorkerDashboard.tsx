import React, { useEffect, useState, useRef } from 'react';
import { useAuth, AppUser } from './AuthContext';
import { useToast } from './ToastContext';
import { db, handleFirestoreError, OperationType } from './firebase';
import { doc, updateDoc, collection, addDoc, query, where, onSnapshot, or } from 'firebase/firestore';
import { MapContainer, TileLayer, Marker, Popup, useMap, Polyline, Polygon } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Play, Pause, Square, AlertTriangle, AlertCircle, Calendar as CalendarIcon, CheckCircle, ExternalLink, Clock, Menu, X as CloseIcon, ClipboardList, Wrench, Search, Filter, Minimize2, Maximize2, X, Footprints, Check, MessageSquare, Users, Download, Plus, Camera } from 'lucide-react';
import { format, differenceInMinutes } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import jsPDF from 'jspdf';
import { toPng } from 'html-to-image';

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
  date: string;
  maxDuration?: number;
  status: 'pending' | 'in-progress' | 'completed' | 'verified' | 'rejected';
  createdAt: string;
  startTime?: string;
  endTime?: string;
  startLocation?: { lat: number; lng: number };
  isSoloTask?: boolean;
  checkedRules?: string[];
  ruleComments?: Record<string, string>;
  excelSummary?: string;
  excelChecklist?: string[];
  checkedEquipment?: string[];
  isOutsourced?: boolean;
  assetIds?: string[];
  company?: string;
  steps?: { 
    name: string, 
    description: string, 
    status: 'pending' | 'in-progress' | 'completed', 
    forecastEndTime?: string,
    forecastDate?: string,
    situationStatus?: 'Normal' | 'HSE Issue' | 'Quality Issue' | 'Delayed',
    situationNote?: string,
    referenceImage?: string,
    situations?: {
      status: 'HSE Issue' | 'Quality Issue' | 'Delayed';
      note: string;
      createdAt: string;
    }[]
  }[];
}

interface Asset {
  id: string;
  name: string;
  type: string;
  status: string;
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
  const [activeTab, setActiveTab] = useState('My Assignments');
  const [isMapMinimized, setIsMapMinimized] = useState(true);
  const [isMapClosed, setIsMapClosed] = useState(false);
  const [isMapFullscreen, setIsMapFullscreen] = useState(false);
  const [selectedTaskForView, setSelectedTaskForView] = useState<Task | null>(null);
  const [taskToComplete, setTaskToComplete] = useState<Task | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [isSoloCheckModalOpen, setIsSoloCheckModalOpen] = useState(false);
  const [soloTaskToStart, setSoloTaskToStart] = useState<Task | null>(null);
  const [checkedRules, setCheckedRules] = useState<string[]>([]);
  const [ruleComments, setRuleComments] = useState<Record<string, string>>({});
  const [completionNote, setCompletionNote] = useState('');
  const [isStartingTask, setIsStartingTask] = useState<string | null>(null);
  const [isSafetyConfirmModalOpen, setIsSafetyConfirmModalOpen] = useState(false);
  const [taskForSafetyConfirm, setTaskForSafetyConfirm] = useState<Task | null>(null);
  
  // Feedback states
  const [feedbackType, setFeedbackType] = useState('safety');
  const [feedbackDescription, setFeedbackDescription] = useState('');
  const [selectedFeedbackTaskId, setSelectedFeedbackTaskId] = useState('');
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  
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
    if (!appUser) return;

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
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'tasks');
    });

    const qZones = query(collection(db, 'workZones'));
    const unsubZones = onSnapshot(qZones, (snapshot) => {
      setWorkZones(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as WorkZone)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'workZones'));

    const qAssets = query(collection(db, 'assets'));
    const unsubAssets = onSnapshot(qAssets, (snapshot) => {
      setAssets(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Asset)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'assets'));

    return () => {
      unsub();
      unsubZones();
      unsubAssets();
    };
  }, [appUser]);

  const updateStatus = async (status: AppUser['status'], location?: { lat: number; lng: number; heading?: number | null }, currentSteps?: number) => {
    if (!appUser) return;
    try {
      const updateData: any = {
        status,
        lastHeartbeat: new Date().toISOString()
      };
      if (location) {
        updateData.location = location;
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
          }).catch(e => console.error("Failed to save location history", e));
        },
        (error) => console.error(error),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 5000 }
      );
    }
  };

  const takeBreak = async () => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    try {
      await updateStatus('break');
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
      showToast('Emergency alert sent to supervisor!', 'error');
    } catch (error) {
      // Error handled by updateStatus
    }
  };

  const updateTaskStatus = async (taskId: string, status: Task['status'], isSoloTask?: boolean) => {
    if (window.innerWidth < 768) setIsSidebarOpen(false);
    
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
      }
      await updateDoc(doc(db, 'tasks', taskId), updateData);
      
      if (status === 'completed') {
        setTaskToComplete(null);
        setCompletionNote('');
        showToast('Task marked as completed', 'success');
      }
      if (status === 'in-progress') {
        setIsSoloCheckModalOpen(false);
        setSoloTaskToStart(null);
        showToast('Task started', 'info');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    } finally {
      setIsStartingTask(null);
    }
  };

  const handleStartTask = (task: Task) => {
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
    updatedSteps[stepIndex].status = newStatus;
    
    try {
      await updateDoc(doc(db, 'tasks', taskId), { steps: updatedSteps });
      showToast('Step status updated', 'success');
      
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
      console.error('Failed to export PDF:', err);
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
      
      await addDoc(collection(db, 'feedback'), {
        userId: appUser.uid,
        userName: appUser.name,
        type: feedbackType,
        description: feedbackDescription,
        status: 'pending',
        taskId: selectedFeedbackTaskId || '',
        taskTitle: linkedTask?.title || '',
        createdAt: new Date().toISOString(),
        company: appUser.company || ''
      });
      
      showToast('Feedback submitted successfully. Your supervisor will be notified.', 'success');
      setFeedbackDescription('');
      setSelectedFeedbackTaskId('');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'feedback');
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden relative">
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
              <div className="flex-1 flex items-center justify-center overflow-hidden p-4">
                <img src={previewImage} alt="Reference Preview" className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl border-4 border-white/10" />
              </div>
              <div className="p-6 text-center">
                <p className="text-white font-black uppercase tracking-[0.2em] text-sm [text-shadow:_0_2px_10px_rgb(0_0_0_/_40%)]">Task Reference Guide Photo</p>
                <p className="text-white/40 text-[10px] mt-1 font-bold uppercase tracking-widest tracking-tighter">Tap outside to close overview</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Menu Toggle */}
      <button 
        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        className="md:hidden absolute top-6 left-6 z-[2000] bg-white p-3 rounded-xl shadow-lg border border-slate-200 text-slate-600"
      >
        {isSidebarOpen ? <CloseIcon className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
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
        fixed md:relative inset-y-0 left-0 w-80 bg-white border-r border-slate-200 flex flex-col z-[1500] md:z-10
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
              { id: 'Feedback', icon: MessageSquare, label: 'Feedback' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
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
        <div className="h-20 bg-white border-b border-slate-200 flex items-center justify-between px-8 shrink-0">
          <div className="flex items-center gap-4">
            <div className="md:hidden w-10" /> {/* Spacer for mobile menu button */}
            <div>
              <h1 className="text-2xl font-black text-slate-900 uppercase tracking-tight">{activeTab}</h1>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-widest">Worker Dashboard • {format(new Date(), 'MMMM d, yyyy')}</p>
            </div>
          </div>
          <div className="flex items-center gap-4">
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
        <div className="flex-1 overflow-y-auto p-8 bg-slate-50">
          {activeTab === 'My Assignments' && (
            <div className="max-w-5xl mx-auto">
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Active Assignments</h2>
                  <p className="text-sm font-medium text-slate-500">Manage your daily tasks and work orders</p>
                </div>
                <div className="flex gap-2">
                  <button className="p-2 bg-white border border-slate-200 rounded-lg text-slate-400 hover:text-slate-600 shadow-sm">
                    <Filter className="w-5 h-5" />
                  </button>
                  <button className="p-2 bg-white border border-slate-200 rounded-lg text-slate-400 hover:text-slate-600 shadow-sm">
                    <Search className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {tasks.length === 0 ? (
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-3xl p-16 text-center">
                  <ClipboardList className="w-16 h-16 text-slate-200 mx-auto mb-4" />
                  <h3 className="text-lg font-bold text-slate-800">No tasks assigned</h3>
                  <p className="text-slate-500 mt-1">You're all caught up! Check back later for new assignments.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {tasks.map(task => (
                    <div key={task.id} className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm hover:shadow-xl hover:shadow-indigo-100/50 transition-all group">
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
                        <p className="text-sm text-slate-500 mb-4 line-clamp-2">
                          {task.description}
                        </p>
                      )}
                      
                      <button 
                        onClick={() => setSelectedTaskForView(task)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-700 mb-6 flex items-center gap-1"
                      >
                        <Search className="w-3 h-3" /> Read Full Detail
                      </button>
                      
                      <div className="flex items-center justify-between pt-6 border-t border-slate-100">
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
                                const allStepsDone = !task.steps || task.steps.length === 0 || task.steps.every(s => s.status === 'completed');
                                if (!allStepsDone) {
                                  showToast('Please complete all project steps before finishing the job', 'warning');
                                  setSelectedTaskForView(task);
                                  return;
                                }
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



          {activeTab === 'Feedback' && (
            <div className="max-w-5xl mx-auto">
              <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center">
                <MessageSquare className="w-16 h-16 text-blue-100 mx-auto mb-6" />
                <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight mb-2">QHSE Feedback & Reports</h2>
                <p className="text-slate-500 max-w-md mx-auto">Submit feedback, report hazards, or request help from your supervisor.</p>
                <div className="mt-8 max-w-lg mx-auto text-left">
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
                      <option value="other">Other Need / Request</option>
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
                      {tasks.map(t => (
                        <option key={t.id} value={t.id}>{t.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="mb-6">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Description & Need</label>
                    <textarea 
                      value={feedbackDescription}
                      onChange={(e) => setFeedbackDescription(e.target.value)}
                      className="w-full border-2 border-slate-100 rounded-xl px-4 py-3 focus:ring-2 focus:ring-indigo-500 outline-none transition-all resize-none font-medium text-slate-800" 
                      rows={5} 
                      placeholder="Please describe the issue or what you need help with in detail..."
                    />
                  </div>
                  <button 
                    onClick={handleSubmitFeedback}
                    disabled={isSubmittingFeedback}
                    className="w-full py-4 bg-blue-600 text-white rounded-xl font-bold shadow-lg shadow-blue-100 hover:bg-blue-700 transition-all active:scale-95 text-lg disabled:opacity-50 flex items-center justify-center gap-2"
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
            </div>
          )}
        </div>
      </div>

      {/* Floating Map (Always visible but can be minimized) */}
      <div className={`
        fixed z-[1000] transition-all duration-500 ease-in-out
        ${isMapFullscreen ? 'inset-4 w-auto h-auto' : isMapMinimized ? 'bottom-8 right-8 w-72 h-16' : 'bottom-8 right-8 w-[400px] h-[300px] md:w-[500px] md:h-[350px]'}
        ${isMapClosed ? 'hidden' : 'block'}
        bg-white rounded-[2.5rem] shadow-2xl border border-slate-200 overflow-hidden flex flex-col
      `}>
        <div className="h-14 bg-white border-b border-slate-100 flex items-center justify-between px-6 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-black text-slate-800 uppercase tracking-widest">Live Location</span>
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
      {selectedTaskForView && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[3000] p-4">
          <div id={`task-modal-content-${selectedTaskForView.id}`} className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Task Details</h3>
              <button onClick={() => setSelectedTaskForView(null)} className="p-2 hover:bg-slate-100 rounded-xl transition-colors pdf-hide">
                <CloseIcon className="w-6 h-6 text-slate-400" />
              </button>
            </div>
            <div className="p-8 overflow-y-auto">
              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Title</label>
                <p className="text-lg font-bold text-slate-900">{selectedTaskForView.title}</p>
              </div>
              <div className="mb-6">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Description</label>
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap">{selectedTaskForView.description}</p>
              </div>

              {selectedTaskForView.assetIds && selectedTaskForView.assetIds.length > 0 && (
                <div className="mb-6">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block mb-1">Assigned Equipment & Tools</label>
                  <div className="grid grid-cols-1 gap-2 mt-2">
                    {selectedTaskForView.assetIds.map(assetId => {
                      const asset = assets.find(a => a.id === assetId);
                      return (
                        <div key={assetId} className="flex items-center gap-3 p-3 bg-indigo-50 border border-indigo-100 rounded-2xl">
                          <div className="p-2 bg-white rounded-xl text-indigo-600">
                            <Wrench className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-900">{asset?.name || 'Unknown Asset'}</p>
                            <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest">{asset?.type || 'Equipment'}</p>
                          </div>
                          {selectedTaskForView.status === 'in-progress' && (
                            <div className="ml-auto flex items-center gap-2">
                              <span className="text-[9px] font-black text-emerald-600 uppercase tracking-widest">Verified</span>
                              <Check className="w-4 h-4 text-emerald-500" />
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

              {selectedTaskForView.excelSummary && (
                <div className="mt-6 p-6 bg-cyan-50 rounded-2xl border border-cyan-100">
                  <h4 className="text-[10px] font-black text-cyan-700 uppercase tracking-widest mb-2">Hazard Analysis Summary</h4>
                  <p className="text-sm text-cyan-900 leading-relaxed">{selectedTaskForView.excelSummary}</p>
                  
                  {selectedTaskForView.excelChecklist && selectedTaskForView.excelChecklist.length > 0 && (
                    <div className="mt-4">
                      <h4 className="text-[10px] font-black text-cyan-700 uppercase tracking-widest mb-2">Required Safety Controls</h4>
                      <div className="space-y-2">
                        {selectedTaskForView.excelChecklist.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <div className={`w-4 h-4 rounded border flex items-center justify-center ${
                              selectedTaskForView.checkedEquipment?.includes(item) 
                                ? 'bg-cyan-500 border-cyan-500 text-white' 
                                : 'bg-white border-cyan-200'
                            }`}>
                              {selectedTaskForView.checkedEquipment?.includes(item) && <Check className="w-3 h-3" />}
                            </div>
                            <span className="text-xs text-cyan-800">{item}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedTaskForView.steps && selectedTaskForView.steps.length > 0 && (
                <div className="mt-6 border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="bg-slate-50 border-b border-slate-200 p-4">
                    <h4 className="text-xs font-black text-slate-800 uppercase tracking-widest">Task Timeline</h4>
                  </div>
                  <div className="p-4 space-y-4">
                    {selectedTaskForView.steps.map((step, idx) => (
                      <div key={idx} className="flex items-start gap-4 p-4 border border-slate-100 rounded-xl bg-white shadow-sm relative">
                         {step.status === 'completed' && (
                           <div className="absolute inset-0 bg-emerald-50/50 rounded-xl pointer-events-none" />
                         )}
                         <div className="flex-1 z-10">
                           <div className="flex justify-between items-start mb-2">
                             <h5 className="font-bold text-slate-800">{step.name}</h5>
                             <select
                               value={step.status}
                               onChange={(e) => handleUpdateStepStatus(selectedTaskForView.id, idx, e.target.value as 'pending' | 'in-progress' | 'completed')}
                               className={`text-xs font-bold uppercase tracking-wider rounded-lg px-2 py-1 border-0 focus:ring-2 focus:ring-indigo-500 ${
                                 step.status === 'completed' ? 'bg-emerald-100 text-emerald-700' :
                                 step.status === 'in-progress' ? 'bg-indigo-100 text-indigo-700' :
                                 'bg-slate-100 text-slate-600'
                               }`}
                             >
                               <option value="pending">Pending</option>
                               <option value="in-progress">In Progress</option>
                               <option value="completed">Completed</option>
                             </select>
                           </div>
                           <p className="text-sm text-slate-600 mb-4 leading-relaxed whitespace-pre-wrap">{step.description}</p>
                           {step.referenceImage && (
                             <button 
                               onClick={() => setPreviewImage(step.referenceImage!)}
                               className="mb-4 flex items-center gap-2 bg-indigo-50 border border-indigo-100 px-3 py-2 rounded-xl hover:bg-indigo-100 transition-all text-indigo-700 shadow-sm"
                             >
                               <Camera className="w-4 h-4" />
                               <span className="text-[10px] font-black uppercase tracking-widest leading-none">View Reference Photo</span>
                             </button>
                           )}
                           <div className="flex flex-wrap items-center gap-4">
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
            <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3">
              <button 
                onClick={() => exportTaskToPDF(selectedTaskForView)}
                className="flex-1 py-4 bg-cyan-50 text-cyan-700 border border-cyan-200 rounded-2xl font-bold hover:bg-cyan-100 transition-all active:scale-95 flex items-center justify-center gap-2 pdf-hide"
              >
                <Download className="w-5 h-5" /> Download PDF
              </button>
              <button 
                onClick={() => setSelectedTaskForView(null)}
                className="flex-1 py-4 bg-slate-800 text-white rounded-2xl font-bold hover:bg-slate-900 transition-all active:scale-95 pdf-hide"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Safety Confirmation Modal */}
      {isSafetyConfirmModalOpen && taskForSafetyConfirm && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[3000] p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-8">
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
        </div>
      )}

      {/* Solo Task Safety Checklist Modal */}
      {isSoloCheckModalOpen && soloTaskToStart && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[3000] p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-cyan-50">
              <div className="flex items-center gap-3">
                <AlertTriangle className="w-6 h-6 text-cyan-600" />
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Solo Safety Check</h3>
              </div>
              <button onClick={() => setIsSoloCheckModalOpen(false)} className="p-2 hover:bg-cyan-100 rounded-xl transition-colors">
                <CloseIcon className="w-6 h-6 text-slate-400" />
              </button>
            </div>
            <div className="p-8 overflow-y-auto">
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
            <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3">
              <button 
                onClick={() => setIsSoloCheckModalOpen(false)}
                className="flex-1 py-4 bg-white text-slate-600 border border-slate-200 rounded-2xl font-bold hover:bg-slate-100 transition-all"
              >
                Cancel
              </button>
              <button 
                onClick={() => updateTaskStatus(soloTaskToStart.id, 'in-progress', true)}
                disabled={checkedRules.length < 9}
                className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all active:scale-95 disabled:opacity-50 disabled:active:scale-100 shadow-lg shadow-indigo-100"
              >
                {checkedRules.length < 9 ? `Check All Rules (${checkedRules.length}/9)` : 'Start Task'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete Task Confirmation Modal */}
      {taskToComplete && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-[3000] p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-8 text-center">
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
        </div>
      )}
    </div>
  );
}
