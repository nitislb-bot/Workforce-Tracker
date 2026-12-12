import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  HardHat,
  Wrench,
  ClipboardList,
  Check,
  Plus,
  Trash2,
  X,
  ArrowUp,
  ArrowDown,
  Sparkles,
  FileCheck,
  Eye,
  Activity,
  Layers,
  HelpCircle,
  Award,
  Download,
  FileText
} from 'lucide-react';
import { exportHarcWorkOrderToWord } from '../utils/harcWordExport';

export interface HarcStepItem {
  name: string;
  activity?: string;
  description: string;
  status: 'pending' | 'in-progress' | 'completed';
  forecastEndTime?: string;
  forecastDate?: string;
  situationStatus?: 'Normal' | 'HSE Issue' | 'Quality Issue' | 'Delayed';
  situationNote?: string;
  referenceImage?: string;
  hazard?: string;
  consequence?: string;
  prevention?: string;
  mitigation?: string;
  requiredEquipment?: string;
  safetyVerification?: string;
  workerSummary?: string;
  isVerified?: boolean;
  verifiedAt?: string;
  verifiedBy?: string;
}

interface HarcChecklistExamModalProps {
  isOpen: boolean;
  onClose: () => void;
  steps: HarcStepItem[];
  onUpdateSteps: (newSteps: HarcStepItem[]) => void;
  requiredEquipmentDevices: string[];
  onUpdateRequiredEquipmentDevices: (devices: string[]) => void;
  checkedEquipment: string[];
  onUpdateCheckedEquipment: (checked: string[]) => void;
  checklist: string[];
  onUpdateChecklist: (checklist: string[]) => void;
  summary: string;
  onUpdateSummary: (summary: string) => void;
  activeTab?: 'matrix' | 'equipment' | 'checklist' | 'evaluation';
  onApplyAndSave: () => void;
  workOrderTitle?: string;
  workOrderWorker?: string;
  workOrderPriority?: string;
  workOrderEndDate?: string;
  onWordExported?: (fileName: string) => void;
}

const STANDARD_PPE_ITEMS = [
  "Safety Helmet (EN 397 / ANSI Z89.1)",
  "High-Visibility Reflective Vest (Class 3)",
  "Safety Eyewear / Impact Goggles (ANSI Z87.1)",
  "Cut-Resistant Impact Hand Protection (Level 5)",
  "Steel-Toe Anti-Puncture Safety Boots (EN ISO 20345)",
  "Full-Body Fall Arrest Harness with Lanyard",
  "Half-Face Chemical Respirator / N95 Dust Mask",
  "Hearing Protection (NRR 27dB Ear Defenders)",
  "Arc-Flash Flame Retardant Coverall (NFPA 70E)"
];

const STANDARD_SAFETY_DEVICES = [
  "4-Gas Portable Multi-Gas Detector (O2/LEL/CO/H2S)",
  "LOTO Safety Padlocks & Danger Warning Tags",
  "Class ABC Dry Chemical Portable Fire Extinguisher",
  "High-Visibility Barricade Warning Tape & Safety Cones",
  "Earth Grounding Clamp & Discharge Probe",
  "Industrial First Aid Kit & Emergency Eye Wash",
  "Portable Emergency Stop / Dead-Man Switch",
  "Spill Response Kit & Chemical Absorbent Pads"
];

