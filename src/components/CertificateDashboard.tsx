import React from 'react';
import { AppUser } from '../AuthContext';
import { FileText, AlertTriangle } from 'lucide-react';
import { Certificate } from './CertificateManager';

interface Props {
  user: AppUser;
}

export default function CertificateDashboard({ user }: Props) {
  const certs: Certificate[] = (user as any).certificates || [];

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

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="p-4 sm:p-6 border-b border-slate-200 bg-slate-50">
        <h2 className="text-lg font-bold text-slate-800">My Certificates</h2>
        <p className="text-sm text-slate-500">View your assigned credentials and expiration status</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs uppercase bg-slate-50 text-slate-500 border-b border-slate-200">
            <tr>
              <th className="px-6 py-4 font-semibold">Certificate Details</th>
              <th className="px-6 py-4 font-semibold">Expiration Info</th>
              <th className="px-6 py-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {certs.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-6 py-12 text-center text-slate-500">
                  <div className="flex flex-col items-center justify-center">
                    <FileText className="w-12 h-12 text-slate-300 mb-3" />
                    <p className="text-base font-medium text-slate-700">No certificates found</p>
                    <p className="text-sm mt-1">You do not have any certificates assigned yet.</p>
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
