import React, { useState, useRef } from 'react';
import { AppUser } from '../AuthContext';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { useToast } from '../ToastContext';
import { FileText, AlertTriangle, Plus, Trash2, Upload, X } from 'lucide-react';

export interface Certificate {
  cert_name: string;
  expiry_date: string;
  status: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED';
  file_url?: string;
  file_name?: string;
}

interface Props {
  user: AppUser;
  readOnly?: boolean;
}

export default function CertificateManager({ user, readOnly = false }: Props) {
  const { showToast } = useToast();
  const [certs, setCerts] = useState<Certificate[]>((user as any).certificates || []);
  const [isAdding, setIsAdding] = useState(false);
  const [newCertName, setNewCertName] = useState('');
  const [newCertExpiry, setNewCertExpiry] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUpdate = async (updatedCerts: Certificate[]) => {
    try {
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, { certificates: updatedCerts });
      setCerts(updatedCerts);
      showToast('Certificates updated', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const isExpiringSoon = (expiryDate: string) => {
    const today = new Date();
    const expiry = new Date(expiryDate);
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 && diffDays <= 30;
  };

  const isExpired = (expiryDate: string) => {
    const today = new Date();
    const expiry = new Date(expiryDate);
    return expiry.getTime() < today.getTime();
  };

  const getStatus = (expiryDate: string) => {
    if (isExpired(expiryDate)) return 'EXPIRED';
    if (isExpiringSoon(expiryDate)) return 'EXPIRING_SOON';
    return 'ACTIVE';
  };

  const handleAddCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCertName || !newCertExpiry) {
      showToast('Please fill in all required fields', 'error');
      return;
    }

    setIsUploading(true);
    
    // Simulate file upload delay
    if (selectedFile) {
      await new Promise(resolve => setTimeout(resolve, 800));
    }

    const newCert: Certificate = {
      cert_name: newCertName,
      expiry_date: newCertExpiry,
      status: getStatus(newCertExpiry),
    };
    if (selectedFile) {
      newCert.file_name = selectedFile.name;
      newCert.file_url = URL.createObjectURL(selectedFile);
    }

    const updatedCerts = [...certs, newCert];
    await handleUpdate(updatedCerts);
    
    setNewCertName('');
    setNewCertExpiry('');
    setSelectedFile(null);
    setIsAdding(false);
    setIsUploading(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">Certificate Manager</h2>
          <p className="text-sm text-slate-500">Track and manage credentials for {user.name}</p>
        </div>
        
        {!isAdding && !readOnly && (
          <button 
            onClick={() => setIsAdding(true)}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors font-medium text-sm w-full sm:w-auto justify-center"
          >
            <Plus className="w-4 h-4" /> Add Certificate
          </button>
        )}
      </div>

      {isAdding && (
        <div className="p-4 sm:p-6 border-b border-slate-200 bg-emerald-50/50">
          <form onSubmit={handleAddCertificate} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-emerald-800">Upload New Certificate</h3>
              <button 
                type="button" 
                onClick={() => setIsAdding(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Certificate Name *</label>
                <input 
                  type="text" 
                  required
                  placeholder="e.g. Safety Officer Level 2"
                  value={newCertName}
                  onChange={(e) => setNewCertName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Expiration Date *</label>
                <input 
                  type="date" 
                  required
                  value={newCertExpiry}
                  onChange={(e) => setNewCertExpiry(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Certificate File (Optional)</label>
              <div 
                className="w-full border-2 border-dashed border-slate-300 rounded-xl p-4 text-center hover:bg-white transition-colors cursor-pointer"
                onClick={() => fileInputRef.current?.click()}
              >
                <input 
                  type="file" 
                  ref={fileInputRef}
                  className="hidden" 
                  onChange={handleFileChange}
                  accept=".pdf,.jpg,.jpeg,.png"
                />
                
                {selectedFile ? (
                  <div className="flex items-center justify-center gap-2 text-emerald-600">
                    <FileText className="w-5 h-5" />
                    <span className="font-medium">{selectedFile.name}</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1 text-slate-500">
                    <Upload className="w-6 h-6 text-slate-400" />
                    <span className="font-medium text-sm">Click to upload document</span>
                    <span className="text-xs text-slate-400">PDF, JPG, PNG up to 10MB</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button 
                type="button" 
                onClick={() => setIsAdding(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors font-medium text-sm"
              >
                Cancel
              </button>
              <button 
                type="submit" 
                disabled={isUploading}
                className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition-colors font-medium text-sm flex items-center justify-center disabled:opacity-70 disabled:cursor-not-allowed min-w-[100px]"
              >
                {isUploading ? 'Saving...' : 'Save Certificate'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-6 py-4 font-semibold">Certificate Details</th>
              <th className="px-6 py-4 font-semibold">Expiration Info</th>
              <th className="px-6 py-4 font-semibold">Status</th>
              {!readOnly && <th className="px-6 py-4 font-semibold text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {certs.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 3 : 4} className="px-6 py-12 text-center text-slate-500">
                  <div className="flex flex-col items-center justify-center">
                    <FileText className="w-12 h-12 text-slate-300 mb-3" />
                    <p className="text-base font-medium text-slate-700">No certificates found</p>
                    <p className="text-sm mt-1">This worker does not have any certificates assigned yet.</p>
                  </div>
                </td>
              </tr>
            ) : (
              certs.map((cert, index) => {
                const isWarning = isExpiringSoon(cert.expiry_date);
                const isCrit = isExpired(cert.expiry_date);
                
                return (
                  <tr key={index} className="hover:bg-slate-50 transition-colors group">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isCrit ? 'bg-red-100' : isWarning ? 'bg-yellow-100' : 'bg-emerald-100'}`}>
                          <FileText className={`w-5 h-5 ${isCrit ? 'text-red-600' : isWarning ? 'text-yellow-600' : 'text-emerald-600'}`} />
                        </div>
                        <div>
                          <div className="font-semibold text-slate-800">{cert.cert_name}</div>
                          {cert.file_name && (
                            <a href={cert.file_url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline flex items-center gap-1 mt-1">
                              View Document
                            </a>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="text-slate-800 font-medium">{cert.expiry_date}</div>
                      {isWarning && (
                        <div className="text-yellow-600 font-bold flex items-center text-xs mt-1">
                          <AlertTriangle className="w-3 h-3 mr-1 shrink-0" />
                          Expiring Soon
                        </div>
                      )}
                      {isCrit && (
                        <div className="text-red-600 font-bold flex items-center text-xs mt-1">
                          <AlertTriangle className="w-3 h-3 mr-1 shrink-0" />
                          Expired
                        </div>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold leading-none ${
                        isCrit ? 'bg-red-100 text-red-800 border border-red-200' :
                        isWarning ? 'bg-yellow-100 text-yellow-800 border border-yellow-200' : 
                        'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}>
                        {isCrit ? 'EXPIRED' : isWarning ? 'EXPIRING' : 'ACTIVE'}
                      </span>
                    </td>
                    {!readOnly && (
                      <td className="px-6 py-4 text-right">
                        <button 
                          onClick={() => {
                            if (window.confirm("Are you sure you want to delete this certificate?")) {
                              handleUpdate(certs.filter((_, i) => i !== index));
                            }
                          }} 
                          className="p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                          title="Delete Certificate"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
