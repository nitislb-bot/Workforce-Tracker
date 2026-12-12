import React from 'react';
import { AppUser } from '../AuthContext';
import { FileText, AlertTriangle, ShieldCheck, User } from 'lucide-react';
import { Certificate } from './CertificateManager';

interface Props {
  users: AppUser[];
}

export default function CertificateMonitor({ users }: Props) {
  // Extract all certificates across all users, with user reference
  const allCerts = users.flatMap(user => 
    ((user as any).certificates || []).map((cert: Certificate) => ({
      ...cert,
      userName: user.name,
      userUid: user.uid,
      userEmail: user.email,
    }))
  );

  const getStatus = (expiryDate: string) => {
    const today = new Date();
    const expiry = new Date(expiryDate);
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays <= 0) return 'EXPIRED';
    if (diffDays <= 30) return 'EXPIRING';
    return 'ACTIVE';
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-2xl border border-slate-200">
        <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight mb-6">Certificate Monitor</h3>
        
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs uppercase bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-6 py-4 font-semibold">Worker</th>
                <th className="px-6 py-4 font-semibold">Certificate</th>
                <th className="px-6 py-4 font-semibold">Expiration</th>
                <th className="px-6 py-4 font-semibold">Status</th>
                <th className="px-6 py-4 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allCerts.sort((a,b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime()).map((cert, index) => {
                const status = getStatus(cert.expiry_date);
                return (
                  <tr key={index} className="hover:bg-slate-50">
                    <td className="px-6 py-4 font-medium text-slate-900 flex items-center gap-2">
                        <User className="w-4 h-4 text-slate-400"/>
                        {cert.userName}
                    </td>
                    <td className="px-6 py-4">{cert.cert_name}</td>
                    <td className="px-6 py-4">{cert.expiry_date}</td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold ${
                        status === 'EXPIRED' ? 'bg-red-100 text-red-800' :
                        status === 'EXPIRING' ? 'bg-yellow-100 text-yellow-800' : 
                        'bg-emerald-100 text-emerald-800'
                      }`}>
                        {status}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {status !== 'ACTIVE' && (
                        <button className="text-xs font-bold bg-indigo-100 text-indigo-700 px-3 py-1.5 rounded-lg hover:bg-indigo-200">
                          Schedule Training
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