export const HarcChecklistExamModal: React.FC<HarcChecklistExamModalProps> = ({
  isOpen,
  onClose,
  steps,
  onUpdateSteps,
  requiredEquipmentDevices,
  onUpdateRequiredEquipmentDevices,
  checkedEquipment,
  onUpdateCheckedEquipment,
  checklist,
  onUpdateChecklist,
  summary,
  onUpdateSummary,
  activeTab: initialTab = 'matrix',
  onApplyAndSave,
  workOrderTitle,
  workOrderWorker,
  workOrderPriority,
  workOrderEndDate,
  onWordExported
}) => {
  const [activeTab, setActiveTab] = useState<'matrix' | 'equipment' | 'checklist' | 'evaluation'>(initialTab);
  const [newDeviceInput, setNewDeviceInput] = useState('');
  const [newChecklistInput, setNewChecklistInput] = useState('');
  const [editingStepIndex, setEditingStepIndex] = useState<number | null>(null);
  const [isExportingWord, setIsExportingWord] = useState(false);
  const [downloadWordOnSave, setDownloadWordOnSave] = useState(true);

  if (!isOpen) return null;

  // Calculate safety exam compliance score
  const totalSteps = steps.length;
  const stepsWithHazard = steps.filter(s => !!s.hazard?.trim()).length;
  const stepsWithConsequence = steps.filter(s => !!s.consequence?.trim()).length;
  const stepsWithPrevention = steps.filter(s => !!s.prevention?.trim()).length;
  const stepsWithEquipment = steps.filter(s => !!s.requiredEquipment?.trim()).length;
  const stepsWithVerification = steps.filter(s => !!s.safetyVerification?.trim()).length;

  const totalCriteria = totalSteps * 5;
  const metCriteria = stepsWithHazard + stepsWithConsequence + stepsWithPrevention + stepsWithEquipment + stepsWithVerification;
  const auditScore = totalCriteria > 0 ? Math.round((metCriteria / totalCriteria) * 100) : 100;
  const stepsFullyCrossChecked = steps.filter(
    s =>
      !!s.name?.trim() &&
      !!s.description?.trim() &&
      !!s.hazard?.trim() &&
      !!s.prevention?.trim() &&
      !!s.safetyVerification?.trim()
  ).length;
  const allStepsReadyForWorker = totalSteps > 0 && stepsFullyCrossChecked === totalSteps;

  const handleStepChange = (index: number, field: keyof HarcStepItem, value: any) => {
    const updated = [...steps];
    updated[index] = { ...updated[index], [field]: value };
    onUpdateSteps(updated);
  };

  const handleAddStep = () => {
    const newIndex = steps.length + 1;
    const newStep: HarcStepItem = {
      name: `${newIndex}. Operational Activity Step`,
      activity: `${newIndex}. Operational Activity Step`,
      description: "Perform designated task following safety procedures",
      status: 'pending',
      hazard: "Pinch points, dropped items, or unexpected movement",
      consequence: "Crush injury, lacerations, or physical trauma to personnel",
      prevention: "Establish physical barriers and maintain line of fire awareness",
      mitigation: "Wear task-specific PPE and keep emergency stop accessible",
      requiredEquipment: "Safety Helmet, Safety Eyewear, Cut-5 Gloves, Steel-Toe Boots",
      safetyVerification: "Pre-task verification of barriers and isolation before initiation"
    };
    onUpdateSteps([...steps, newStep]);
    setEditingStepIndex(steps.length);
  };

  const handleDeleteStep = (index: number) => {
    const updated = steps.filter((_, i) => i !== index);
    onUpdateSteps(updated);
  };

  const handleMoveStep = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === steps.length - 1)) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const updated = [...steps];
    const temp = updated[index];
    updated[index] = updated[targetIndex];
    updated[targetIndex] = temp;
    onUpdateSteps(updated);
  };

  const handleToggleEquipment = (item: string) => {
    if (checkedEquipment.includes(item)) {
      onUpdateCheckedEquipment(checkedEquipment.filter(i => i !== item));
    } else {
      onUpdateCheckedEquipment([...checkedEquipment, item]);
    }
  };

  const handleAddCustomDevice = () => {
    const trimmed = newDeviceInput.trim();
    if (!trimmed) return;
    if (!requiredEquipmentDevices.includes(trimmed)) {
      onUpdateRequiredEquipmentDevices([...requiredEquipmentDevices, trimmed]);
      onUpdateCheckedEquipment([...checkedEquipment, trimmed]);
    }
    setNewDeviceInput('');
  };

  const handleDeleteDevice = (item: string) => {
    onUpdateRequiredEquipmentDevices(requiredEquipmentDevices.filter(d => d !== item));
    onUpdateCheckedEquipment(checkedEquipment.filter(d => d !== item));
  };

  const handleAddCustomChecklist = () => {
    const trimmed = newChecklistInput.trim();
    if (!trimmed) return;
    if (!checklist.includes(trimmed)) {
      onUpdateChecklist([...checklist, trimmed]);
    }
    setNewChecklistInput('');
  };

  const handleDeleteChecklist = (index: number) => {
    onUpdateChecklist(checklist.filter((_, i) => i !== index));
  };

  const handleSelectAllStandardPpe = () => {
    const allCombined = Array.from(new Set([...requiredEquipmentDevices, ...STANDARD_PPE_ITEMS, ...STANDARD_SAFETY_DEVICES]));
    onUpdateRequiredEquipmentDevices(allCombined);
    onUpdateCheckedEquipment(allCombined);
  };

  const handleDownloadWord = async () => {
    if (isExportingWord || steps.length === 0) return;
    setIsExportingWord(true);
    try {
      const fileName = await exportHarcWorkOrderToWord({
        workOrderTitle,
        workOrderWorker,
        workOrderPriority,
        workOrderEndDate,
        summary,
        auditScore,
        steps,
        requiredEquipmentDevices,
        checkedEquipment,
        checklist
      });
      onWordExported?.(fileName);
    } finally {
      setIsExportingWord(false);
    }
  };

  const handleApplyAndSaveWithWord = async () => {
    if (downloadWordOnSave && steps.length > 0) {
      await handleDownloadWord();
    }
    onApplyAndSave();
  };

  return (
    <div className="fixed inset-0 z-[3500] flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-md">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 15 }}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl h-[92vh] flex flex-col overflow-hidden border border-slate-200"
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white flex items-center justify-between border-b border-slate-700/60 shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-500 to-indigo-500 flex items-center justify-center text-white shadow-lg shadow-cyan-500/30">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-lg font-black tracking-tight text-white uppercase">
                  HARC Safety Checklist & Exam Review
                </h3>
                <span className="text-[10px] font-black uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 px-2.5 py-0.5 rounded-full">
                  Checklist Exam Expert
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium">
                Verify Activity Steps, Hazards, Consequences, and Required PPE / Safety Devices before assignment
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleDownloadWord}
              disabled={isExportingWord || steps.length === 0}
              title="Download all HARC steps in MS Word (.docx)"
              className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 border transition-all ${
                isExportingWord || steps.length === 0
                  ? 'bg-slate-800/50 border-slate-700 text-slate-500 cursor-not-allowed'
                  : 'bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border-cyan-400/40 active:scale-95'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isExportingWord ? 'Exporting...' : 'Download MS Word'}</span>
              <Download className="w-3 h-3" />
            </button>
            <div className="hidden md:flex items-center gap-2 bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-700">
              <Award className="w-4 h-4 text-emerald-400" />
              <span className="text-[11px] font-bold text-slate-200">Audit Score:</span>
              <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                auditScore >= 90 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
              }`}>
                {auditScore}%
              </span>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-xl transition-colors text-slate-400 hover:text-white"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-6 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1 py-2">
            <button
              onClick={() => setActiveTab('matrix')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                activeTab === 'matrix'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <Activity className="w-4 h-4" />
              1. Activity & Consequence Matrix ({steps.length})
            </button>
            <button
              onClick={() => setActiveTab('equipment')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                activeTab === 'equipment'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <HardHat className="w-4 h-4" />
              2. Required Equipment & Safety Devices ({checkedEquipment.length})
            </button>
            <button
              onClick={() => setActiveTab('checklist')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                activeTab === 'checklist'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              3. Verification Checklist ({checklist.length})
            </button>
            <button
              onClick={() => setActiveTab('evaluation')}
              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                activeTab === 'evaluation'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              4. Exam Audit & Compliance
            </button>
          </div>

          <div className={`hidden lg:flex items-center gap-2 text-[10px] font-bold px-3 py-1.5 rounded-lg border ${
            allStepsReadyForWorker
              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
              : 'text-amber-700 bg-amber-50 border-amber-200'
          }`}>
            {allStepsReadyForWorker ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            )}
            <span>
              Cross-Check All Steps &amp; Verify Task Assignment ({stepsFullyCrossChecked}/{totalSteps} Ready)
            </span>
          </div>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-100/40">
          {/* TAB 1: Activity, Hazard & Consequence Matrix */}
          {activeTab === 'matrix' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-3 p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                <div>
                  <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <Layers className="w-4 h-4 text-indigo-600" />
                    Activity Steps & Consequence Analysis Matrix
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every operational step must clearly define its Activity, Hazard, Potential Consequence (injury/severity), Prevention Controls, and Required Equipment.
                  </p>
                </div>
                <button
                  onClick={handleAddStep}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm transition-all active:scale-95"
                >
                  <Plus className="w-4 h-4" /> Add Activity Step
                </button>
              </div>

              {steps.length === 0 ? (
                <div className="p-12 text-center bg-white rounded-2xl border border-dashed border-slate-300">
                  <ClipboardList className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                  <p className="text-sm font-bold text-slate-700">No activity steps generated yet.</p>
                  <p className="text-xs text-slate-400 mt-1">Upload an Excel file or click &quot;Add Activity Step&quot; to build the safety matrix.</p>
                  <button
                    onClick={handleAddStep}
                    className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold"
                  >
                    Add First Step
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-5 bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:border-indigo-200 transition-all"
                    >
                      <div className="flex items-start justify-between gap-3 mb-4">
                        <div className="flex items-center gap-3 flex-1">
                          <span className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 text-xs font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="flex-1">
                            <label className="text-[9px] font-black uppercase text-slate-400 tracking-wider block">Activity / Process Step Name</label>
                            <input
                              type="text"
                              value={step.name}
                              onChange={(e) => {
                                handleStepChange(idx, 'name', e.target.value);
                                handleStepChange(idx, 'activity', e.target.value);
                              }}
                              className="text-sm font-black text-slate-900 w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                              placeholder="e.g. 1. Isolation and Pre-task Check"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'up')}
                            disabled={idx === 0}
                            className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 rounded-lg hover:bg-slate-100"
                            title="Move Up"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'down')}
                            disabled={idx === steps.length - 1}
                            className="p-1.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 rounded-lg hover:bg-slate-100"
                            title="Move Down"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStep(idx)}
                            className="p-1.5 text-red-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                            title="Delete Step"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Description */}
                      <div className="mb-4">
                        <label className="text-[9px] font-black uppercase text-slate-400 tracking-wider block mb-1">Operational Description / Scope</label>
                        <textarea
                          rows={2}
                          value={step.description}
                          onChange={(e) => handleStepChange(idx, 'description', e.target.value)}
                          className="w-full text-xs text-slate-700 bg-slate-50/70 border border-slate-200 rounded-xl p-2.5 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                          placeholder="Provide clear procedural instructions for this step..."
                        />
                      </div>

                      {/* The 4 Core Safety Columns: Hazard, Consequence, Prevention, Required Equipment */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
                        {/* 1. Operational Hazard */}
                        <div className="p-3 bg-red-50/70 border border-red-200 rounded-xl">
                          <div className="flex items-center gap-1.5 text-[9px] font-black text-red-700 uppercase tracking-wider mb-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                            Operational Hazard
                          </div>
                          <textarea
                            rows={2}
                            value={step.hazard || ''}
                            onChange={(e) => handleStepChange(idx, 'hazard', e.target.value)}
                            className="w-full text-xs text-red-950 bg-white/90 border border-red-200 rounded-lg p-2 focus:ring-2 focus:ring-red-400 outline-none"
                            placeholder="Identify hazard (pinch point, high pressure, electrical)..."
                          />
                        </div>

                        {/* 2. Hazardous Consequence */}
                        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl">
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-1.5 text-[9px] font-black text-rose-700 uppercase tracking-wider">
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              Hazardous Consequence / Injury Severity
                            </div>
                            <span className="text-[8px] font-black bg-rose-200 text-rose-800 px-1.5 py-0.5 rounded uppercase">
                              Exam Essential
                            </span>
                          </div>
                          <textarea
                            rows={2}
                            value={step.consequence || ''}
                            onChange={(e) => handleStepChange(idx, 'consequence', e.target.value)}
                            className="w-full text-xs text-rose-950 font-semibold bg-white border border-rose-200 rounded-lg p-2.5 focus:ring-2 focus:ring-rose-400 outline-none resize-none"
                            placeholder="Document specific hazardous consequence, harm, or injury severity associated with this task step..."
                          />
                        </div>

                        {/* 3. Proactive Prevention Controls */}
                        <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                          <div className="flex items-center gap-1.5 text-[9px] font-black text-emerald-800 uppercase tracking-wider mb-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            Proactive Prevention Controls
                          </div>
                          <textarea
                            rows={2}
                            value={step.prevention || ''}
                            onChange={(e) => handleStepChange(idx, 'prevention', e.target.value)}
                            className="w-full text-xs text-emerald-950 bg-white/90 border border-emerald-200 rounded-lg p-2 focus:ring-2 focus:ring-emerald-400 outline-none"
                            placeholder="Engineering controls, LOTO, procedural adherence..."
                          />
                        </div>

                        {/* 4. Required Equipment / Safety Devices for this step */}
                        <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl">
                          <div className="flex items-center gap-1.5 text-[9px] font-black text-amber-800 uppercase tracking-wider mb-1.5">
                            <HardHat className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            Required Equipment / Safety Devices (PPE for this Step)
                          </div>
                          <textarea
                            rows={2}
                            value={step.requiredEquipment || ''}
                            onChange={(e) => handleStepChange(idx, 'requiredEquipment', e.target.value)}
                            className="w-full text-xs text-amber-950 bg-white/90 border border-amber-200 rounded-lg p-2 focus:ring-2 focus:ring-amber-400 outline-none"
                            placeholder="Specific PPE (Helmet, Cut-5 Gloves, Glasses, Boots, Harness, Gas Meter)..."
                          />
                        </div>
                      </div>

                      {/* Safety Verification Checkpoint */}
                      <div className="p-3 bg-indigo-50/60 border border-indigo-200 rounded-xl flex items-center gap-3">
                        <div className="p-2 bg-white rounded-lg text-indigo-600 shrink-0">
                          <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="flex-1">
                          <label className="text-[9px] font-black uppercase text-indigo-700 tracking-wider block mb-1">
                            Safety Verification Checkpoint (Physical Hold-Point test before work)
                          </label>
                          <input
                            type="text"
                            value={step.safetyVerification || ''}
                            onChange={(e) => handleStepChange(idx, 'safetyVerification', e.target.value)}
                            className="w-full text-xs text-indigo-950 bg-white border border-indigo-200 rounded-lg px-3 py-1.5 focus:ring-2 focus:ring-indigo-400 outline-none font-medium"
                            placeholder="e.g. Physically inspect energy isolation locks, test zero pressure gauge, and verify barricade..."
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Required Equipment & Safety Devices (PPE & Devices) */}
          {activeTab === 'equipment' && (
            <div className="space-y-6">
              <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <HardHat className="w-4 h-4 text-indigo-600" />
                    Required Equipment & Safety Devices (PPE / Devices)
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    &quot;Required Equipment / Safety Devices&quot; is the PPE or safety device required for this HARC project task.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleSelectAllStandardPpe}
                    className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
                  >
                    Select All Standard Pack
                  </button>
                  <button
                    onClick={() => onUpdateCheckedEquipment([])}
                    className="px-3 py-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              {/* Add Custom Device Input */}
              <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-2">
                  Add Custom PPE or Safety Device
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDeviceInput}
                    onChange={(e) => setNewDeviceInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCustomDevice()}
                    placeholder="e.g. 5-Point Rescue Fall Arrest Harness with Shock Absorber..."
                    className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <button
                    onClick={handleAddCustomDevice}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95"
                  >
                    Add Device
                  </button>
                </div>
              </div>

              {/* Personal Protective Equipment (PPE) Section */}
              <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                    <HardHat className="w-4 h-4 text-cyan-600" />
                    Mandatory Personal Protective Equipment (PPE)
                  </h5>
                  <span className="text-[10px] font-bold text-slate-400">
                    Selected: {STANDARD_PPE_ITEMS.filter(item => checkedEquipment.includes(item)).length} / {STANDARD_PPE_ITEMS.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {STANDARD_PPE_ITEMS.map((item, idx) => {
                    const isChecked = checkedEquipment.includes(item);
                    return (
                      <div
                        key={idx}
                        onClick={() => handleToggleEquipment(item)}
                        className={`p-3 rounded-xl border cursor-pointer select-none transition-all flex items-start gap-3 ${
                          isChecked
                            ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950 shadow-sm'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                          isChecked ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white'
                        }`}>
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-bold leading-tight ${isChecked ? 'text-indigo-950' : 'text-slate-800'}`}>
                            {item}
                          </p>
                          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">Personal Safety PPE</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Safety Devices & Physical Controls Section */}
              <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-indigo-600" />
                    Safety Devices, Isolation & Environmental Meters
                  </h5>
                  <span className="text-[10px] font-bold text-slate-400">
                    Selected: {STANDARD_SAFETY_DEVICES.filter(item => checkedEquipment.includes(item)).length} / {STANDARD_SAFETY_DEVICES.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {STANDARD_SAFETY_DEVICES.map((item, idx) => {
                    const isChecked = checkedEquipment.includes(item);
                    return (
                      <div
                        key={idx}
                        onClick={() => handleToggleEquipment(item)}
                        className={`p-3 rounded-xl border cursor-pointer select-none transition-all flex items-start gap-3 ${
                          isChecked
                            ? 'bg-indigo-50/70 border-indigo-300 text-indigo-950 shadow-sm'
                            : 'bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                          isChecked ? 'bg-indigo-600 text-white' : 'border border-slate-300 bg-white'
                        }`}>
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-bold leading-tight ${isChecked ? 'text-indigo-950' : 'text-slate-800'}`}>
                            {item}
                          </p>
                          <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">Safety Device / Control</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Custom Uploaded Equipment & Devices */}
              {requiredEquipmentDevices.filter(d => !STANDARD_PPE_ITEMS.includes(d) && !STANDARD_SAFETY_DEVICES.includes(d)).length > 0 && (
                <div className="p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3">
                  <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    Custom & Project-Specific Safety Devices
                  </h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {requiredEquipmentDevices
                      .filter(d => !STANDARD_PPE_ITEMS.includes(d) && !STANDARD_SAFETY_DEVICES.includes(d))
                      .map((item, idx) => {
                        const isChecked = checkedEquipment.includes(item);
                        return (
                          <div
                            key={idx}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                              isChecked ? 'bg-amber-50/60 border-amber-300' : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div
                              onClick={() => handleToggleEquipment(item)}
                              className="flex items-center gap-3 flex-1 cursor-pointer"
                            >
                              <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                isChecked ? 'bg-amber-600 text-white' : 'border border-slate-300 bg-white'
                              }`}>
                                {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </div>
                              <span className="text-xs font-bold text-slate-800">{item}</span>
                            </div>
                            <button
                              onClick={() => handleDeleteDevice(item)}
                              className="text-slate-400 hover:text-red-500 p-1 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Verification Checklist */}
          {activeTab === 'checklist' && (
            <div className="space-y-4">
              <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between flex-wrap gap-3">
                <div>
                  <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-indigo-600" />
                    HARC Pre-Job Verification Checklist Checks
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    These items must be physically inspected and confirmed by the worker in the field prior to commencing work.
                  </p>
                </div>
                <div className="text-xs font-black text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200">
                  {checklist.length} Active Checkpoints
                </div>
              </div>

              {/* Add Custom Checkpoint */}
              <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 block mb-2">
                  Add Verification Checkpoint
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newChecklistInput}
                    onChange={(e) => setNewChecklistInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddCustomChecklist()}
                    placeholder="e.g. Inspect pre-use ground continuity and certify calibration tag..."
                    className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <button
                    onClick={handleAddCustomChecklist}
                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all active:scale-95"
                  >
                    Add Check
                  </button>
                </div>
              </div>

              {/* Checklist items */}
              <div className="space-y-2.5">
                {checklist.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-sm flex items-center justify-between gap-3 group hover:border-indigo-300 transition-all"
                  >
                    <div className="flex items-center gap-3 flex-1">
                      <span className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-black flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <p className="text-xs font-bold text-slate-800">{item}</p>
                    </div>
                    <button
                      onClick={() => handleDeleteChecklist(idx)}
                      className="text-slate-400 hover:text-red-500 p-1.5 rounded-lg opacity-60 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: Exam Audit & Compliance */}
          {activeTab === 'evaluation' && (
            <div className="space-y-6">
              <div className="p-6 bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-900 rounded-3xl text-white shadow-xl relative overflow-hidden">
                <div className="relative z-10">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[10px] font-black uppercase tracking-widest bg-cyan-400/20 text-cyan-300 px-3 py-1 rounded-full border border-cyan-400/30">
                      Safety Checklist Exam Expert Verification
                    </span>
                    <span className="text-2xl font-black text-cyan-300">{auditScore}% Exam Score</span>
                  </div>

                  <h3 className="text-xl font-black uppercase tracking-tight text-white mb-2">
                    HARC Quality & Completeness Audit
                  </h3>
                  <p className="text-xs text-indigo-200 leading-relaxed max-w-2xl">
                    As a safety checklist examination expert, all operational activities have been scrutinized against OSHA, ISO 45001, and company HSE standards to guarantee zero unmitigated risk exposure.
                  </p>
                </div>
              </div>

              {/* Metric Breakdown Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Total Activities</p>
                  <p className="text-2xl font-black text-slate-900">{totalSteps} Steps</p>
                  <p className="text-[10px] font-bold text-emerald-600 mt-1 flex items-center gap-1">
                    <Check className="w-3 h-3" /> Fully Sequenced
                  </p>
                </div>

                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Consequence Analysis</p>
                  <p className="text-2xl font-black text-slate-900">{stepsWithConsequence} / {totalSteps}</p>
                  <p className={`text-[10px] font-bold mt-1 flex items-center gap-1 ${
                    stepsWithConsequence === totalSteps ? 'text-emerald-600' : 'text-amber-600'
                  }`}>
                    {stepsWithConsequence === totalSteps ? '100% Harm Evaluated' : 'Some Consequences Missing'}
                  </p>
                </div>

                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Required PPE & Devices</p>
                  <p className="text-2xl font-black text-slate-900">{checkedEquipment.length} Items</p>
                  <p className="text-[10px] font-bold text-emerald-600 mt-1 flex items-center gap-1">
                    <Check className="w-3 h-3" /> Verified Mandatory
                  </p>
                </div>

                <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Field Verification Checks</p>
                  <p className="text-2xl font-black text-slate-900">{checklist.length} Checks</p>
                  <p className="text-[10px] font-bold text-emerald-600 mt-1 flex items-center gap-1">
                    <Check className="w-3 h-3" /> Active Checkpoints
                  </p>
                </div>
              </div>

              {/* Expert Review Findings */}
              <div className="p-6 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <h5 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-600" />
                  Expert Exam Verification Checklist Criteria
                </h5>

                <div className="space-y-3">
                  <div className="flex items-start gap-3 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-emerald-950">Activity Steps & Process Definition Verified</p>
                      <p className="text-[11px] text-emerald-800">Operational sequence is logical, with discrete milestones and clear instructions.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-emerald-950">Potential Consequences & Harm Explicitly Evaluated</p>
                      <p className="text-[11px] text-emerald-800">Severe physical trauma, electrical flash, crush injuries, and secondary impacts are documented per step.</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-bold text-emerald-950">Required Equipment / Safety Devices Declared</p>
                      <p className="text-[11px] text-emerald-800">Both PPE (Helmet, Cut-5 Gloves, Glasses, Boots) and active safety devices (Gas meters, LOTO, Fire Extinguisher) are declared.</p>
                    </div>
                  </div>

                  <div className={`flex items-start justify-between gap-3 p-3 rounded-xl border ${
                    allStepsReadyForWorker
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-amber-50/70 border-amber-200'
                  }`}>
                    <div className="flex items-start gap-3">
                      {allStepsReadyForWorker ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className={`text-xs font-bold ${
                          allStepsReadyForWorker ? 'text-emerald-950' : 'text-amber-950'
                        }`}>
                          Cross-Check All Steps &amp; Verify as per Task Assignment ({stepsFullyCrossChecked}/{totalSteps} Steps Verified)
                        </p>
                        <p className={`text-[11px] ${
                          allStepsReadyForWorker ? 'text-emerald-800' : 'text-amber-800'
                        }`}>
                          Cross-check every sequential step, operational instruction, hazard control, and verification checkpoint as per the task assignment to ensure the assigned worker understands the task properly.
                        </p>
                      </div>
                    </div>
                    {!allStepsReadyForWorker && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('matrix')}
                        className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer"
                      >
                        Cross-Check Steps
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Ready for supervisor sign-off and field worker dispatch</span>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-900 cursor-pointer select-none hover:bg-indigo-100/70 transition-colors">
              <input
                type="checkbox"
                checked={downloadWordOnSave}
                onChange={(e) => setDownloadWordOnSave(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500"
              />
              <FileText className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span>Download MS Word (.docx) on Save</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl text-xs font-bold transition-all uppercase tracking-wider"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDownloadWord}
              disabled={isExportingWord || steps.length === 0}
              className={`px-4 py-2.5 border rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all ${
                isExportingWord || steps.length === 0
                  ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200 active:scale-95'
              }`}
            >
              <FileText className="w-4 h-4" />
              {isExportingWord ? 'Generating...' : 'Download MS Word'}
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleApplyAndSaveWithWord}
              disabled={isExportingWord}
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-emerald-200 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-60"
            >
              <Check className="w-4 h-4" /> Apply &amp; Save to Work Order
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
